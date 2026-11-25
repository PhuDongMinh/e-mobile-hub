import assert from 'node:assert/strict';
import prisma from '../core/database/prisma.js';
import {
  extractTimezoneOffset,
  formatIsoWithOffset,
  parseIsoInstantStrict,
} from '../core/utils/time.util.js';
import { chargingService, parkingService } from '../composition-root.js';

async function runDynamicTimezoneTests() {
  console.log('🌐 Running Dynamic Timezone Reflection Tests (PostgreSQL)...\n');

  // 1. Time Utility Unit Tests
  {
    assert.equal(extractTimezoneOffset('2026-11-17T09:00:00+07:00'), '+07:00');
    assert.equal(extractTimezoneOffset('2026-11-17T09:00:00+0700'), '+07:00');
    assert.equal(extractTimezoneOffset('2026-11-17T09:00:00+09:00'), '+09:00');
    assert.equal(extractTimezoneOffset('2026-11-17T09:00:00-05:00'), '-05:00');
    assert.equal(extractTimezoneOffset('2026-11-17T02:00:00.000Z'), 'Z');
    assert.equal(extractTimezoneOffset('2026-11-17T02:00:00z'), 'Z');
    assert.equal(extractTimezoneOffset('2026-11-17T09:00:00'), '+07:00');
    assert.equal(extractTimezoneOffset(undefined), '+07:00');
    assert.equal(extractTimezoneOffset(null), '+07:00');

    const sampleDate = new Date('2026-11-17T02:00:00.000Z');
    assert.equal(formatIsoWithOffset(sampleDate, 'Z'), '2026-11-17T02:00:00.000Z');
    assert.equal(formatIsoWithOffset(sampleDate, '+07:00'), '2026-11-17T09:00:00.000+07:00');
    assert.equal(formatIsoWithOffset(sampleDate, '+09:00'), '2026-11-17T11:00:00.000+09:00');
    assert.equal(formatIsoWithOffset(sampleDate, '-05:00'), '2026-11-16T21:00:00.000-05:00');
    console.log('✅ Part 1: time.util extraction & formatting validated (+07:00, +09:00, -05:00, Z)');
  }

  const createdParkingIds: string[] = [];
  const createdChargingIds: string[] = [];

  try {
    const baseFuture = Date.now() + 6 * 60 * 60 * 1000;
    const startUtc = new Date(baseFuture);
    const endUtc = new Date(baseFuture + 2 * 60 * 60 * 1000);

    // 2. Parking Service with +09:00 offset
    {
      const startTokyo = formatIsoWithOffset(startUtc, '+09:00');
      const endTokyo = formatIsoWithOffset(endUtc, '+09:00');

      const res = await parkingService.createReservation(
        {
          hubId: 'hub-1',
          slotId: 'parking-H01-private-043',
          startTime: startTokyo,
          endTime: endTokyo,
        },
        'user-student-1'
      );
      createdParkingIds.push(res.id);

      assert.ok(res.startTime.endsWith('+09:00'), 'startTime should reflect +09:00');
      assert.ok(res.endTime.endsWith('+09:00'), 'endTime should reflect +09:00');

      const detail = await parkingService.getReservationDetail(res.bookingCode);
      assert.ok(detail.startTime.endsWith('+09:00'));

      await parkingService.cancelReservation(res.bookingCode);
      console.log('✅ Part 2: ParkingService reflected +09:00 timezone end-to-end on Postgres');
    }

    // 3. Charging Service with Z (UTC) offset (paired ParkingReservation + ChargingReservation)
    {
      const chgReq = await chargingService.createChargingRequest(
        {
          hubId: 'hub-1',
          startTime: startUtc.toISOString(),
          endTime: endUtc.toISOString(),
          vehicleLabel: 'TZ Test EV Z',
          timezoneOffset: 'Z',
        },
        'user-student-1'
      );
      createdChargingIds.push(chgReq.reservationId);
      createdParkingIds.push(chgReq.parkingReservationId);

      assert.ok(chgReq.startTime.endsWith('Z'), 'startTime should end with Z');
      assert.ok(chgReq.endTime.endsWith('Z'), 'endTime should end with Z');
      assert.ok(chgReq.parkingStartTime.endsWith('Z'), 'parkingStartTime should end with Z');

      const detail = await chargingService.getSessionDetail(chgReq.sessionId);
      assert.ok(detail.schedule.startTime.endsWith('Z'));
      assert.ok(detail.schedule.holdUntil?.endsWith('Z'));

      await chargingService.cancelSession(chgReq.sessionId);
      console.log('✅ Part 3: ChargingService reflected Z (UTC) timezone end-to-end on Postgres');
    }

    // 4. Strict ISO-8601 + explicit timezone offset validation (BE Mục 6)
    {
      const utcInstant = parseIsoInstantStrict('2026-11-20T02:00:00Z', 'startTime');
      const vnInstant = parseIsoInstantStrict('2026-11-20T09:00:00+07:00', 'startTime');
      const compactOffsetInstant = parseIsoInstantStrict('2026-11-20T09:00:00+0700', 'startTime');
      assert.equal(utcInstant.toISOString(), '2026-11-20T02:00:00.000Z');
      assert.equal(vnInstant.toISOString(), '2026-11-20T02:00:00.000Z');
      assert.equal(compactOffsetInstant.toISOString(), '2026-11-20T02:00:00.000Z');

      assert.throws(() => parseIsoInstantStrict('2026-11-20T09:00:00', 'startTime'), /timezone offset/i);
      assert.throws(() => parseIsoInstantStrict('2026-02-30T09:00:00+07:00', 'startTime'), /invalid calendar date/i);

      await assert.rejects(
        () =>
          parkingService.createReservation(
            {
              hubId: 'hub-1',
              slotId: 'parking-H01-private-043',
              vehicleCategory: 'E_BIKE' as any,
              startTime: '2026-11-20T09:00:00',
              endTime: '2026-11-20T11:00:00+07:00',
            },
            'user-student-1'
          ),
        (err: any) => err?.statusCode === 400 && err?.errorCode === 'PARKING_WINDOW_INVALID'
      );

      await assert.rejects(
        () =>
          chargingService.createChargingRequest(
            {
              hubId: 'hub-1',
              startTime: '2026-02-30T09:00:00+07:00',
              endTime: '2026-02-30T11:00:00+07:00',
            },
            'user-student-1'
          ),
        (err: any) => err?.statusCode === 400 && err?.errorCode === 'CHARGING_WINDOW_INVALID'
      );

      console.log('✅ Part 4: parseIsoInstantStrict & Service 400 rejection verified (naive & Feb-30 blocked)');
    }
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
    await prisma.$disconnect();
  }

  console.log('\n🎉 All Dynamic Timezone Tests passed!');
}

runDynamicTimezoneTests().catch((err) => {
  console.error('❌ Dynamic Timezone Test failed:', err);
  process.exit(1);
});
