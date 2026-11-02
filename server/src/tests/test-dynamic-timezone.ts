import assert from 'node:assert/strict';
import { initializeState } from '../state/initializeState.js';
import { extractTimezoneOffset, formatIsoWithOffset } from '../core/utils/time.util.js';
import { parkingService } from '../modules/parking/parking.service.js';
import { chargingService } from '../modules/charging/charging.service.js';

async function runDynamicTimezoneTests() {
  (globalThis as any).__EMH_STATE__ = initializeState();

  console.log('🌐 Running Dynamic Timezone Reflection Tests...\n');

  // ================= 1. Time Utility Unit Tests =================
  {
    assert.equal(extractTimezoneOffset('2026-11-03T09:00:00+07:00'), '+07:00');
    assert.equal(extractTimezoneOffset('2026-11-03T09:00:00+0700'), '+07:00');
    assert.equal(extractTimezoneOffset('2026-11-03T09:00:00+09:00'), '+09:00');
    assert.equal(extractTimezoneOffset('2026-11-03T09:00:00-05:00'), '-05:00');
    assert.equal(extractTimezoneOffset('2026-11-03T02:00:00.000Z'), 'Z');
    assert.equal(extractTimezoneOffset('2026-11-03T02:00:00z'), 'Z');
    assert.equal(extractTimezoneOffset('2026-11-03T09:00:00'), '+07:00'); // default fallback
    assert.equal(extractTimezoneOffset(undefined), '+07:00');
    assert.equal(extractTimezoneOffset(null), '+07:00');

    const sampleDate = new Date('2026-11-03T02:00:00.000Z');
    assert.equal(formatIsoWithOffset(sampleDate, 'Z'), '2026-11-03T02:00:00.000Z');
    assert.equal(formatIsoWithOffset(sampleDate, '+07:00'), '2026-11-03T09:00:00.000+07:00');
    assert.equal(formatIsoWithOffset(sampleDate, '+09:00'), '2026-11-03T11:00:00.000+09:00');
    assert.equal(formatIsoWithOffset(sampleDate, '-05:00'), '2026-11-02T21:00:00.000-05:00');

    console.log('✅ Part 1: time.util extraction & formatting validated for +07:00, +09:00, -05:00, and Z');
  }

  // ================= 2. Parking Service with UTC+7 (+07:00) =================
  {
    const startIso = '2026-11-03T09:00:00+07:00';
    const endIso = '2026-11-03T11:00:00+07:00';

    const res = await parkingService.createReservation(
      {
        hubId: 'hub-1',
        slotId: 'parking-1',
        startTime: startIso,
        endTime: endIso,
      },
      'user-tz-vn'
    );

    assert.ok(res.startTime.endsWith('+07:00'), `startTime should end with +07:00, got: ${res.startTime}`);
    assert.ok(res.endTime.endsWith('+07:00'), `endTime should end with +07:00, got: ${res.endTime}`);
    assert.ok(res.arriveBy.endsWith('+07:00'), `arriveBy should end with +07:00, got: ${res.arriveBy}`);
    assert.ok(res.freeCancellationUntil.endsWith('+07:00'), `freeCancellationUntil should end with +07:00, got: ${res.freeCancellationUntil}`);
    assert.ok(res.createdAt.endsWith('+07:00'), `createdAt should end with +07:00, got: ${res.createdAt}`);

    // Verify Detail
    const detail = await parkingService.getReservationDetail(res.bookingCode);
    assert.ok(detail.startTime.endsWith('+07:00'));
    assert.ok(detail.endTime.endsWith('+07:00'));
    assert.ok(detail.arriveBy.endsWith('+07:00'));

    // Check-in at 09:05 (+07:00)
    const checkInTime = new Date('2026-11-03T02:05:00.000Z');
    const checkedIn = await parkingService.checkIn(res.bookingCode, checkInTime);
    assert.ok(checkedIn.checkInAt?.endsWith('+07:00'));

    // Extend by 30 mins
    const extended = await parkingService.extendReservation(res.bookingCode, { extensionMinutes: 30 });
    assert.ok(extended.newEndTime.endsWith('+07:00'));
    assert.ok(extended.message.includes('+07:00'));

    // End parking
    const exitTime = new Date('2026-11-03T03:00:00.000Z');
    const ended = await parkingService.endParking(res.bookingCode, exitTime);
    assert.ok(ended.checkOutAt.endsWith('+07:00'));

    console.log('✅ Part 2: Parking reservation lifecycle with +07:00 preserved and reflected throughout all responses');
  }

  // ================= 3. Parking Service with Tokyo Timezone (+09:00) =================
  {
    const tokyoStart = '2026-11-03T18:00:00+09:00';
    const tokyoEnd = '2026-11-03T20:00:00+09:00';

    const resTokyo = await parkingService.createReservation(
      {
        hubId: 'hub-1',
        slotId: 'parking-2',
        startTime: tokyoStart,
        endTime: tokyoEnd,
      },
      'user-tz-tokyo'
    );

    assert.ok(resTokyo.startTime.endsWith('+09:00'), `Tokyo startTime should end with +09:00, got: ${resTokyo.startTime}`);
    assert.ok(resTokyo.endTime.endsWith('+09:00'), `Tokyo endTime should end with +09:00, got: ${resTokyo.endTime}`);
    assert.ok(resTokyo.arriveBy.endsWith('+09:00'), `Tokyo arriveBy should end with +09:00, got: ${resTokyo.arriveBy}`);

    const detailTokyo = await parkingService.getReservationDetail(resTokyo.bookingCode);
    assert.ok(detailTokyo.startTime.endsWith('+09:00'));
    assert.ok(detailTokyo.endTime.endsWith('+09:00'));

    console.log('✅ Part 3: Parking reservation lifecycle with Tokyo (+09:00) preserved and reflected accurately');
  }

  // ================= 4. Charging Service with Timezone =================
  {
    const baseNow = new Date('2026-11-03T03:00:00.000Z'); // 10:00 UTC+7

    // 4a. Default (+07:00)
    const chgReqDefault = await chargingService.createChargingRequest(
      {
        hubId: 'hub-1',
        vehicleSource: 'MY_EV',
        battery: 35,
        leaveBy: '17:30',
        vehicleLabel: 'VN Student EV',
      },
      'user-student-vn',
      baseNow
    );

    assert.ok(chgReqDefault.assignedAt.endsWith('+07:00'), `assignedAt should end with +07:00, got: ${chgReqDefault.assignedAt}`);
    assert.ok(chgReqDefault.holdUntil.endsWith('+07:00'), `holdUntil should end with +07:00, got: ${chgReqDefault.holdUntil}`);

    const sessionDetail = await chargingService.getSessionDetail(chgReqDefault.sessionId, baseNow);
    assert.ok(sessionDetail.schedule.assignedAt?.endsWith('+07:00'));
    assert.ok(sessionDetail.schedule.holdUntil?.endsWith('+07:00'));

    // Plug in and stop
    await chargingService.plugInSession(chgReqDefault.sessionId, baseNow);
    const stopped = await chargingService.stopCharging(chgReqDefault.sessionId, new Date('2026-11-03T03:30:00.000Z'));
    assert.ok(stopped.endedAt.endsWith('+07:00'));

    // 4b. Explicit Tokyo timezone (+09:00)
    const chgReqTokyo = await chargingService.createChargingRequest(
      {
        hubId: 'hub-2',
        vehicleSource: 'MY_EV',
        battery: 40,
        leaveBy: '18:00',
        vehicleLabel: 'Tokyo Exchange Student EV',
        timezoneOffset: '+09:00',
      },
      'user-student-tokyo',
      baseNow
    );

    assert.ok(chgReqTokyo.assignedAt.endsWith('+09:00'), `Tokyo assignedAt should end with +09:00, got: ${chgReqTokyo.assignedAt}`);
    assert.ok(chgReqTokyo.holdUntil.endsWith('+09:00'), `Tokyo holdUntil should end with +09:00, got: ${chgReqTokyo.holdUntil}`);

    const cancelled = await chargingService.cancelSession(chgReqTokyo.sessionId, baseNow);
    assert.ok(cancelled.cancelledAt.endsWith('+09:00'));

    console.log('✅ Part 4: Charging session lifecycle with default +07:00 and custom +09:00 offset verified');
  }

  console.log('\n🎉 ALL DYNAMIC TIMEZONE REFLECTION TESTS PASSED SUCCESSFULLY! 🚀');
}

runDynamicTimezoneTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
