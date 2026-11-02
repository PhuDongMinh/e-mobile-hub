import assert from 'node:assert/strict';
import { initializeState } from '../state/initializeState.js';
import { parkingService } from '../modules/parking/parking.service.js';
import { AppError } from '../core/errors/app.error.js';
import { ParkingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { ParkingUnavailableAlternativeDto } from '../modules/parking/parking.dto.js';
import { parkingSweeperWorker } from '../modules/parking/parking.worker.js';

async function runParkingServiceTests() {
  (globalThis as any).__EMH_STATE__ = initializeState();

  console.log('🚀 Running Refactored UI-08 Parking (Module 0 & 1) Tests...\n');

  const now = Date.now();
  const startIso = new Date(now + 2 * 60 * 60 * 1000).toISOString(); // +2h
  const endIso = new Date(now + 4 * 60 * 60 * 1000).toISOString();   // +4h

  // 1. General hub availability
  {
    const res = await parkingService.checkAvailability({
      hubId: 'hub-1',
      startTime: startIso,
      endTime: endIso,
    });
    assert.equal(res.isAvailable, true);
    assert.ok(res.availableSpaces > 0);
    console.log('✅ Step 1: General hub availability passed', {
      availableSpaces: res.availableSpaces,
      message: res.message,
    });
  }

  // 2. Specific slot availability (P-01)
  {
    const res = await parkingService.checkAvailability({
      hubId: 'hub-1',
      slotId: 'parking-1',
      startTime: startIso,
      endTime: endIso,
    });
    assert.equal(res.isAvailable, true);
    assert.equal((res as any).slot?.id, 'parking-1');
    assert.equal((res as any).slot?.slotNumber, 'P-01');
    console.log('✅ Step 2: Specific slot availability (P-01) passed', (res as any).slot);
  }

  // 3. Validation: Duration < 30 minutes
  {
    const shortEnd = new Date(now + 2 * 60 * 60 * 1000 + 15 * 60 * 1000).toISOString();
    try {
      await parkingService.checkAvailability({
        hubId: 'hub-1',
        slotId: 'parking-1',
        startTime: startIso,
        endTime: shortEnd,
      });
      assert.fail('Should have thrown error for duration < 30 min');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.statusCode, 400);
      assert.equal(err.errorCode, ParkingErrorCode.PARKING_WINDOW_INVALID);
      console.log('✅ Step 3: Rejected duration < 30m with PARKING_WINDOW_INVALID');
    }
  }

  // 4. Validation: Past start time
  {
    const pastStart = new Date(now - 10 * 60 * 1000).toISOString();
    const pastEnd = new Date(now + 60 * 60 * 1000).toISOString();
    try {
      await parkingService.checkAvailability({
        hubId: 'hub-1',
        slotId: 'parking-1',
        startTime: pastStart,
        endTime: pastEnd,
      });
      assert.fail('Should have thrown error for past startTime');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.statusCode, 400);
      assert.equal(err.errorCode, ParkingErrorCode.PARKING_WINDOW_INVALID);
      console.log('✅ Step 4: Rejected past startTime with PARKING_WINDOW_INVALID');
    }
  }

  // 5. Create reservation on parking-1
  let bookingCode = '';
  {
    const reservation = await parkingService.createReservation(
      {
        hubId: 'hub-1',
        slotId: 'parking-1',
        startTime: startIso,
        endTime: endIso,
      },
      'user-student-1'
    );
    assert.ok(reservation.id, 'Should have UUID');
    assert.match(reservation.bookingCode, /^PK-[A-Z0-9]{6}$/, 'Booking code format should match PK-XXXXXX');
    assert.equal(reservation.slotNumber, 'P-01');
    assert.equal(reservation.status, 'CONFIRMED');
    assert.ok(reservation.arriveBy, 'Should have derived arriveBy');
    assert.ok(reservation.freeCancellationUntil, 'Should have derived freeCancellationUntil');

    bookingCode = reservation.bookingCode;
    console.log('✅ Step 5: Created reservation successfully', {
      id: reservation.id,
      bookingCode: reservation.bookingCode,
      slot: reservation.slotNumber,
    });
  }

  // 6. Check availability on parking-1 again -> returns 200 with isAvailable: false and alternatives!
  {
    const res = await parkingService.checkAvailability({
      hubId: 'hub-1',
      slotId: 'parking-1',
      startTime: startIso,
      endTime: endIso,
    });
    assert.equal(res.isAvailable, false);
    const unavailableDto = res as ParkingUnavailableAlternativeDto;
    assert.equal(unavailableDto.conflictedSlot.slotNumber, 'P-01');
    assert.ok(unavailableDto.alternatives.otherSlot, 'Should suggest another free slot in same hub');
    console.log('✅ Step 6: Dedicated DTO returned with isAvailable: false and alternative:', {
      conflictedSlot: unavailableDto.conflictedSlot.slotNumber,
      alternativeSlot: unavailableDto.alternatives.otherSlot?.slotNumber,
    });
  }

  // 7. Check availability with excludeBookingCode -> Should be free
  {
    const res = await parkingService.checkAvailability({
      hubId: 'hub-1',
      slotId: 'parking-1',
      startTime: startIso,
      endTime: endIso,
      excludeBookingCode: bookingCode,
    });
    assert.equal(res.isAvailable, true);
    console.log('✅ Step 7: excludeBookingCode successfully ignored own booking');
  }

  // 8. Prevent double-booking on parking-1 -> 409 Conflict
  {
    try {
      await parkingService.createReservation(
        {
          hubId: 'hub-1',
          slotId: 'parking-1',
          startTime: startIso,
          endTime: endIso,
        },
        'user-student-2'
      );
      assert.fail('Should have thrown 409 Conflict for double-booking');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.statusCode, 409);
      assert.equal(err.errorCode, ParkingErrorCode.PARKING_SCHEDULE_CONFLICT);
      console.log('✅ Step 8: Prevented double-booking with 409 PARKING_SCHEDULE_CONFLICT');
    }
  }

  // 9. Auto-assign free slot when slotId is omitted
  {
    const autoReserved = await parkingService.createReservation(
      {
        hubId: 'hub-1',
        startTime: startIso,
        endTime: endIso,
      },
      'user-student-3'
    );
    assert.notEqual(autoReserved.slotId, 'parking-1');
    console.log('✅ Step 9: Auto-assigned slot successfully to another free slot:', autoReserved.slotNumber);
  }

  // 9b. 50% Advance Booking Quota Enforcement
  {
    // Hub 1 has 3 private-eligible slots (P-01, P-02, P-05). Quota limit = ceil(3 * 0.5) = 2.
    // 2 are already reserved (parking-1 in Step 5, parking-2 in Step 9).
    // Attempting a 3rd reservation in the same window MUST be rejected!
    try {
      await parkingService.createReservation(
        {
          hubId: 'hub-1',
          startTime: startIso,
          endTime: endIso,
        },
        'user-student-quota-exceeded'
      );
      assert.fail('Should fail due to 50% advance quota exceeded');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.statusCode, 409);
      assert.equal(err.errorCode, ParkingErrorCode.PARKING_ADVANCE_QUOTA_EXCEEDED);
      console.log('✅ Step 9b: 3rd reservation rejected with PARKING_ADVANCE_QUOTA_EXCEEDED (50% quota enforced)');
    }

    // Availability check for this saturated window also returns isAvailable: false
    const availCheck = await parkingService.checkAvailability({
      hubId: 'hub-1',
      startTime: startIso,
      endTime: endIso,
    });
    assert.equal(availCheck.isAvailable, false);
    assert.match(availCheck.message, /quota reached/i);
    console.log('✅ Step 9b: checkAvailability correctly reports quota reached for the window');
  }

  // ================= MODULE 2 TESTS =================

  // 10. getReservationDetail - Initial state (BOOKED, > 15m early)
  {
    const detail = await parkingService.getReservationDetail(bookingCode);
    assert.equal(detail.bookingCode, bookingCode);
    assert.equal(detail.displayStatus, 'BOOKED');
    assert.equal(detail.canCheckIn, false, 'Should not allow check-in more than 15 minutes before start');
    assert.equal(detail.canCancel, true);
    assert.equal(detail.canExtend, true);
    assert.ok(detail.extendOptions.length === 3, 'Should have 3 extend options (30m, 60m, 120m)');
    console.log('✅ Step 10: getReservationDetail returned valid details, dynamic status BOOKED, and 3 extend options');
  }

  // 11. checkIn - Rejected if too early (> 15 minutes before startTime)
  {
    try {
      await parkingService.checkIn(bookingCode, new Date(now)); // now is 2 hours before start
      assert.fail('Should fail check-in when too early');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.statusCode, 400);
      assert.equal(err.errorCode, ParkingErrorCode.PARKING_CANNOT_CHECKIN);
      console.log('✅ Step 11: checkIn rejected when too early (> 15 mins before start)');
    }
  }

  // 12. checkIn - Successful within early window (e.g. 5 minutes before start)
  {
    const startTimeDate = new Date(startIso);
    const validCheckInTime = new Date(startTimeDate.getTime() - 5 * 60 * 1000); // 5 mins before start

    const checkInResult = await parkingService.checkIn(bookingCode, validCheckInTime);
    assert.equal(checkInResult.status, 'CHECKED_IN');
    assert.ok(checkInResult.checkInAt);

    const live = (globalThis as any).__EMH_STATE__;
    const slot = live.parkingSpaces.find((s: any) => s.id === checkInResult.slotId);
    assert.equal(slot.status, 'OCCUPIED', 'Parking slot must be set to OCCUPIED on check-in');
    console.log('✅ Step 12: checkIn successful at valid time window, slot marked OCCUPIED');
  }

  // 13. getReservationDetail - After check-in (PARKED)
  {
    const detail = await parkingService.getReservationDetail(bookingCode);
    assert.equal(detail.displayStatus, 'PARKED');
    assert.ok(detail.checkInAt);
    console.log('✅ Step 13: getReservationDetail reflects displayStatus PARKED');
  }

  // 14. changeReservationTime - Rejected when already checked in
  {
    try {
      const newStart = new Date(now + 3 * 60 * 60 * 1000).toISOString();
      const newEnd = new Date(now + 5 * 60 * 60 * 1000).toISOString();
      await parkingService.changeReservationTime(bookingCode, { startTime: newStart, endTime: newEnd });
      assert.fail('Should fail changing time when vehicle already checked in');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.statusCode, 400);
      assert.equal(err.errorCode, ParkingErrorCode.PARKING_WINDOW_INVALID);
      console.log('✅ Step 14: changeReservationTime rejected when vehicle is already checked in');
    }
  }

  // 15. extendReservation - Extends reservation by +30 minutes
  {
    const extendRes = await parkingService.extendReservation(bookingCode, { extensionMinutes: 30 });
    assert.equal(extendRes.bookingCode, bookingCode);
    const originalEndMs = new Date(endIso).getTime();
    const expectedEndMs = originalEndMs + 30 * 60 * 1000;
    assert.equal(new Date(extendRes.newEndTime).getTime(), expectedEndMs);
    console.log('✅ Step 15: extendReservation (+30 mins) updated endTime successfully');
  }

  // 16. endParking - Vehicle exits, slot restored to AVAILABLE, status COMPLETED
  {
    const exitTime = new Date(new Date(startIso).getTime() + 60 * 60 * 1000); // 1h after start
    const endRes = await parkingService.endParking(bookingCode, exitTime);
    assert.equal(endRes.bookingCode, bookingCode);
    assert.ok(endRes.checkOutAt);

    const detail = await parkingService.getReservationDetail(bookingCode);
    assert.equal(detail.displayStatus, 'COMPLETED');
    assert.equal(detail.canExtend, false);
    assert.equal(detail.canCancel, false);

    const live = (globalThis as any).__EMH_STATE__;
    const slot = live.parkingSpaces.find((s: any) => s.id === detail.slotId);
    assert.equal(slot.status, 'AVAILABLE', 'Parking space must be released back to AVAILABLE');
    console.log('✅ Step 16: endParking completed session and restored slot to AVAILABLE');
  }

  // 17. Time Change & Cancellation Flow for a new reservation
  {
    const freshStart = new Date(now + 10 * 60 * 60 * 1000).toISOString();
    const freshEnd = new Date(now + 12 * 60 * 60 * 1000).toISOString();
    const freshReservation = await parkingService.createReservation(
      {
        hubId: 'hub-1',
        slotId: 'parking-2',
        startTime: freshStart,
        endTime: freshEnd,
      },
      'user-student-timechange'
    );

    // 17a. Change scheduled time
    const shiftedStart = new Date(now + 11 * 60 * 60 * 1000).toISOString();
    const shiftedEnd = new Date(now + 13 * 60 * 60 * 1000).toISOString();
    const updated = await parkingService.changeReservationTime(freshReservation.bookingCode, {
      startTime: shiftedStart,
      endTime: shiftedEnd,
    });
    assert.equal(updated.startTime, shiftedStart);
    assert.equal(updated.endTime, shiftedEnd);
    console.log('✅ Step 17a: changeReservationTime succeeded before check-in');

    // 17b. Cancel reservation (Free cancellation window: > 1h before start)
    const cancelRes = await parkingService.cancelReservation(freshReservation.bookingCode, new Date(now));
    assert.equal(cancelRes.bookingCode, freshReservation.bookingCode);
    assert.equal(cancelRes.isFreeCancellation, true);

    const live = (globalThis as any).__EMH_STATE__;
    const resInDb = live.parkingReservations.find((r: any) => r.id === freshReservation.id);
    assert.equal(resInDb.status, 'CANCELLED');
    assert.ok(resInDb.cancelledAt);
    console.log('✅ Step 17b: cancelReservation cancelled cleanly with isFreeCancellation: true');

    // 17c. Late cancellation (< 1h before start)
    const lateReservation = await parkingService.createReservation(
      {
        hubId: 'hub-2',
        slotId: 'parking-6',
        startTime: new Date(now + 45 * 60 * 1000).toISOString(), // 45m from now (< 1h)
        endTime: new Date(now + 120 * 60 * 1000).toISOString(),
      },
      'user-student-late-cancel'
    );
    const lateCancelRes = await parkingService.cancelReservation(lateReservation.bookingCode, new Date(now));
    assert.equal(lateCancelRes.isFreeCancellation, false);
    console.log('✅ Step 17c: Late cancellation (< 1h) succeeded and recorded isFreeCancellation: false');
  }

  // ================= MODULE 3 TESTS =================

  // 18. No-Show Sweeper: Sweep expired unconfirmed reservations past 15m grace period
  {
    const live = (globalThis as any).__EMH_STATE__;
    const expiredBookingCode = 'PK-EXPIRE1';
    live.parkingReservations.push({
      id: 'res-noshow-1',
      bookingCode: expiredBookingCode,
      userId: 'user-student-noshow',
      hubId: 'hub-1',
      parkingSpaceId: 'parking-1',
      vehicleCategory: 'E_MOTORCYCLE',
      status: 'CONFIRMED',
      startTime: new Date(now - 20 * 60 * 1000), // 20m ago (> 15m grace)
      endTime: new Date(now + 60 * 60 * 1000),
      checkInAt: null,
      checkOutAt: null,
      cancelledAt: null,
      createdAt: new Date(now - 60 * 60 * 1000),
      updatedAt: new Date(now - 60 * 60 * 1000),
    });
    live.parkingSpaces.find((s: any) => s.id === 'parking-1').status = 'RESERVED';

    const sweepResult = await parkingService.sweepExpiredReservations(new Date(now));
    assert.ok(sweepResult.sweptCount >= 1);
    assert.ok(sweepResult.expiredBookingCodes.includes(expiredBookingCode));

    const expiredRes = live.parkingReservations.find((r: any) => r.bookingCode === expiredBookingCode);
    assert.equal(expiredRes.status, 'EXPIRED', 'Unconfirmed reservation must be set to EXPIRED');

    const slotP01 = live.parkingSpaces.find((s: any) => s.id === 'parking-1');
    assert.equal(slotP01.status, 'AVAILABLE', 'Slot must be released back to AVAILABLE');
    console.log('✅ Step 18: No-show Sweeper automatically transitioned expired ticket to EXPIRED and released slot');
  }

  // 19. No-Show Penalty & Blocking: Sweeper sets blockedUntil on user upon reaching 3 no-shows, blocking advance reservations in O(1)
  {
    const violatorId = 'user-student-violator-3x';
    const live = (globalThis as any).__EMH_STATE__;

    // Register user in live.users
    live.users.push({
      id: violatorId,
      email: 'violator@hcmut.edu.vn',
      fullName: 'Violator Student',
      passwordHash: 'hash',
      role: 'STUDENT',
      status: 'ACTIVE',
      blockedUntil: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Inject 2 previous expired reservations within the last 30 days
    for (let i = 1; i <= 2; i++) {
      live.parkingReservations.push({
        id: `res-violator-${i}`,
        bookingCode: `PK-VIO00${i}`,
        userId: violatorId,
        hubId: 'hub-1',
        parkingSpaceId: 'parking-1',
        vehicleCategory: 'E_MOTORCYCLE',
        status: 'EXPIRED',
        startTime: new Date(now - (i + 1) * 24 * 60 * 60 * 1000),
        endTime: new Date(now - (i + 1) * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000),
        checkInAt: null,
        checkOutAt: null,
        cancelledAt: null,
        createdAt: new Date(now - (i + 1) * 24 * 60 * 60 * 1000),
        updatedAt: new Date(now - (i + 1) * 24 * 60 * 60 * 1000),
      });
    }

    // Add a 3rd reservation that is currently overdue (> 15m)
    live.parkingReservations.push({
      id: 'res-violator-3',
      bookingCode: 'PK-VIO003',
      userId: violatorId,
      hubId: 'hub-1',
      parkingSpaceId: 'parking-1',
      vehicleCategory: 'E_MOTORCYCLE',
      status: 'CONFIRMED',
      startTime: new Date(now - 25 * 60 * 1000), // 25m ago
      endTime: new Date(now + 60 * 60 * 1000),
      checkInAt: null,
      checkOutAt: null,
      cancelledAt: null,
      createdAt: new Date(now - 60 * 60 * 1000),
      updatedAt: new Date(now - 60 * 60 * 1000),
    });

    // Run sweeper -> sweeps the 3rd reservation, detects total >= 3, and updates user.blockedUntil!
    await parkingService.sweepExpiredReservations(new Date(now));

    const violatorUser = live.users.find((u: any) => u.id === violatorId);
    assert.ok(violatorUser.blockedUntil, 'User blockedUntil must be set by sweeper after 3rd no-show');
    assert.ok(new Date(violatorUser.blockedUntil).getTime() > now, 'Penalty must be in the future (7 days)');

    // Now test that createReservation is immediately blocked in O(1) via user.blockedUntil
    try {
      await parkingService.createReservation(
        {
          hubId: 'hub-2',
          slotId: 'parking-6',
          startTime: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
          endTime: new Date(now + 26 * 60 * 60 * 1000).toISOString(),
        },
        violatorId
      );
      assert.fail('Should fail due to no-show block');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.statusCode, 403);
      assert.equal(err.errorCode, ParkingErrorCode.USER_RESERVATION_BLOCKED_NOSHOW);
      console.log('✅ Step 19: Sweeper assigned blockedUntil on 3rd violation; createReservation blocked with 403 in O(1)');
    }
  }

  // 20. Hardware Bay Fault & Automatic Reallocation
  {
    // Hub 2 has parking-6 (P-B01) and parking-7 (P-B02)
    const futureStart = new Date(now + 15 * 60 * 60 * 1000).toISOString();
    const futureEnd = new Date(now + 17 * 60 * 60 * 1000).toISOString();

    const victimReservation = await parkingService.createReservation(
      {
        hubId: 'hub-2',
        slotId: 'parking-6',
        startTime: futureStart,
        endTime: futureEnd,
      },
      'user-student-fault-victim'
    );
    assert.equal(victimReservation.slotId, 'parking-6');

    // Report fault on parking-6
    const faultResolution = await parkingService.handleBayFault('parking-6', { reason: 'Sensor breakdown' }, new Date(now));
    assert.equal(faultResolution.status, 'MAINTENANCE');
    assert.equal(faultResolution.affectedReservationsCount, 1);
    assert.equal(faultResolution.resolutions[0]?.reallocated, true);
    assert.equal(faultResolution.resolutions[0]?.newSlotId, 'parking-7', 'Must be reallocated to free slot parking-7 in hub-2');

    const live = (globalThis as any).__EMH_STATE__;
    const updatedVictim = live.parkingReservations.find((r: any) => r.id === victimReservation.id);
    assert.equal(updatedVictim.parkingSpaceId, 'parking-7', 'Reservation slot must be updated in DB');
    console.log('✅ Step 20: Hardware Bay Fault successfully reallocated reservation to alternative space P-B02');
  }

  // 21. Background Worker (Recursive setTimeout + Mutex Guard) Lifecycle
  {
    parkingSweeperWorker.start(100);
    assert.equal(parkingSweeperWorker.isActive(), true, 'Worker should be active');
    parkingSweeperWorker.stop();
    assert.equal(parkingSweeperWorker.isActive(), false, 'Worker should be stopped');
    console.log('✅ Step 21: Background worker started and stopped cleanly without hanging process');
  }

  console.log('\n🎉 ALL 21 TESTS FOR MODULE 0, 1, 2 & 3 PASSED PERFECTLY!\n');
}

runParkingServiceTests().catch((err) => {
  console.error('❌ Test failed with error:', err);
  process.exit(1);
});
