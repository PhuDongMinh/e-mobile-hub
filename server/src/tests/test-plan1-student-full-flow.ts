import 'dotenv/config';
import assert from 'node:assert/strict';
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
import prisma from '../core/database/prisma.js';
import { requestJson, signTestToken, startTestServer } from './helpers/http-test.helper.js';

async function runTests() {
  console.log('\n================================================================');
  console.log('🧪 Running Plan 1 Student Full Flow & Auto-Charging E2E Suite');
  console.log('================================================================\n');

  const testServer = await startTestServer();
  const { baseUrl } = testServer;

  const studentToken = signTestToken({
    id: 'user-student-2',
    email: 'student2@hcmut.edu.vn',
    role: Role.STUDENT,
    fullName: 'Student Demo 2',
  });

  const vTestOriginal = await prisma.vehicle.findUnique({ where: { id: 'vehicle-H01-013' } });
  const cp4Original = await prisma.chargingPoint.findUnique({ where: { id: 'charging-H02-004' } });

  const createdTripIds: string[] = [];
  const createdVehicleReservationIds: string[] = [];
  const createdParkingIds: string[] = [];
  const createdChargingIds: string[] = [];
  const createdIncidentIds: string[] = [];
  let returnedSlotId: string | null = null;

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
      where: { id: 'vehicle-H01-013' },
      data: {
        status: VehicleStatus.AVAILABLE,
        currentBatterySoc: 85,
        currentHubId: 'hub-1',
        currentParkingSpaceId: 'parking-H01-fleet-013',
        isLocked: true,
      },
    });
    await prisma.parkingSpace.update({
      where: { id: 'parking-H01-fleet-013' },
      data: { status: ParkingSpaceStatus.OCCUPIED },
    });

    const pickupRes = await requestJson(baseUrl, '/api/v1/vehicles/pickup', {
      method: 'POST',
      token: studentToken,
      body: { vehicleCode: 'EB-101013', destinationHubId: 'hub-2' },
    });
    assert.equal(pickupRes.status, 200, `Expected 200 on walk-up pickup, got ${JSON.stringify(pickupRes.body)}`);
    const tripId: string = pickupRes.body.data.tripId;
    createdTripIds.push(tripId);
    if (pickupRes.body.data.reservationId) {
      createdVehicleReservationIds.push(pickupRes.body.data.reservationId);
    }

    // Vùng trả xe: giả lập IoT đã gửi vị trí cuối của chuyến tại hub đích (xe vẫn khóa vì không có event vehicle.lock)
    const hub2 = await prisma.hub.findUniqueOrThrow({ where: { id: 'hub-2' } });
    await prisma.vehicleTelemetryLog.create({
      data: { vehicleId: 'vehicle-H01-013', tripId: tripId, latitude: hub2.latitude, longitude: hub2.longitude, currentBatterySoc: 22 },
    });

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
    const returnedVeh = await prisma.vehicle.findUnique({ where: { id: 'vehicle-H01-013' } });
    returnedSlotId = returnedVeh?.currentParkingSpaceId ?? null;

    const pendingFleetReq = await prisma.chargingReservation.findFirst({
      where: {
        vehicleId: 'vehicle-H01-013',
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

    const vQueued = await prisma.vehicle.findUnique({ where: { id: 'vehicle-H01-013' } });
    assert.equal(
      vQueued?.status,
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
        targetId: 'vehicle-H01-013',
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

    const vMaint = await prisma.vehicle.findUnique({ where: { id: 'vehicle-H01-013' } });
    assert.equal(vMaint?.status, VehicleStatus.MAINTENANCE);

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
        targetId: 'EB-101013',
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
        slotId: 'parking-H01-private-016',
        chargerId: 'charging-H01-016',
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
    await testServer.close();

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
    const slotsToRelease = ['parking-H01-private-016', ...(returnedSlotId ? [returnedSlotId] : [])];
    if (vTestOriginal) {
      await prisma.vehicle.update({
        where: { id: 'vehicle-H01-013' },
        data: { currentParkingSpaceId: null },
      });
    }
    await prisma.parkingSpace.updateMany({
      where: { id: { in: slotsToRelease } },
      data: { status: ParkingSpaceStatus.AVAILABLE },
    });
    await prisma.chargingPoint.updateMany({
      where: { id: { in: ['charging-H01-016'] } },
      data: { status: ChargingPointStatus.AVAILABLE },
    });
    if (createdTripIds.length > 0) {
      await prisma.vehicleTelemetryLog.deleteMany({ where: { tripId: { in: createdTripIds } } });
      await prisma.trip.deleteMany({ where: { id: { in: createdTripIds } } });
    }
    if (createdVehicleReservationIds.length > 0) {
      await prisma.vehicleReservation.deleteMany({
        where: { id: { in: createdVehicleReservationIds } },
      });
    }
    if (vTestOriginal) {
      await prisma.vehicle.update({
        where: { id: 'vehicle-H01-013' },
        data: {
          status: vTestOriginal.status,
          currentBatterySoc: vTestOriginal.currentBatterySoc,
          currentHubId: vTestOriginal.currentHubId,
          currentParkingSpaceId: vTestOriginal.currentParkingSpaceId,
        },
      });
      if (vTestOriginal.currentParkingSpaceId) {
        await prisma.parkingSpace.update({
          where: { id: vTestOriginal.currentParkingSpaceId },
          data: { status: ParkingSpaceStatus.OCCUPIED },
        });
      }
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
