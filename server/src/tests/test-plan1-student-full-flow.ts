import 'dotenv/config';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import {
  ChargingPointStatus,
  IncidentStatus,
  IncidentTargetType,
  ParkingSpaceStatus,
  ReservationStatus,
  Role,
  TripStatus,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { IncidentErrorCode, ChargingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import jwt from 'jsonwebtoken';
import { createApp } from '../app.js';
import prisma from '../core/database/prisma.js';

async function requestJson(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {}
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

async function runTests() {
  console.log('\n================================================================');
  console.log('🧪 Running Plan 1 Student Full Flow & Auto-Charging E2E Suite');
  console.log('================================================================\n');

  const { httpServer } = createApp();
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
  const address = httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const secret = process.env.JWT_SECRET || 'dev-secret';
  const studentToken = jwt.sign(
    {
      id: 'user-student-2',
      email: 'student2@hcmut.edu.vn',
      role: Role.STUDENT,
      fullName: 'Student Demo 2',
    },
    secret,
    { expiresIn: '1h' }
  );

  const v5Original = await prisma.vehicle.findUnique({ where: { id: 'vehicle-5' } });
  const cp4Original = await prisma.chargingPoint.findUnique({ where: { id: 'charging-4' } });

  const createdTripIds: string[] = [];
  const createdVehicleReservationIds: string[] = [];
  const createdParkingIds: string[] = [];
  const createdChargingIds: string[] = [];
  const createdIncidentIds: string[] = [];

  try {
    // 1. Swagger cleanup check
    const docsRes = await requestJson(baseUrl, '/api/docs.json');
    assert.equal(docsRes.status, 200);
    const paths = docsRes.body?.paths ?? {};
    const pathKeys = Object.keys(paths);

    for (const expected of ['/hubs', '/parking', '/charging', '/incidents', '/incidents/mine']) {
      assert.ok(pathKeys.includes(expected), `Swagger spec missing canonical path ${expected}`);
    }
    for (const removed of [
      '/charging/requests',
      '/vehicles/reservations/{reservationId}/pickup',
      '/trips/{tripId}/summary',
    ]) {
      assert.equal(
        pathKeys.includes(removed),
        false,
        `Swagger spec still exposes duplicate alias ${removed}`
      );
    }

    const usedTags = new Set<string>();
    for (const p of Object.values(paths) as any[]) {
      for (const op of Object.values(p) as any[]) {
        for (const tag of op?.tags ?? []) {
          usedTags.add(String(tag));
        }
      }
    }
    for (const badTag of ['UI-04 Booking', 'UI-05 My Vehicles', 'UI-12 Hub Resources']) {
      assert.equal(usedTags.has(badTag), false, `Swagger still has comma-split tag '${badTag}'`);
    }
    console.log('✅ Step 1: Swagger spec tags & deduplicated canonical paths verified');

    // 2. Bare GET /api/v1/parking & GET /api/v1/charging return Postgres rows
    const parkingRes = await requestJson(baseUrl, '/api/v1/parking');
    assert.equal(parkingRes.status, 200);
    assert.ok(Array.isArray(parkingRes.body.data) && parkingRes.body.data.length > 0);

    const chargingRes = await requestJson(baseUrl, '/api/v1/charging');
    assert.equal(chargingRes.status, 200);
    assert.ok(Array.isArray(chargingRes.body.data) && chargingRes.body.data.length > 0);
    console.log('✅ Step 2: Bare GET /api/v1/parking & GET /api/v1/charging read Postgres directly');

    // 3. Pickup + confirmReturn with simulated low battery -> PENDING FLT-XXXX & Vehicle UNAVAILABLE
    await prisma.vehicle.update({
      where: { id: 'vehicle-5' },
      data: {
        status: VehicleStatus.AVAILABLE,
        currentBatterySoc: 85,
        currentHubId: 'hub-1',
        currentParkingSpaceId: 'parking-3',
      },
    });
    await prisma.parkingSpace.update({
      where: { id: 'parking-3' },
      data: { status: ParkingSpaceStatus.OCCUPIED },
    });

    const pickupRes = await requestJson(baseUrl, '/api/v1/vehicles/pickup', {
      method: 'POST',
      token: studentToken,
      body: { vehicleCode: 'EB-2045', destinationHubId: 'hub-2' },
    });
    assert.equal(pickupRes.status, 200, `Expected 200 on walk-up pickup, got ${JSON.stringify(pickupRes.body)}`);
    const tripId: string = pickupRes.body.data.tripId;
    createdTripIds.push(tripId);
    if (pickupRes.body.data.reservationId) {
      createdVehicleReservationIds.push(pickupRes.body.data.reservationId);
    }

    const returnRes = await requestJson(baseUrl, `/api/v1/trips/${tripId}/return`, {
      method: 'POST',
      token: studentToken,
      body: {
        returnHubId: 'hub-2',
        endBatterySoc: 22,
      },
    });
    assert.equal(returnRes.status, 200, `Expected 200 on confirmReturn, got ${JSON.stringify(returnRes.body)}`);
    assert.equal(returnRes.body.data.status, TripStatus.COMPLETED);
    assert.ok(returnRes.body.data.autoCharging, 'Response must contain autoCharging summary');
    assert.equal(returnRes.body.data.autoCharging.triggered, true);
    assert.equal(returnRes.body.data.autoCharging.endBatterySoc, 22);
    assert.ok(String(returnRes.body.data.autoCharging.sessionId || '').startsWith('FLT-'));
    assert.ok(returnRes.body.data.autoCharging.scheduledStartTime);

    const pendingFleetReq = await prisma.chargingReservation.findFirst({
      where: {
        vehicleId: 'vehicle-5',
        source: 'HUB_VEHICLE',
        status: ReservationStatus.PENDING,
      },
      orderBy: { createdAt: 'desc' },
    });
    assert.ok(pendingFleetReq, 'Hook 2 MUST create a PENDING HUB_VEHICLE ChargingReservation');
    assert.equal(pendingFleetReq.userId, null, 'Fleet request MUST NOT belong to student userId');
    createdChargingIds.push(pendingFleetReq.id);

    const linkedSession = await prisma.chargingSession.findFirst({
      where: { chargingReservationId: pendingFleetReq.id },
    });
    assert.equal(linkedSession, null, 'Hook 2 MUST stop at PENDING request and NOT auto-plug in');

    const v5Queued = await prisma.vehicle.findUnique({ where: { id: 'vehicle-5' } });
    assert.equal(
      v5Queued?.status,
      VehicleStatus.UNAVAILABLE,
      'Queued HUB_VEHICLE must stay UNAVAILABLE (not AVAILABLE)'
    );
    console.log(
      `✅ Step 3: Return w/ low battery created PENDING ${pendingFleetReq.bookingCode} & locked vehicle UNAVAILABLE`
    );

    // 4. Incidents (UI-10): Reject HUB_FACILITY -> Create VEHICLE incident -> Cancels PENDING fleet request -> 409 Duplicate
    const invalidTarget = await requestJson(baseUrl, '/api/v1/incidents', {
      method: 'POST',
      token: studentToken,
      body: {
        targetType: 'HUB_FACILITY',
        targetId: 'hub-1',
        issueType: 'Lighting',
        description: 'Corridor lights flickering at entrance',
      },
    });
    assert.equal(invalidTarget.status, 400);

    const incRes = await requestJson(baseUrl, '/api/v1/incidents', {
      method: 'POST',
      token: studentToken,
      body: {
        targetType: IncidentTargetType.VEHICLE,
        targetId: 'vehicle-5',
        issueType: 'Battery or display fault',
        description: 'Battery gauge dropped suddenly during ride',
        severity: 'HIGH',
      },
    });
    assert.equal(incRes.status, 201, `Expected 201 on incident create, got ${JSON.stringify(incRes.body)}`);
    const incident = incRes.body.data;
    createdIncidentIds.push(incident.id);
    assert.equal(incident.title, 'Battery or display fault');
    assert.equal(incident.description, 'Battery gauge dropped suddenly during ride');
    assert.equal(incident.hubId, 'hub-2');
    assert.equal(incident.status, IncidentStatus.REPORTED);

    const v5Maint = await prisma.vehicle.findUnique({ where: { id: 'vehicle-5' } });
    assert.equal(v5Maint?.status, VehicleStatus.MAINTENANCE);

    const pendingAfterIncident = await prisma.chargingReservation.findUnique({
      where: { id: pendingFleetReq.id },
    });
    assert.equal(
      pendingAfterIncident?.status,
      ReservationStatus.CANCELLED,
      'Reporting fault on queued vehicle must cancel its PENDING HUB_VEHICLE charging request'
    );

    const dupRes = await requestJson(baseUrl, '/api/v1/incidents', {
      method: 'POST',
      token: studentToken,
      body: {
        targetType: IncidentTargetType.VEHICLE,
        targetId: 'EB-2045',
        issueType: 'Flat tyre',
        description: 'Second duplicate incident report attempt',
      },
    });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.body?.code, IncidentErrorCode.DUPLICATE_INCIDENT);

    // Also verify CHARGING_POINT incident locks charger status -> MAINTENANCE cleanly
    if (cp4Original) {
      const cpInc = await requestJson(baseUrl, '/api/v1/incidents', {
        method: 'POST',
        token: studentToken,
        body: {
          targetType: IncidentTargetType.CHARGING_POINT,
          targetId: cp4Original.code,
          issueType: 'Port not responding',
          description: 'Charging connector screen stays dark after tapping card',
        },
      });
      assert.equal(cpInc.status, 201);
      createdIncidentIds.push(cpInc.body.data.id);
      const cpLocked = await prisma.chargingPoint.findUnique({ where: { id: cp4Original.id } });
      assert.equal(cpLocked?.status, ChargingPointStatus.MAINTENANCE);
    }

    const mineRes = await requestJson(baseUrl, '/api/v1/incidents/mine', {
      token: studentToken,
    });
    assert.equal(mineRes.status, 200);
    const mineIds = (mineRes.body.data || []).map((x: any) => x.id);
    assert.ok(mineIds.includes(incident.id), 'GET /incidents/mine must return newly submitted incident');
    console.log('✅ Step 4: Incidents UI-10 (title=issueType, lock MAINTENANCE, cancel PENDING fleet req, 409 dup, /mine) verified');

    // 5. Verify Student Charging list hides PENDING/HUB_VEHICLE & endParking blocks active CONFIRMED linked charging
    const studentChgList = await requestJson(baseUrl, '/api/v1/charging/reservations', {
      token: studentToken,
    });
    assert.equal(studentChgList.status, 200);
    const listItems: any[] = Array.isArray(studentChgList.body.data)
      ? studentChgList.body.data
      : studentChgList.body.data?.items ?? [];
    assert.equal(
      listItems.some((item) => item.status === 'PENDING' || item.source === 'HUB_VEHICLE'),
      false,
      'Student charging reservations list must never include PENDING or HUB_VEHICLE entries'
    );

    const nowMs = Date.now();
    const pkStart = new Date(nowMs - 5_000).toISOString();
    const pkEnd = new Date(nowMs + 2 * 60 * 60_000).toISOString();
    const useCaseBReq = await requestJson(baseUrl, '/api/v1/charging/reservations', {
      method: 'POST',
      token: studentToken,
      body: {
        hubId: 'hub-1',
        slotId: 'parking-cp-2',
        chargerId: 'charging-2',
        fromParkingFlow: true,
        parkingStartTime: pkStart,
        parkingEndTime: pkEnd,
        startTime: pkStart,
        endTime: pkEnd,
      },
    });
    assert.equal(useCaseBReq.status, 201, `Expected 201 on Use Case B create, got ${JSON.stringify(useCaseBReq.body)}`);
    createdChargingIds.push(useCaseBReq.body.data.reservationId);
    createdParkingIds.push(useCaseBReq.body.data.parkingReservationId);

    const checkInPk = await requestJson(
      baseUrl,
      `/api/v1/parking/reservations/${useCaseBReq.body.data.parkingBookingCode}/check-in`,
      { method: 'POST', token: studentToken }
    );
    assert.equal(checkInPk.status, 200);

    const blockedEnd = await requestJson(
      baseUrl,
      `/api/v1/parking/reservations/${useCaseBReq.body.data.parkingBookingCode}/end`,
      { method: 'POST', token: studentToken }
    );
    assert.equal(blockedEnd.status, 409);
    assert.equal(blockedEnd.body?.code, ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS);

    const cancelLinkedChg = await requestJson(
      baseUrl,
      `/api/v1/charging/reservations/${useCaseBReq.body.data.sessionId}/cancel`,
      { method: 'POST', token: studentToken }
    );
    assert.equal(cancelLinkedChg.status, 200);

    const allowedEnd = await requestJson(
      baseUrl,
      `/api/v1/parking/reservations/${useCaseBReq.body.data.parkingBookingCode}/end`,
      { method: 'POST', token: studentToken }
    );
    assert.equal(allowedEnd.status, 200);
    console.log('✅ Step 5: Student charging excludes PENDING/HUB_VEHICLE & endParking enforces cancelling linked charging first');

    console.log('\n🎉 ALL PLAN 1 E2E VERIFICATIONS PASSED 100% ON POSTGRESQL!\n');
  } finally {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));

    if (createdIncidentIds.length > 0) {
      await prisma.incident.deleteMany({ where: { id: { in: createdIncidentIds } } });
    }
    if (createdChargingIds.length > 0) {
      await prisma.chargingSession.deleteMany({
        where: { chargingReservationId: { in: createdChargingIds } },
      });
      await prisma.chargingReservation.deleteMany({
        where: { id: { in: createdChargingIds } },
      });
    }
    if (createdParkingIds.length > 0) {
      await prisma.parkingSession.deleteMany({
        where: { parkingReservationId: { in: createdParkingIds } },
      });
      await prisma.parkingReservation.deleteMany({
        where: { id: { in: createdParkingIds } },
      });
    }
    await prisma.parkingSpace.updateMany({
      where: { id: { in: ['parking-3', 'parking-7', 'parking-8', 'parking-cp-2'] } },
      data: { status: ParkingSpaceStatus.AVAILABLE },
    });
    await prisma.chargingPoint.updateMany({
      where: { id: { in: ['charging-2'] } },
      data: { status: ChargingPointStatus.OPERATIONAL },
    });
    if (createdTripIds.length > 0) {
      await prisma.trip.deleteMany({ where: { id: { in: createdTripIds } } });
    }
    if (createdVehicleReservationIds.length > 0) {
      await prisma.vehicleReservation.deleteMany({
        where: { id: { in: createdVehicleReservationIds } },
      });
    }
    if (v5Original) {
      await prisma.vehicle.update({
        where: { id: 'vehicle-5' },
        data: {
          status: v5Original.status,
          currentBatterySoc: v5Original.currentBatterySoc,
          currentHubId: v5Original.currentHubId,
          currentParkingSpaceId: v5Original.currentParkingSpaceId,
        },
      });
    }
    if (cp4Original) {
      await prisma.chargingPoint.update({
        where: { id: cp4Original.id },
        data: { status: cp4Original.status },
      });
    }

    await prisma.$disconnect();
  }
}

runTests().catch((err) => {
  console.error('❌ Plan 1 E2E Suite Failed:', err);
  process.exit(1);
});
