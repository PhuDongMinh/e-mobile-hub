import assert from 'node:assert/strict';
import {
  ChargingPointStatus,
  ParkingReservationOrigin,
  ParkingSessionStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  Role,
} from '@e-mobile-hub/shared/domain/enum';
import {
  ChargingErrorCode,
  ParkingErrorCode,
  SystemErrorCode,
} from '@e-mobile-hub/shared/domain/error-codes';
import prisma from '../core/database/prisma.js';
import { AppError } from '../core/errors/app.error.js';
import {
  ParkingUnavailableAlternativeDto,
  PrepareChargingAvailableDto,
} from '../modules/parking/parking.dto.js';
import { chargingService, parkingService } from '../composition-root.js';

const student1 = {
  id: 'user-student-1',
  email: 'student@hcmut.edu.vn',
  role: Role.STUDENT,
  fullName: 'Student Demo',
  managedHubId: null,
};

const student2 = {
  id: 'user-student-2',
  email: 'student2@hcmut.edu.vn',
  role: Role.STUDENT,
  fullName: 'Student Demo 2',
  managedHubId: null,
};

const sysOp = {
  id: 'user-system-operator-1',
  email: 'sys@demo.com',
  role: Role.SYSTEM_OPERATOR,
  fullName: 'System Operator Demo',
  managedHubId: null,
};

async function runParkingServiceTests() {
  console.log('🚀 Running UI-08 Parking Service Tests (PostgreSQL + Use Case B Handoff + Sync)...\n');

  const createdParkingIds: string[] = [];
  const createdChargingIds: string[] = [];

  try {
    const now = Date.now();
    const startDate = new Date(now + 5 * 60 * 60 * 1000);
    const endDate = new Date(startDate.getTime() + 2 * 60 * 60 * 1000);
    const startIso = startDate.toISOString();
    const endIso = endDate.toISOString();

    // 0. listSlots excludes EV charger-mounted bays by default
    {
      const plainSlots = await parkingService.listSlots('hub-1');
      assert.equal(plainSlots.some((s) => s.id === 'parking-H01-private-002'), false);
      assert.equal(plainSlots.some((s) => s.id === 'parking-H01-private-043'), true);
      console.log('✅ Step 0: GET /parking/slots excluded charger bays from plain dropdown');
    }

    // 1. General hub availability (hub-1)
    {
      const res = await parkingService.checkAvailability({
        hubId: 'hub-1',
        startTime: startIso,
        endTime: endIso,
      });
      assert.equal(res.isAvailable, true);
      assert.ok(res.availableSpaces >= 3);
      assert.ok(Array.isArray(res.availableSlots) && res.availableSlots.length === res.availableSpaces);
      assert.equal(res.availableSlots[0]?.id, res.slot.id);
      console.log('✅ Step 1: General hub availability passed', { availableSpaces: res.availableSpaces });
    }

    // 2. Specific slot availability (parking-H01-private-043)
    {
      const res = await parkingService.checkAvailability({
        hubId: 'hub-1',
        slotId: 'parking-H01-private-043',
        startTime: startIso,
        endTime: endIso,
      });
      assert.equal(res.isAvailable, true);
      assert.equal((res as any).slot?.id, 'parking-H01-private-043');
      console.log('✅ Step 2: Specific slot availability (P-H01-043) passed');
    }

    // 3. Reject EV charging bay (chargingPoint mounted) from plain private parking
    {
      try {
        await parkingService.checkAvailability({
          hubId: 'hub-1',
          slotId: 'parking-H01-private-002',
          startTime: startIso,
          endTime: endIso,
        });
        assert.fail('Should reject EV bay parking-H01-private-002 for standard parking booking');
      } catch (err: any) {
        assert.ok(err instanceof AppError);
        assert.equal(err.errorCode, ParkingErrorCode.PARKING_SLOT_UNAVAILABLE);
        console.log('✅ Step 3: Excluded EV bay (mounted ChargingPoint) from regular parking');
      }
    }

    // 4. Validation: Duration < 30 minutes & past start time
    {
      try {
        await parkingService.checkAvailability({
          hubId: 'hub-1',
          slotId: 'parking-H01-private-043',
          startTime: startIso,
          endTime: new Date(startDate.getTime() + 15 * 60 * 1000).toISOString(),
        });
        assert.fail('Should reject duration < 30m');
      } catch (err: any) {
        assert.equal(err.errorCode, ParkingErrorCode.PARKING_WINDOW_INVALID);
      }

      try {
        await parkingService.checkAvailability({
          hubId: 'hub-1',
          slotId: 'parking-H01-private-043',
          startTime: new Date(now - 10 * 60 * 1000).toISOString(),
          endTime: endIso,
        });
        assert.fail('Should reject past start time');
      } catch (err: any) {
        assert.equal(err.errorCode, ParkingErrorCode.PARKING_WINDOW_INVALID);
      }
      console.log('✅ Step 4: Rejected invalid duration (<30m) and past startTime');
    }

    // 5. Create reservation on parking-H01-private-043
    let bookingCode1 = '';
    let reservationId1 = '';
    {
      const reservation = await parkingService.createReservation(
        { hubId: 'hub-1', slotId: 'parking-H01-private-043', startTime: startIso, endTime: endIso },
        student1.id
      );
      createdParkingIds.push(reservation.id);
      reservationId1 = reservation.id;
      bookingCode1 = reservation.bookingCode;
      assert.match(bookingCode1, /^PK-[A-Z0-9]{6}$/);
      assert.equal(reservation.status, ReservationStatus.CONFIRMED);
      assert.equal(reservation.origin, ParkingReservationOrigin.DIRECT_PARKING);
      assert.equal(reservation.chargingRequested, false);
      console.log('✅ Step 5: Created reservation on PostgreSQL:', bookingCode1);
    }

    // 6. Ownership check: Student 2 cannot view or cancel Student 1's reservation
    {
      try {
        await parkingService.getReservationDetail(bookingCode1, student2);
        assert.fail('Should reject Student 2 reading Student 1 reservation');
      } catch (err: any) {
        assert.equal(err.statusCode, 403);
        assert.equal(err.errorCode, SystemErrorCode.FORBIDDEN);
      }
      console.log('✅ Step 6: Enforced 403 FORBIDDEN ownership guard');
    }

    // 7. Conflicted slot returns isAvailable: false + alternative slot
    {
      const res = await parkingService.checkAvailability({
        hubId: 'hub-1',
        slotId: 'parking-H01-private-043',
        startTime: startIso,
        endTime: endIso,
      });
      assert.equal(res.isAvailable, false);
      const alt = res as ParkingUnavailableAlternativeDto;
      assert.equal(alt.conflictedSlot.slotNumber, 'P-H01-043');
      assert.ok(alt.alternatives.otherSlot);
      console.log('✅ Step 7: Returned alternative slot:', alt.alternatives.otherSlot?.slotNumber);
    }

    const temporarilyBlockedPlainIds: string[] = [];
    // 8. Double-booking conflict + 50% Advance Quota enforcement
    {
      try {
        await parkingService.createReservation(
          { hubId: 'hub-1', slotId: 'parking-H01-private-043', startTime: startIso, endTime: endIso },
          student2.id
        );
        assert.fail('Should throw 409 double booking');
      } catch (err: any) {
        assert.equal(err.statusCode, 409);
        assert.equal(err.errorCode, ParkingErrorCode.PARKING_SCHEDULE_CONFLICT);
      }

      // Temporarily limit plain hub-1 bays to 3 bays (P-H01-041, 043, 045) so 50% advance quota triggers cleanly at 2 bookings
      const extraPlain = await prisma.parkingSpace.findMany({
        where: {
          hubId: 'hub-1',
          status: ParkingSpaceStatus.AVAILABLE,
          allocationType: { not: 'SHARED_ONLY' },
          chargingPoint: null,
          id: { notIn: ['parking-H01-private-041', 'parking-H01-private-043', 'parking-H01-private-045'] },
        },
        select: { id: true },
      });
      temporarilyBlockedPlainIds.push(...extraPlain.map((s) => s.id));
      if (temporarilyBlockedPlainIds.length > 0) {
        await prisma.parkingSpace.updateMany({
          where: { id: { in: temporarilyBlockedPlainIds } },
          data: { status: ParkingSpaceStatus.MAINTENANCE },
        });
      }

      const second = await parkingService.createReservation(
        { hubId: 'hub-1', startTime: startIso, endTime: endIso },
        student2.id
      );
      createdParkingIds.push(second.id);
      assert.notEqual(second.slotId, 'parking-H01-private-043');

      try {
        await parkingService.createReservation(
          { hubId: 'hub-1', startTime: startIso, endTime: endIso },
          student2.id
        );
        assert.fail('Should enforce 50% advance quota');
      } catch (err: any) {
        assert.equal(err.statusCode, 409);
        assert.equal(err.errorCode, ParkingErrorCode.PARKING_ADVANCE_QUOTA_EXCEEDED);
      } finally {
        if (temporarilyBlockedPlainIds.length > 0) {
          await prisma.parkingSpace.updateMany({
            where: { id: { in: temporarilyBlockedPlainIds } },
            data: { status: ParkingSpaceStatus.AVAILABLE },
          });
        }
      }
      console.log('✅ Step 8: Enforced double-booking conflict & 50% advance quota');
    }

    // 9. Cách B: Check-in creates auxiliary ParkingSession (PARKED) & early endParking frees slot immediately
    {
      const detailBefore = await parkingService.getReservationDetail(bookingCode1, student1);
      assert.equal(detailBefore.displayStatus, 'BOOKED');
      assert.equal(detailBefore.checkInAt, null);

      const checkInTime = new Date(startDate.getTime() + 5 * 60 * 1000);
      const checkedIn = await parkingService.checkIn(bookingCode1, student1, checkInTime);
      assert.equal(checkedIn.status, ReservationStatus.CHECKED_IN);
      assert.ok(checkedIn.checkInAt);

      const dbSession = await prisma.parkingSession.findUnique({
        where: { parkingReservationId: reservationId1 },
      });
      assert.ok(dbSession, 'ParkingSession must be persisted on checkIn');
      assert.equal(dbSession.status, ParkingSessionStatus.PARKED);

      const spaceDuring = await prisma.parkingSpace.findUnique({ where: { id: 'parking-H01-private-043' } });
      assert.equal(spaceDuring?.status, ParkingSpaceStatus.OCCUPIED);

      const earlyExitTime = new Date(startDate.getTime() + 20 * 60 * 1000);
      const ended = await parkingService.endParking(bookingCode1, student1, earlyExitTime);
      assert.ok(ended.checkOutAt);

      const dbSessionAfter = await prisma.parkingSession.findUnique({
        where: { parkingReservationId: reservationId1 },
      });
      const dbResAfter = await prisma.parkingReservation.findUnique({
        where: { id: reservationId1 },
      });
      const spaceAfter = await prisma.parkingSpace.findUnique({ where: { id: 'parking-H01-private-043' } });

      assert.equal(dbSessionAfter?.status, ParkingSessionStatus.COMPLETED);
      assert.equal(dbResAfter?.status, ReservationStatus.COMPLETED);
      assert.equal(spaceAfter?.status, ParkingSpaceStatus.AVAILABLE);

      const recheck = await parkingService.checkAvailability({
        hubId: 'hub-1',
        slotId: 'parking-H01-private-043',
        startTime: startIso,
        endTime: endIso,
      });
      assert.equal(recheck.isAvailable, true);
      console.log('✅ Step 9: Cách B checkIn -> ParkingSession(PARKED) & early endParking -> COMPLETED verified');
    }

    // 10. Use Case B Handoff + Strict No-Charger Rejection + Hướng (b) Smart Cleanup + OCCUPIED rule
    {
      const slot3Start = new Date(now + 9 * 60 * 60 * 1000);
      const slot3End = new Date(now + 11 * 60 * 60 * 1000);

      // 10a. Reject charging attached to a plain parking reservation without a charger!
      const plainPark = await parkingService.createReservation(
        {
          hubId: 'hub-2',
          slotId: 'parking-H02-private-043',
          startTime: slot3Start.toISOString(),
          endTime: slot3End.toISOString(),
        },
        student1.id
      );
      createdParkingIds.push(plainPark.id);

      try {
        await chargingService.createChargingRequest(
          {
            hubId: 'hub-2',
            bookingCode: plainPark.bookingCode,
            startTime: slot3Start.toISOString(),
            endTime: slot3End.toISOString(),
          },
          student1.id
        );
        assert.fail('Must reject attaching charging onto a non-charger parking reservation');
      } catch (err: any) {
        assert.equal(err.statusCode, 400);
        assert.equal(err.errorCode, ChargingErrorCode.PARKING_SPACE_HAS_NO_CHARGER);
      }

      // 10b. prepareCharging auto-reassigns P-H02-043 -> nearest free charger bay
      const prep = await parkingService.prepareChargingBooking(
        {
          hubId: 'hub-2',
          slotId: 'parking-H02-private-043',
          startTime: slot3Start.toISOString(),
          endTime: slot3End.toISOString(),
        },
        new Date(now)
      );
      assert.equal(prep.isAvailable, true);
      const prepOk = prep as PrepareChargingAvailableDto;
      assert.equal(prepOk.slotReassigned, true);
      assert.ok(prepOk.resolvedSlot.id.startsWith('parking-H02-private-'));
      assert.ok(prepOk.resolvedCharger.id.startsWith('charging-H02-'));
      assert.ok(Array.isArray(prepOk.availableCandidates) && prepOk.availableCandidates.length >= 1);
      assert.equal(prepOk.availableCandidates[0]?.slot.id, prepOk.resolvedSlot.id);
      assert.equal(prepOk.availableCandidates[0]?.charger.id, prepOk.resolvedCharger.id);

      // 10c. Submit Use Case B -> CheckIn sets BOTH space & charger OCCUPIED -> plugIn -> endParking blocked -> stop keeps OCCUPIED -> endParking frees BOTH
      const chgReq = await chargingService.createChargingRequest(
        {
          hubId: 'hub-2',
          fromParkingFlow: true,
          slotId: prepOk.resolvedSlot.id,
          chargerId: prepOk.resolvedCharger.id,
          startTime: slot3Start.toISOString(),
          endTime: slot3End.toISOString(),
        },
        student1.id,
        new Date(now)
      );
      createdChargingIds.push(chgReq.reservationId);
      createdParkingIds.push(chgReq.parkingReservationId);

      assert.equal(chgReq.origin, ParkingReservationOrigin.DIRECT_PARKING);

      // Check-in parking bay first -> BOTH ParkingSpace and ChargingPoint become OCCUPIED!
      await parkingService.checkIn(
        chgReq.parkingBookingCode,
        student1,
        new Date(slot3Start.getTime() + 1 * 60 * 1000)
      );
      const spaceCheckIn = await prisma.parkingSpace.findUnique({ where: { id: prepOk.resolvedSlot.id } });
      const chargerCheckIn = await prisma.chargingPoint.findUnique({ where: { id: prepOk.resolvedCharger.id } });
      assert.equal(spaceCheckIn?.status, ParkingSpaceStatus.OCCUPIED);
      assert.equal(chargerCheckIn?.status, ChargingPointStatus.OCCUPIED);

      // Plug-in -> charger becomes CHARGING; endParking MUST be blocked 409
      await chargingService.plugInSession(
        chgReq.sessionId,
        student1,
        new Date(slot3Start.getTime() + 2 * 60 * 1000)
      );
      try {
        await parkingService.endParking(chgReq.parkingBookingCode, student1);
        assert.fail('Should block endParking while charging session is actively CHARGING');
      } catch (err: any) {
        assert.equal(err.statusCode, 409);
        assert.equal(err.errorCode, ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS);
      }

      // Stop charging -> Use Case B keeps vehicle PARKED -> charger returns to OCCUPIED (not AVAILABLE!)
      await chargingService.stopCharging(
        chgReq.sessionId,
        student1,
        new Date(slot3Start.getTime() + 45 * 60 * 1000)
      );
      const chargerAfterStop = await prisma.chargingPoint.findUnique({ where: { id: prepOk.resolvedCharger.id } });
      assert.equal(chargerAfterStop?.status, ChargingPointStatus.OCCUPIED);

      // Now exit parking -> frees BOTH space and charger back to AVAILABLE!
      await parkingService.endParking(
        chgReq.parkingBookingCode,
        student1,
        new Date(slot3Start.getTime() + 50 * 60 * 1000)
      );
      const spaceAfterEnd = await prisma.parkingSpace.findUnique({ where: { id: prepOk.resolvedSlot.id } });
      const chargerAfterEnd = await prisma.chargingPoint.findUnique({ where: { id: prepOk.resolvedCharger.id } });
      assert.equal(spaceAfterEnd?.status, ParkingSpaceStatus.AVAILABLE);
      assert.equal(chargerAfterEnd?.status, ChargingPointStatus.AVAILABLE);

      // 10d. Cancel parking while linked Use Case B charging is only CONFIRMED -> auto-cancels charging & frees charger!
      const holdStart = new Date(now + 12 * 60 * 60 * 1000);
      const holdEnd = new Date(now + 14 * 60 * 60 * 1000);
      const chgHold = await chargingService.createChargingRequest(
        {
          hubId: 'hub-2',
          fromParkingFlow: true,
          slotId: prepOk.resolvedSlot.id,
          chargerId: prepOk.resolvedCharger.id,
          startTime: holdStart.toISOString(),
          endTime: holdEnd.toISOString(),
        },
        student1.id,
        new Date(now)
      );
      createdChargingIds.push(chgHold.reservationId);
      createdParkingIds.push(chgHold.parkingReservationId);

      await parkingService.cancelReservation(chgHold.parkingBookingCode, student1);

      const dbChgHold = await prisma.chargingReservation.findUnique({
        where: { id: chgHold.reservationId },
      });
      const dbParkHold = await prisma.parkingReservation.findUnique({
        where: { id: chgHold.parkingReservationId },
      });
      const dbCharger = await prisma.chargingPoint.findUnique({
        where: { id: chgHold.chargerId },
      });
      assert.equal(dbChgHold?.status, ReservationStatus.CANCELLED);
      assert.equal(dbParkHold?.chargingRequested, false);
      assert.equal(dbCharger?.status, ChargingPointStatus.AVAILABLE);
      console.log('✅ Step 10: Use Case B handoff, hardware sync (RESERVED->OCCUPIED->CHARGING->OCCUPIED->AVAILABLE), & Smart Cleanup verified');
    }

    // 11. Bay fault reallocation
    {
      const faultStart = new Date(now + 16 * 60 * 60 * 1000);
      const faultEnd = new Date(now + 18 * 60 * 60 * 1000);
      const faultRes = await parkingService.createReservation(
        {
          hubId: 'hub-3',
          slotId: 'parking-H03-private-043',
          startTime: faultStart.toISOString(),
          endTime: faultEnd.toISOString(),
        },
        student1.id
      );
      createdParkingIds.push(faultRes.id);

      const resolution = await parkingService.handleBayFault('parking-H03-private-043', {
        reason: 'Sensor failure',
      });
      assert.equal(resolution.status, ParkingSpaceStatus.MAINTENANCE);
      assert.equal(resolution.affectedReservationsCount, 1);
      assert.equal(resolution.resolutions[0]?.reallocated, true);
      assert.ok(
        resolution.resolutions[0]?.newSlotId &&
          resolution.resolutions[0].newSlotId !== 'parking-H03-private-043'
      );

      await prisma.parkingSpace.update({
        where: { id: 'parking-H03-private-043' },
        data: { status: ParkingSpaceStatus.AVAILABLE },
      });
      console.log('✅ Step 11: Bay fault reallocation verified on PostgreSQL');
    }

    // 12. 1.A.1 Guard CHARGING_BUNDLE on Parking API + 1.A.3 4h Cap + Required Charging Reconfirm + Whole-hub Change-Time
    {
      const baseMs = now + 20 * 60 * 60 * 1000;
      const bStart = new Date(baseMs);
      const bEnd = new Date(baseMs + 2 * 60 * 60 * 1000);
      const bundle = await chargingService.createChargingRequest(
        {
          hubId: 'hub-1',
          startTime: bStart.toISOString(),
          endTime: bEnd.toISOString(),
          chargerId: 'charging-H01-002',
        },
        student2.id,
        new Date(now)
      );
      createdChargingIds.push(bundle.reservationId);
      createdParkingIds.push(bundle.parkingReservationId);

      // Blocked for both STUDENT and OPERATOR on Parking endpoints (400 PARKING_MANAGED_BY_CHARGING_BUNDLE)
      for (const actor of [student2, sysOp]) {
        await assert.rejects(
          () => parkingService.getReservationDetail(bundle.parkingBookingCode, actor),
          (err: any) => err.errorCode === ParkingErrorCode.PARKING_MANAGED_BY_CHARGING_BUNDLE
        );
        await assert.rejects(
          () => parkingService.cancelReservation(bundle.parkingBookingCode, actor),
          (err: any) => err.errorCode === ParkingErrorCode.PARKING_MANAGED_BY_CHARGING_BUNDLE
        );
      }
      await chargingService.cancelSession(bundle.sessionId, student2, new Date(now));

      // Use Case B DIRECT_PARKING on charging-H01-016, 3.5h duration -> extend +1h (>4h cap) rejected!
      const pStart = new Date(baseMs + 4 * 60 * 60 * 1000);
      const pEnd = new Date(baseMs + 7.5 * 60 * 60 * 1000);
      const cStart = new Date(baseMs + 4.5 * 60 * 60 * 1000);
      const cEnd = new Date(baseMs + 6 * 60 * 60 * 1000);
      const directB = await chargingService.createChargingRequest(
        {
          hubId: 'hub-1',
          fromParkingFlow: true,
          parkingStartTime: pStart.toISOString(),
          parkingEndTime: pEnd.toISOString(),
          startTime: cStart.toISOString(),
          endTime: cEnd.toISOString(),
          chargerId: 'charging-H01-016',
        },
        student1.id,
        new Date(now)
      );
      createdChargingIds.push(directB.reservationId);
      createdParkingIds.push(directB.parkingReservationId);

      await assert.rejects(
        () =>
          parkingService.extendReservation(
            directB.parkingBookingCode,
            { extensionMinutes: 60 },
            student1,
            new Date(now)
          ),
        (err: any) => err.errorCode === ParkingErrorCode.PARKING_CANNOT_EXTEND
      );

      // 1.A.3: changeReservationTime WITHOUT chargingStartTime/EndTime must throw CHARGING_SCHEDULE_RECONFIRM_REQUIRED
      const movedStart = new Date(baseMs + 8 * 60 * 60 * 1000);
      const movedEnd = new Date(baseMs + 11 * 60 * 60 * 1000);
      await assert.rejects(
        () =>
          parkingService.changeReservationTime(
            directB.parkingBookingCode,
            { startTime: movedStart.toISOString(), endTime: movedEnd.toISOString() },
            student1,
            new Date(now)
          ),
        (err: any) => err.errorCode === ChargingErrorCode.CHARGING_SCHEDULE_RECONFIRM_REQUIRED
      );

      // Occupy charging-H01-016 in moved window so whole-hub change-time switches paired slot/charger
      const blocker2 = await chargingService.createChargingRequest(
        {
          hubId: 'hub-1',
          startTime: movedStart.toISOString(),
          endTime: movedEnd.toISOString(),
          chargerId: 'charging-H01-016',
        },
        student2.id,
        new Date(now)
      );
      createdChargingIds.push(blocker2.reservationId);
      createdParkingIds.push(blocker2.parkingReservationId);

      const newChStart = new Date(movedStart.getTime() + 30 * 60_000);
      const newChEnd = new Date(movedEnd.getTime() - 30 * 60_000);
      const changed = await parkingService.changeReservationTime(
        directB.parkingBookingCode,
        {
          startTime: movedStart.toISOString(),
          endTime: movedEnd.toISOString(),
          chargingStartTime: newChStart.toISOString(),
          chargingEndTime: newChEnd.toISOString(),
        },
        student1,
        new Date(now)
      );
      assert.notEqual(changed.slotId, 'parking-H01-private-016');
      const movedChg = await prisma.chargingReservation.findUniqueOrThrow({
        where: { id: directB.reservationId },
      });
      assert.notEqual(movedChg.chargingPointId, 'charging-H01-016');

      // 1.A.5: Temporarily mark other AVAILABLE hub-1 chargers MAINTENANCE to test fallback to plain bay
      const otherAvailChargers = await prisma.chargingPoint.findMany({
        where: {
          hubId: 'hub-1',
          status: ChargingPointStatus.AVAILABLE,
          id: { not: movedChg.chargingPointId },
        },
        select: { id: true },
      });
      const otherAvailIds = otherAvailChargers.map((c) => c.id);
      if (otherAvailIds.length > 0) {
        await prisma.chargingPoint.updateMany({
          where: { id: { in: otherAvailIds } },
          data: { status: ChargingPointStatus.MAINTENANCE },
        });
      }

      const faultResDirect = await parkingService.handleBayFault(
        changed.slotId,
        { reason: 'Charger bay fault fallback test' },
        new Date(now)
      );
      if (otherAvailIds.length > 0) {
        await prisma.chargingPoint.updateMany({
          where: { id: { in: otherAvailIds } },
          data: { status: ChargingPointStatus.AVAILABLE },
        });
      }
      assert.ok(faultResDirect.resolutions.length >= 1);
      const directResolution = faultResDirect.resolutions.find(
        (r) => r.bookingCode === directB.parkingBookingCode
      );
      assert.ok(directResolution, 'Expected bay fault resolution for directB');
      assert.equal(directResolution.reallocated, true);
      assert.equal(directResolution.chargingCancelledFallback, true);
      assert.ok(directResolution.newSlotId !== changed.slotId);

      const dbChgCancelled = await prisma.chargingReservation.findUniqueOrThrow({
        where: { id: directB.reservationId },
      });
      const dbCharger1Fault = await prisma.chargingPoint.findUniqueOrThrow({
        where: { id: movedChg.chargingPointId },
      });
      assert.equal(dbChgCancelled.status, ReservationStatus.CANCELLED);
      assert.equal(dbCharger1Fault.status, ChargingPointStatus.MAINTENANCE);

      await prisma.parkingSpace.update({
        where: { id: changed.slotId },
        data: { status: ParkingSpaceStatus.AVAILABLE },
      });
      await prisma.chargingPoint.update({
        where: { id: movedChg.chargingPointId },
        data: { status: ChargingPointStatus.AVAILABLE },
      });
      await chargingService.cancelSession(blocker2.sessionId, student2, new Date(now));

      console.log('✅ Step 12: 1.A.1 bundle guard, 1.A.3 4h cap/reconfirm/whole-hub reschedule & 1.A.5 fault fallback passed');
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
    await prisma.parkingSpace.updateMany({
      where: {
        id: {
          in: [
            'parking-H01-private-002',
            'parking-H01-private-016',
            'parking-H01-private-043',
            'parking-H02-private-016',
            'parking-H02-private-043',
            'parking-H03-private-043',
          ],
        },
      },
      data: { status: ParkingSpaceStatus.AVAILABLE },
    });
    await prisma.chargingPoint.updateMany({
      where: { id: { in: ['charging-H01-002', 'charging-H01-016', 'charging-H02-016'] } },
      data: { status: ChargingPointStatus.AVAILABLE },
    });
    await prisma.$disconnect();
  }

  console.log('\n🎉 All UI-08 Parking Service Tests on PostgreSQL passed!');
}

runParkingServiceTests().catch((err) => {
  console.error('❌ UI-08 Parking Service Tests failed:', err);
  process.exit(1);
});
