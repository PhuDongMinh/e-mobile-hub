import assert from 'node:assert/strict';
import http from 'node:http';
import {
  ChargingPointStatus,
  ParkingSpaceStatus,
  Role,
  VehicleCategory,
} from '@e-mobile-hub/shared/domain/enum';
import { ParkingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { createApp } from '../app.js';
import { chargingService, parkingService } from '../composition-root.js';
import prisma from '../core/database/prisma.js';
import { ChargingPolicyPrismaRepository } from '../modules/charging/repository/charging-policy.prisma.repo.js';
import { ChargingPrismaRepository } from '../modules/charging/repository/charging.prisma.repo.js';
import { ParkingPrismaRepository } from '../modules/parking/repository/parking.prisma.repo.js';

async function requestJson(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

function isoVnOffset(hoursFromNow: number): string {
  const target = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
  const shifted = new Date(target.getTime() + 7 * 60 * 60 * 1000);
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mi = String(shifted.getUTCMinutes()).padStart(2, '0');
  const ss = String(shifted.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+07:00`;
}

async function runMuc9QueryHardeningTests() {
  console.log('🚀 Running Mục 9 Query Optimization, Indexes & Transaction Tests...\n');

  const { app } = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const parkingRepo = new ParkingPrismaRepository();
  const chargingRepo = new ChargingPrismaRepository();
  const policyRepo = new ChargingPolicyPrismaRepository();

  const createdParkingIds: string[] = [];
  const createdChargingIds: string[] = [];

  try {
    // Ensure student2 starts clean in case a previous interrupted run left rows behind
    await prisma.parkingSession.deleteMany({
      where: { reservation: { userId: 'user-student-2' } },
    });
    await prisma.chargingSession.deleteMany({
      where: { reservation: { userId: 'user-student-2' } },
    });
    await prisma.chargingReservation.deleteMany({
      where: { userId: 'user-student-2' },
    });
    await prisma.parkingReservation.deleteMany({
      where: { userId: 'user-student-2' },
    });

    // 1. Verify PostgreSQL composite indexes + partial unique index preservation
    const indexRows = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename IN ('parking_reservations', 'charging_reservations')
    `;
    const indexNames = new Set(indexRows.map((r) => r.indexname));
    for (const expectedIndex of [
      'uq_active_charging_per_parking',
      'parking_reservations_hub_id_status_start_time_end_time_idx',
      'parking_reservations_parking_space_id_status_start_time_end_idx',
      'parking_reservations_user_id_status_updated_at_idx',
      'charging_reservations_charging_point_id_status_start_time_e_idx',
      'charging_reservations_hub_id_source_status_idx',
      'charging_reservations_parking_reservation_id_status_idx',
      'charging_reservations_user_id_status_updated_at_idx',
    ]) {
      assert.ok(indexNames.has(expectedIndex), `Missing expected Postgres index: ${expectedIndex}`);
    }
    console.log('✅ Step 1: Verified all 7 composite indexes + partial unique index in PostgreSQL');

    // 2. Verify P2025 single-roundtrip null returns & SQL aggregates
    const missingResUpdate = await parkingRepo.updateReservation('nonexistent-res-id', {
      chargingRequested: false,
    });
    assert.equal(missingResUpdate, null);

    const missingSpaceUpdate = await parkingRepo.updateParkingSpaceStatus(
      'nonexistent-space-id',
      ParkingSpaceStatus.AVAILABLE
    );
    assert.equal(missingSpaceUpdate, null);

    const missingChargerUpdate = await chargingRepo.updateChargerStatus(
      'nonexistent-charger-id',
      ChargingPointStatus.AVAILABLE
    );
    assert.equal(missingChargerUpdate, null);

    const missingPolicyUpdate = await policyRepo.updatePolicy('nonexistent-policy-id', {
      name: 'No-Op',
    });
    assert.equal(missingPolicyUpdate, null);

    const activePolicies = await policyRepo.findActivePolicies();
    assert.ok(activePolicies.length >= 1);
    assert.ok(activePolicies.every((p) => p.isActive));

    const since7Days = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const noShowInfo = await parkingRepo.getUserNoShowInfo('user-student-noshow', since7Days);
    assert.ok(noShowInfo.count >= 3, `Expected >= 3 no-show records, got ${noShowInfo.count}`);
    assert.ok(noShowInfo.latestExpiredAt instanceof Date);
    console.log('✅ Step 2: P2025 direct updates, findActivePolicies, and SQL aggregate no-show verified');

    // 3. Verify opt-in pagination vs backward-compatible array responses
    const student2Login = await requestJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'student2@hcmut.edu.vn', password: 'StudentPassword123!' },
    });
    assert.equal(student2Login.status, 200);
    const student2Token = student2Login.body.data.token as string;
    const student2Id = student2Login.body.data.user.id as string;

    for (const [offsetHours, slotId] of [
      [30, 'parking-13'],
      [34, 'parking-13'],
      [38, 'parking-14'],
    ] as const) {
      const hubId = slotId === 'parking-14' ? 'hub-3' : 'hub-2';
      const created = await parkingService.createReservation(
        {
          hubId,
          slotId,
          vehicleCategory: VehicleCategory.E_BIKE,
          startTime: isoVnOffset(offsetHours),
          endTime: isoVnOffset(offsetHours + 2),
        },
        student2Id
      );
      createdParkingIds.push(created.id);
    }

    const legacyParkingRes = await requestJson(baseUrl, '/api/v1/parking/reservations', {
      token: student2Token,
    });
    assert.equal(legacyParkingRes.status, 200);
    assert.ok(Array.isArray(legacyParkingRes.body.data), 'Unpaginated endpoint must keep returning array');
    assert.equal(legacyParkingRes.body.data.length, 3);

    const page1Res = await requestJson(
      baseUrl,
      '/api/v1/parking/reservations?page=1&limit=2',
      { token: student2Token }
    );
    assert.equal(page1Res.status, 200);
    assert.equal(page1Res.body.data.items.length, 2);
    assert.deepEqual(page1Res.body.data.pagination, {
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: true,
    });

    const page2Res = await requestJson(
      baseUrl,
      '/api/v1/parking/reservations?page=2&limit=2',
      { token: student2Token }
    );
    assert.equal(page2Res.status, 200);
    assert.equal(page2Res.body.data.items.length, 1);
    assert.equal(page2Res.body.data.pagination.hasNextPage, false);
    assert.notEqual(
      page1Res.body.data.items[0].id,
      page2Res.body.data.items[0].id,
      'Pages must not repeat items'
    );

    const student1Login = await requestJson(baseUrl, '/api/v1/auth/demo-login', {
      method: 'POST',
      body: { role: Role.STUDENT },
    });
    assert.equal(student1Login.status, 200);
    const student1Token = student1Login.body.data.token as string;

    const chargingPage1 = await requestJson(
      baseUrl,
      '/api/v1/charging/sessions?status=COMPLETED&page=1&limit=1',
      { token: student1Token }
    );
    assert.equal(chargingPage1.status, 200);
    assert.equal(chargingPage1.body.data.items.length, 1);
    assert.equal(chargingPage1.body.data.items[0].status, 'COMPLETED');
    assert.ok(chargingPage1.body.data.pagination.total >= 2);
    assert.equal(chargingPage1.body.data.pagination.hasNextPage, true);
    console.log('✅ Step 3: Opt-in SQL pagination & flowStatus filtering verified');

    // 4. Verify worker cutoff ignores future MY_EV reservations
    const futureChg = await chargingService.createChargingRequest(
      {
        hubId: 'hub-2',
        chargerId: 'charging-6',
        startTime: isoVnOffset(42),
        endTime: isoVnOffset(44),
        vehicleLabel: 'Future Cutoff EV',
      },
      student2Id
    );
    createdChargingIds.push(futureChg.reservationId);
    createdParkingIds.push(futureChg.parkingReservationId);

    const graceCutoffNow = new Date(Date.now() - 15 * 60 * 1000);
    const expiredHolds = await chargingRepo.findExpiredMyEvHolds(graceCutoffNow);
    assert.equal(
      expiredHolds.some((h) => h.reservation.id === futureChg.reservationId),
      false,
      'Future MY_EV booking must not be fetched by findExpiredMyEvHolds'
    );
    console.log('✅ Step 4: Worker SQL cutoff ignores future MY_EV reservations');

    // 5. Verify concurrent race-condition safety on createReservation & checkIn
    const raceStart = isoVnOffset(46);
    const raceEnd = isoVnOffset(48);
    const raceCreateResults = await Promise.allSettled([
      parkingService.createReservation(
        {
          hubId: 'hub-2',
          slotId: 'parking-13',
          vehicleCategory: VehicleCategory.E_BIKE,
          startTime: raceStart,
          endTime: raceEnd,
        },
        student2Id
      ),
      parkingService.createReservation(
        {
          hubId: 'hub-2',
          slotId: 'parking-13',
          vehicleCategory: VehicleCategory.E_BIKE,
          startTime: raceStart,
          endTime: raceEnd,
        },
        student2Id
      ),
    ]);

    const fulfilledCreates = raceCreateResults.filter((r) => r.status === 'fulfilled');
    const rejectedCreates = raceCreateResults.filter((r) => r.status === 'rejected');
    for (const r of fulfilledCreates) {
      createdParkingIds.push((r as PromiseFulfilledResult<any>).value.id);
    }
    assert.equal(fulfilledCreates.length, 1, 'Only 1 concurrent createReservation may win');
    assert.equal(rejectedCreates.length, 1);

    const immediateStart = new Date(Date.now() - 1000).toISOString();
    const immediateEnd = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const checkInTarget = await parkingService.createReservation(
      {
        hubId: 'hub-3',
        slotId: 'parking-14',
        vehicleCategory: VehicleCategory.E_BIKE,
        startTime: immediateStart,
        endTime: immediateEnd,
      },
      student2Id
    );
    createdParkingIds.push(checkInTarget.id);

    const checkInNow = new Date();
    const actor = {
      id: student2Id,
      email: 'student2@hcmut.edu.vn',
      fullName: 'Student Demo 2',
      role: Role.STUDENT,
    };
    const raceCheckInResults = await Promise.allSettled([
      parkingService.checkIn(checkInTarget.bookingCode, actor, checkInNow),
      parkingService.checkIn(checkInTarget.bookingCode, actor, checkInNow),
    ]);

    const fulfilledCheckIns = raceCheckInResults.filter((r) => r.status === 'fulfilled');
    const rejectedCheckIns = raceCheckInResults.filter((r) => r.status === 'rejected');
    assert.equal(fulfilledCheckIns.length, 1, 'Only 1 concurrent checkIn may win');
    assert.equal(rejectedCheckIns.length, 1);
    assert.equal(
      (rejectedCheckIns[0] as PromiseRejectedResult).reason?.errorCode,
      ParkingErrorCode.PARKING_CANNOT_CHECKIN
    );

    const sessionsCount = await prisma.parkingSession.count({
      where: { parkingReservationId: checkInTarget.id },
    });
    assert.equal(sessionsCount, 1);

    await parkingService.endParking(checkInTarget.bookingCode, actor, new Date());
    console.log('✅ Step 5: Concurrent createReservation & checkIn CAS/transaction guards verified');

    console.log('\n🎉 All Mục 9 Query Hardening & Transaction Tests Passed!');
  } finally {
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
      where: { id: { in: ['parking-13', 'parking-14', 'parking-cp-6'] } },
      data: { status: ParkingSpaceStatus.AVAILABLE },
    });
    await prisma.chargingPoint.updateMany({
      where: { id: { in: ['charging-6'] } },
      data: { status: ChargingPointStatus.OPERATIONAL },
    });
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  }
}

runMuc9QueryHardeningTests().catch((err) => {
  console.error('❌ Mục 9 tests failed:', err);
  process.exit(1);
});
