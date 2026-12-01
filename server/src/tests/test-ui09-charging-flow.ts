import assert from 'node:assert/strict';
import {
  ChargingPointStatus,
  ChargingSessionStatus,
  ParkingReservationOrigin,
  ParkingSessionStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  Role,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import {
  ChargingErrorCode,
  HubErrorCode,
  ParkingErrorCode,
  SystemErrorCode,
} from '@e-mobile-hub/shared/domain/error-codes';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import prisma from '../core/database/prisma.js';
import {
  ChargingAvailableSuccessDto,
} from '../modules/charging/charging.dto.js';
import {
  chargingPolicyService,
  chargingService,
  parkingService,
} from '../composition-root.js';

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

const hubOp1 = {
  id: 'user-hub-operator-1',
  email: 'hub@demo.com',
  role: Role.HUB_OPERATOR,
  fullName: 'Hub Operator Demo',
  managedHubId: 'hub-1',
};

const sysOp = {
  id: 'user-system-operator-1',
  email: 'sys@demo.com',
  role: Role.SYSTEM_OPERATOR,
  fullName: 'System Operator Demo',
  managedHubId: null,
};

async function runChargingTests() {
  console.log('⚡ Running UI-09 (MY_EV Bundled Design) & UI-14 Tests (PostgreSQL)...\n');

  const createdChargingIds: string[] = [];
  const createdParkingIds: string[] = [];
  const createdPolicyIds: string[] = [];
  const pausedPendingQueueIds: string[] = [];
  const blockedFlexChargerIds: string[] = [];
  let savedVehicleStates: Array<{ id: string; status: any; currentBatterySoc: number; currentParkingSpaceId: string | null }> = [];

  try {
    // Ensure demo students & fleet test vehicles are clean before running
    await prisma.user.updateMany({
      where: { id: { in: ['user-student-1', 'user-student-2'] } },
      data: { blockedUntil: null },
    });
    savedVehicleStates = await prisma.vehicle.findMany({
      where: { id: { in: ['vehicle-H01-013', 'vehicle-H01-016', 'vehicle-H01-019'] } },
      select: { id: true, status: true, currentBatterySoc: true, currentParkingSpaceId: true },
    });

    // Offset simulated clock (+72h) so automated tests do not collide with ad-hoc manual Swagger bookings today
    const baseNow = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const start1 = new Date(baseNow.getTime() + 10 * 60 * 1000);
    const end1 = new Date(baseNow.getTime() + 2 * 60 * 60 * 1000);

    // ================= 1. AVAILABILITY CHECKS & VALIDATION RULES =================
    {
      const avail = await chargingService.checkAvailability(
        {
          hubId: 'hub-1',
          startTime: start1.toISOString(),
          endTime: end1.toISOString(),
        },
        student1,
        baseNow
      );
      assert.equal(avail.isAvailable, true);
      const ok = avail as ChargingAvailableSuccessDto;
      assert.ok(ok.availablePorts >= 2);
      assert.ok(ok.charger.code.startsWith('CP-H01-'));
      assert.ok(ok.charger.slotNumber.startsWith('P-H01-'));
      assert.ok(Array.isArray(ok.availableChargers) && ok.availableChargers.length === ok.availablePorts);
      assert.equal(ok.availableChargers[0]?.id, ok.charger.id);

      // Preferred charger
      const preferred = await chargingService.checkAvailability(
        {
          hubId: 'hub-1',
          startTime: start1.toISOString(),
          endTime: end1.toISOString(),
          chargerId: 'charging-H01-016',
        },
        student1,
        baseNow
      );
      assert.equal(preferred.isAvailable, true);
      assert.equal((preferred as ChargingAvailableSuccessDto).charger.id, 'charging-H01-016');

      // Duration < 30m rejected
      try {
        await chargingService.checkAvailability(
          {
            hubId: 'hub-1',
            startTime: start1.toISOString(),
            endTime: new Date(start1.getTime() + 20 * 60 * 1000).toISOString(),
          },
          student1,
          baseNow
        );
        assert.fail('Should reject duration < 30m');
      } catch (err: any) {
        assert.equal(err.errorCode, ChargingErrorCode.CHARGING_DURATION_TOO_SHORT);
      }

      // Non-existent bookingCode -> 404 (not silent fallback!)
      try {
        await chargingService.createChargingRequest(
          {
            hubId: 'hub-1',
            bookingCode: 'PK-DOES-NOT-EXIST',
            startTime: start1.toISOString(),
            endTime: end1.toISOString(),
          },
          student1.id,
          baseNow
        );
        assert.fail('Must return 404 when an explicit non-existent bookingCode is passed');
      } catch (err: any) {
        assert.equal(err.statusCode, 404);
        assert.equal(err.errorCode, ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND);
      }

      // Plain parking booking without a mounted charger -> 400 PARKING_SPACE_HAS_NO_CHARGER
      // (Avoid relying on stale seeded PK-SEED01 which a background ParkingSweeperWorker marks EXPIRED.)
      const plainPark = await parkingService.createReservation(
        {
          hubId: 'hub-1',
          slotId: 'parking-H01-private-043',
          startTime: new Date(baseNow.getTime() + 45 * 60 * 1000).toISOString(),
          endTime: new Date(baseNow.getTime() + 90 * 60 * 1000).toISOString(),
        },
        student1.id
      );
      createdParkingIds.push(plainPark.id);

      try {
        await chargingService.createChargingRequest(
          {
            hubId: 'hub-1',
            bookingCode: plainPark.bookingCode,
            startTime: new Date(baseNow.getTime() + 45 * 60 * 1000).toISOString(),
            endTime: new Date(baseNow.getTime() + 90 * 60 * 1000).toISOString(),
          },
          student1.id,
          baseNow
        );
        assert.fail('Must block charging overlay onto a non-charger parking booking');
      } catch (err: any) {
        assert.equal(err.statusCode, 400);
        assert.equal(err.errorCode, ChargingErrorCode.PARKING_SPACE_HAS_NO_CHARGER);
      } finally {
        await parkingService.cancelReservation(plainPark.bookingCode, student1, baseNow);
      }

      // Missing hub -> 404
      try {
        await chargingService.checkAvailability(
          { hubId: 'hub-999', startTime: start1.toISOString(), endTime: end1.toISOString() },
          student1,
          baseNow
        );
        assert.fail('Should reject missing hub');
      } catch (err: any) {
        assert.equal(err.errorCode, HubErrorCode.HUB_NOT_FOUND);
      }

      console.log('✅ Part 1: Charging availability, 404 typo guard, <30m rule & no-charger guard passed');
    }

    // ================= 2. USE CASE A: CHARGING_BUNDLE (Direct Charging -> Hidden Parking) =================
    {
      const immediateStart = new Date(baseNow.getTime());
      const immediateEnd = new Date(baseNow.getTime() + 90 * 60 * 1000);

      const req = await chargingService.createChargingRequest(
        {
          hubId: 'hub-1',
          startTime: immediateStart.toISOString(),
          endTime: immediateEnd.toISOString(),
          chargerId: 'charging-H01-002',
        },
        student1.id,
        baseNow
      );
      createdChargingIds.push(req.reservationId);
      createdParkingIds.push(req.parkingReservationId);

      assert.equal(req.origin, ParkingReservationOrigin.CHARGING_BUNDLE);
      assert.match(req.sessionId, /^CHG-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
      assert.match(req.parkingBookingCode, /^PK-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);

      // Hardware status immediately in HELD window -> BOTH RESERVED!
      const spaceHeld = await prisma.parkingSpace.findUnique({ where: { id: 'parking-H01-private-002' } });
      const chargerHeld = await prisma.chargingPoint.findUnique({ where: { id: 'charging-H01-002' } });
      assert.equal(spaceHeld?.status, ParkingSpaceStatus.RESERVED);
      assert.equal(chargerHeld?.status, ChargingPointStatus.RESERVED);

      // Hidden from Student's plain Parking reservation list!
      const parkingList = await parkingService.listReservations(student1);
      assert.equal(parkingList.some((p) => p.id === req.parkingReservationId), false);

      // Concurrent conflicting booking on charging-H01-002 rejected
      try {
        await chargingService.createChargingRequest(
          {
            hubId: 'hub-1',
            startTime: immediateStart.toISOString(),
            endTime: immediateEnd.toISOString(),
            chargerId: 'charging-H01-002',
          },
          student2.id,
          baseNow
        );
        assert.fail('Should reject overlapping time window on same charger/space');
      } catch (err: any) {
        assert.equal(err.statusCode, 409);
        assert.equal(err.errorCode, ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT);
      }

      // Ownership check -> 403
      try {
        await chargingService.getSessionDetail(req.sessionId, student2, baseNow);
        assert.fail('Should enforce 403 ownership check');
      } catch (err: any) {
        assert.equal(err.statusCode, 403);
        assert.equal(err.errorCode, SystemErrorCode.FORBIDDEN);
      }

      // plugIn auto-checks-in companion ParkingSession (PARKED) + ChargingSession (CHARGING)
      const plugInTime = new Date(baseNow.getTime() + 2 * 60 * 1000);
      const plugged = await chargingService.plugInSession(req.sessionId, student1, plugInTime);
      assert.equal(plugged.status, ChargingSessionStatus.CHARGING);
      assert.equal(plugged.battery, null);

      const dbParkSess = await prisma.parkingSession.findUnique({
        where: { parkingReservationId: req.parkingReservationId },
      });
      const dbChargerPlug = await prisma.chargingPoint.findUnique({ where: { id: 'charging-H01-002' } });
      const dbSpacePlug = await prisma.parkingSpace.findUnique({ where: { id: 'parking-H01-private-002' } });
      assert.equal(dbParkSess?.status, ParkingSessionStatus.PARKED);
      assert.equal(dbSpacePlug?.status, ParkingSpaceStatus.OCCUPIED);
      assert.equal(dbChargerPlug?.status, ChargingPointStatus.CHARGING);

      // stopCharging on CHARGING_BUNDLE closes BOTH & frees BOTH hardware entities immediately!
      const stopTime = new Date(plugInTime.getTime() + 30 * 60 * 1000);
      const stopped = await chargingService.stopCharging(req.sessionId, student1, stopTime);
      assert.equal(stopped.status, 'COMPLETED');
      assert.equal(stopped.parkingReleased, true);
      assert.ok(stopped.totalEnergyKwh > 0);

      const dbParkAfter = await prisma.parkingReservation.findUnique({
        where: { id: req.parkingReservationId },
      });
      const dbChargerAfter = await prisma.chargingPoint.findUnique({ where: { id: 'charging-H01-002' } });
      const dbSpaceAfter = await prisma.parkingSpace.findUnique({ where: { id: 'parking-H01-private-002' } });
      assert.equal(dbParkAfter?.status, ReservationStatus.COMPLETED);
      assert.equal(dbParkAfter?.chargingRequested, false);
      assert.equal(dbChargerAfter?.status, ChargingPointStatus.AVAILABLE);
      assert.equal(dbSpaceAfter?.status, ParkingSpaceStatus.AVAILABLE);

      // cancelSession on a CHARGING_BUNDLE cancels BOTH
      const cancelBundle = await chargingService.createChargingRequest(
        {
          hubId: 'hub-1',
          startTime: immediateStart.toISOString(),
          endTime: immediateEnd.toISOString(),
          chargerId: 'charging-H01-002',
        },
        student2.id,
        baseNow
      );
      createdChargingIds.push(cancelBundle.reservationId);
      createdParkingIds.push(cancelBundle.parkingReservationId);

      const cancelled = await chargingService.cancelSession(cancelBundle.sessionId, student2, baseNow);
      assert.equal(cancelled.parkingCancelled, true);
      const dbCancelPark = await prisma.parkingReservation.findUnique({
        where: { id: cancelBundle.parkingReservationId },
      });
      assert.equal(dbCancelPark?.status, ReservationStatus.CANCELLED);

      console.log('✅ Part 2: Use Case A (CHARGING_BUNDLE: hidden parking, dual plug-in, dual stop & dual cancel) passed');
    }

    // ================= 3. USE CASE B: DIRECT_PARKING SUBSET WINDOW, NO-SHOW BY chargingStart & RE-BOOK =================
    {
      const pStart = new Date(baseNow.getTime());
      const pEnd = new Date(baseNow.getTime() + 4 * 60 * 60 * 1000);
      const cStart = new Date(baseNow.getTime() + 60 * 60 * 1000); // +1h inside +4h parking window
      const cEnd = new Date(baseNow.getTime() + 3 * 60 * 60 * 1000); // +3h inside +4h parking window

      // Subset outside parking boundary -> rejected 400
      try {
        await chargingService.createChargingRequest(
          {
            hubId: 'hub-1',
            fromParkingFlow: true,
            parkingStartTime: pStart.toISOString(),
            parkingEndTime: pEnd.toISOString(),
            startTime: cStart.toISOString(),
            endTime: new Date(pEnd.getTime() + 30 * 60 * 1000).toISOString(),
            chargerId: 'charging-H01-016',
          },
          student1.id,
          baseNow
        );
        assert.fail('Must reject charging sub-window extending outside parking window');
      } catch (err: any) {
        assert.equal(err.errorCode, ChargingErrorCode.CHARGING_WINDOW_OUTSIDE_PARKING);
      }

      // Valid Use Case B subset window
      const reqB = await chargingService.createChargingRequest(
        {
          hubId: 'hub-1',
          fromParkingFlow: true,
          parkingStartTime: pStart.toISOString(),
          parkingEndTime: pEnd.toISOString(),
          startTime: cStart.toISOString(),
          endTime: cEnd.toISOString(),
          slotId: 'parking-H01-private-016',
          chargerId: 'charging-H01-016',
        },
        student1.id,
        baseNow
      );
      createdChargingIds.push(reqB.reservationId);
      createdParkingIds.push(reqB.parkingReservationId);

      assert.equal(reqB.origin, ParkingReservationOrigin.DIRECT_PARKING);

      // Visible in student Parking list!
      const parkingList = await parkingService.listReservations(student1);
      const foundPark = parkingList.find((p) => p.id === reqB.parkingReservationId);
      assert.ok(foundPark);
      assert.equal(foundPark?.chargingRequested, true);

      // Student checks in Parking at pStart + 5m -> BOTH parking-H01-private-016 and charging-H01-016 become OCCUPIED
      await parkingService.checkIn(reqB.parkingBookingCode, student1, new Date(pStart.getTime() + 5 * 60 * 1000));

      // Cancel CHG-1 -> keeps PK-1 intact (chargingRequested=false) AND hardware stays OCCUPIED because car is PARKED
      const cancelB = await chargingService.cancelSession(
        reqB.sessionId,
        student1,
        new Date(pStart.getTime() + 10 * 60 * 1000)
      );
      assert.equal(cancelB.parkingCancelled, false);

      const parkAfterCancel = await prisma.parkingReservation.findUnique({
        where: { id: reqB.parkingReservationId },
      });
      const chargerAfterCancel = await prisma.chargingPoint.findUnique({ where: { id: 'charging-H01-016' } });
      assert.equal(parkAfterCancel?.status, ReservationStatus.CHECKED_IN);
      assert.equal(parkAfterCancel?.chargingRequested, false);
      assert.equal(chargerAfterCancel?.status, ChargingPointStatus.OCCUPIED);

      // Re-book charging CHG-2 onto the SAME existing PK reservation on charger bay! (Partial Unique Index allows it!)
      const rebookStart = new Date(baseNow.getTime() + 70 * 60 * 1000);
      const rebookEnd = new Date(baseNow.getTime() + 150 * 60 * 1000);
      const chg2 = await chargingService.createChargingRequest(
        {
          hubId: 'hub-1',
          bookingCode: reqB.parkingBookingCode,
          startTime: rebookStart.toISOString(),
          endTime: rebookEnd.toISOString(),
        },
        student1.id,
        new Date(pStart.getTime() + 12 * 60 * 1000)
      );
      createdChargingIds.push(chg2.reservationId);

      // At rebookStart - 40m (already parked): NOT expired as charging no-show yet!
      const notExpiredDetail = await chargingService.getSessionDetail(
        chg2.sessionId,
        student1,
        new Date(rebookStart.getTime() - 40 * 60 * 1000)
      );
      assert.equal(notExpiredDetail.status, 'CONFIRMED');

      // At rebookStart + 20m (> 15m hold after chargingStart): charging expires, Parking stays PARKED!
      const expiredSweep = await chargingService.sweepChargingSessions(
        new Date(rebookStart.getTime() + 20 * 60 * 1000)
      );
      assert.ok(expiredSweep.expiredHoldCount >= 1);

      const chg2AfterSweep = await prisma.chargingReservation.findUnique({
        where: { id: chg2.reservationId },
      });
      const parkAfterChgExp = await prisma.parkingReservation.findUnique({
        where: { id: reqB.parkingReservationId },
      });
      const chargerAfterChgExp = await prisma.chargingPoint.findUnique({ where: { id: 'charging-H01-016' } });
      assert.equal(chg2AfterSweep?.status, ReservationStatus.EXPIRED);
      assert.equal(parkAfterChgExp?.status, ReservationStatus.CHECKED_IN);
      assert.equal(parkAfterChgExp?.chargingRequested, false);
      assert.equal(chargerAfterChgExp?.status, ChargingPointStatus.OCCUPIED);

      // Clean exit parking -> releases BOTH parking-H01-private-016 and charging-H01-016 to AVAILABLE
      await parkingService.endParking(
        reqB.parkingBookingCode,
        student1,
        new Date(rebookStart.getTime() + 25 * 60 * 1000)
      );
      const chargerFinal = await prisma.chargingPoint.findUnique({ where: { id: 'charging-H01-016' } });
      assert.equal(chargerFinal?.status, ChargingPointStatus.AVAILABLE);

      // Clear any synthetic no-show penalty triggered by the Part 3 sweep test before running Part 6
      await prisma.user.updateMany({
        where: { id: { in: ['user-student-1', 'user-student-2'] } },
        data: { blockedUntil: null },
      });

      console.log('✅ Part 3: Use Case B subset window, cancel->keep parking, re-book CHG-2 (Partial Unique Index), & chargingStart no-show passed');
    }

    // ================= 4. UI-15 INDEPENDENT SMART CHARGING POLICIES & IMMUTABLE POL-001 =================
    {
      const listBefore = await chargingPolicyService.listPolicies();
      const pol1 = listBefore.find((p) => p.id === 'POL-001');
      assert.ok(pol1);
      assert.equal(pol1.isDefault, true);
      assert.equal(pol1.priority, 'fifo');
      assert.equal(pol1.minimumVehicleBatteryPercent, 30);

      // POL-001 is immutable
      await assert.rejects(
        () => chargingPolicyService.updatePolicy('POL-001', { minimumVehicleBatteryPercent: 15 }),
        (err: any) => err.errorCode === ChargingErrorCode.DEFAULT_POLICY_IMMUTABLE
      );
      await assert.rejects(
        () => chargingPolicyService.deactivatePolicy('POL-001'),
        (err: any) => err.errorCode === ChargingErrorCode.DEFAULT_POLICY_IMMUTABLE
      );
      await assert.rejects(
        () => chargingPolicyService.deletePolicy('POL-001'),
        (err: any) => err.errorCode === ChargingErrorCode.DEFAULT_POLICY_IMMUTABLE
      );

      const created = await chargingPolicyService.createPolicy({
        name: 'Test Night Policy',
        startTime: '22:15',
        endTime: '05:45',
        days: ['Mon', 'Wed', 'Fri'],
        priority: 'departure_first',
        minimumVehicleBatteryPercent: 25,
      });
      createdPolicyIds.push(created.id);
      assert.equal(created.isActive, false);

      const updated = await chargingPolicyService.updatePolicy(created.id, {
        minimumVehicleBatteryPercent: 22,
      });
      assert.equal(updated.minimumVehicleBatteryPercent, 22);

      // Independent activation keeps POL-001 active
      const act = await chargingPolicyService.activatePolicy(created.id);
      assert.equal(act.isActive, true);
      const pol1While = await chargingPolicyService.getPolicy('POL-001');
      assert.equal(pol1While.isActive, true);

      const deact = await chargingPolicyService.deactivatePolicy(created.id);
      assert.equal(deact.isActive, false);

      // Hard delete removes the policy completely
      const del = await chargingPolicyService.deletePolicy(created.id);
      assert.equal(del.deleted, true);
      await assert.rejects(
        () => chargingPolicyService.getPolicy(created.id),
        (err: any) => err.errorCode === ChargingErrorCode.POLICY_NOT_FOUND
      );

      console.log('✅ Part 4: UI-15 Independent SmartChargingPolicy CRUD, Hard Delete & Immutable POL-001 passed');
    }

    // ================= 5. HUB_VEHICLE FLEET QUEUE + 50/40/8/2 SCORING & SWAP =================
    {
      // Pause pre-seeded PENDING queue items on hub-1 & restrict to 1 free FLEXIBLE E_BIKE charger (charging-H01-016)
      const preExistingPending = await prisma.chargingReservation.findMany({
        where: { hubId: 'hub-1', source: 'HUB_VEHICLE', status: ReservationStatus.PENDING },
        select: { id: true },
      });
      pausedPendingQueueIds.push(...preExistingPending.map((r) => r.id));
      if (pausedPendingQueueIds.length > 0) {
        await prisma.chargingReservation.updateMany({
          where: { id: { in: pausedPendingQueueIds } },
          data: { status: ReservationStatus.CANCELLED },
        });
      }

      const otherFlexEBikeChargers = await prisma.chargingPoint.findMany({
        where: {
          hubId: 'hub-1',
          status: ChargingPointStatus.AVAILABLE,
          id: { not: 'charging-H01-016' },
          parkingSpace: { is: { allocationType: 'FLEXIBLE', allowedVehicleType: 'E_BIKE' } },
        },
        select: { id: true },
      });
      blockedFlexChargerIds.push(...otherFlexEBikeChargers.map((c) => c.id));
      if (blockedFlexChargerIds.length > 0) {
        await prisma.chargingPoint.updateMany({
          where: { id: { in: blockedFlexChargerIds } },
          data: { status: ChargingPointStatus.MAINTENANCE },
        });
      }

      await assert.rejects(
        () => chargingService.listFleetQueue('hub-2', hubOp1),
        (err: any) => err.errorCode === HubErrorCode.HUB_ACCESS_FORBIDDEN
      );

      await assert.rejects(
        () =>
          chargingService.createFleetChargingRequest(
            { vehicleId: 'vehicle-H01-013', hubId: 'hub-1', batterySoc: 45 },
            hubOp1,
            baseNow
          ),
        (err: any) => err.errorCode === ChargingErrorCode.VEHICLE_BATTERY_NOT_ELIGIBLE
      );

      const tReq1 = new Date(baseNow.getTime());
      const q5 = await chargingService.createFleetChargingRequest(
        { vehicleId: 'vehicle-H01-013', hubId: 'hub-1', batterySoc: 28, targetBattery: 80 },
        hubOp1,
        tReq1
      );
      createdChargingIds.push(q5.reservationId);
      assert.equal(q5.status, 'PENDING');
      assert.ok(q5.sessionId.startsWith('FLT-'));
      // Verify default 60-minute placeholder hold
      assert.equal(
        Date.parse(q5.scheduledEndTime!) - Date.parse(q5.scheduledStartTime!),
        60 * 60_000
      );

      const tReq2 = new Date(baseNow.getTime() + 5000);
      const q7 = await chargingService.createFleetChargingRequest(
        { vehicleId: 'vehicle-H01-019', hubId: 'hub-1', batterySoc: 12, targetBattery: 85 },
        hubOp1,
        tReq2
      );
      createdChargingIds.push(q7.reservationId);

      // Duplicate active fleet request for vehicle-H01-013 rejected
      await assert.rejects(
        () =>
          chargingService.createFleetChargingRequest(
            { vehicleId: 'vehicle-H01-013', hubId: 'hub-1', batterySoc: 25 },
            hubOp1,
            tReq2
          ),
        (err: any) => err.errorCode === ChargingErrorCode.ACTIVE_SESSION_EXISTS
      );

      // Student cannot inspect HUB_VEHICLE reservation even though userId is null
      await assert.rejects(
        () => chargingService.getSessionDetail(q5.sessionId, student1, baseNow),
        (err: any) => err.errorCode === SystemErrorCode.FORBIDDEN
      );

      // Under POL-001 (fifo, 30%), both below 30%: vehicle-H01-013 arrived earlier -> comes first
      const fifoQueue = await chargingService.listFleetQueue('hub-1', hubOp1, tReq2);
      assert.equal(fifoQueue.appliedPolicy.id, 'POL-001');
      assert.equal(fifoQueue.appliedPolicy.priority, 'fifo');
      const fifoIds = fifoQueue.items
        .filter((i) => i.vehicleId === 'vehicle-H01-013' || i.vehicleId === 'vehicle-H01-019')
        .map((i) => i.vehicleId);
      assert.deepEqual(fifoIds, ['vehicle-H01-013', 'vehicle-H01-019']);

      // Activate POL-004 (Mon-Fri 16:00-20:00 +07:00, battery_first, minBat: 20)
      await chargingPolicyService.activatePolicy('POL-004');
      const mondayPeakNow = new Date('2026-11-16T17:30:00+07:00');
      const peakQueue = await chargingService.listFleetQueue('hub-1', hubOp1, mondayPeakNow);
      assert.equal(peakQueue.appliedPolicy.id, 'POL-004');
      assert.equal(peakQueue.appliedPolicy.priority, 'battery_first');
      assert.equal(peakQueue.appliedPolicy.minimumVehicleBatteryPercent, 20);
      const peakIds = peakQueue.items
        .filter((i) => i.vehicleId === 'vehicle-H01-013' || i.vehicleId === 'vehicle-H01-019')
        .map((i) => i.vehicleId);
      assert.deepEqual(peakIds, ['vehicle-H01-019', 'vehicle-H01-013']);

      // Test Tier Force priority ahead of vehicle-H01-019 (12% SoC) and vehicle-H01-013 (28% SoC)
      const q6 = await chargingService.createFleetChargingRequest(
        {
          vehicleId: 'vehicle-H01-016',
          hubId: 'hub-1',
          batterySoc: 28,
          force: true,
        },
        hubOp1,
        mondayPeakNow
      );
      createdChargingIds.push(q6.reservationId);
      const swapQueue = await chargingService.listFleetQueue('hub-1', hubOp1, mondayPeakNow);
      const swapIds = swapQueue.items
        .filter((i) => ['vehicle-H01-013', 'vehicle-H01-016', 'vehicle-H01-019'].includes(i.vehicleId))
        .map((i) => i.vehicleId);
      assert.deepEqual(swapIds, ['vehicle-H01-016', 'vehicle-H01-019', 'vehicle-H01-013']);

      // Cancel q6 cleanly via cancelFleetQueueItem
      const cancelled6 = await chargingService.cancelFleetQueueItem(q6.sessionId, hubOp1, mondayPeakNow);
      assert.equal(cancelled6.status, 'CANCELLED');
      assert.equal(cancelled6.vehicleStatus, VehicleStatus.AVAILABLE); // 28% >= 20% POL-004 threshold

      // Outside POL-004 window (Sunday 10:00 +07:00) resolves to POL-001 (fifo)
      const sundayMorningNow = new Date('2026-11-15T10:00:00+07:00');
      const fallbackQueue = await chargingService.listFleetQueue('hub-1', hubOp1, sundayMorningNow);
      assert.equal(fallbackQueue.appliedPolicy.id, 'POL-001');

      // Test narrower window precedence & strict policy order (No Override) + physical charger cap
      const batFirstAllDay = await chargingPolicyService.createPolicy({
        name: 'Test All-Day Battery First',
        startTime: '00:00',
        endTime: '23:59',
        days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
        priority: 'battery_first',
        minimumVehicleBatteryPercent: 30,
      });
      createdPolicyIds.push(batFirstAllDay.id);
      await chargingPolicyService.activatePolicy(batFirstAllDay.id);
      await chargingPolicyService.deactivatePolicy('POL-004');

      // No Override: vehicle-H01-013 (#2) cannot cut ahead of vehicle-H01-019 (#1) when only 1 matching fleet charger is free
      const plugNow = new Date(baseNow.getTime() + 10_000);
      await assert.rejects(
        () => chargingService.plugInFleetSession(q5.sessionId, undefined, hubOp1, plugNow),
        (err: any) => err.errorCode === ChargingErrorCode.CHARGING_PORTS_FULL
      );

      // Plug in vehicle-H01-019 (#1, auto-selects FLEXIBLE E_BIKE bay charging-H01-016, skips PRIVATE_ONLY)
      const plugged7 = await chargingService.plugInFleetSession(
        q7.sessionId,
        undefined,
        hubOp1,
        plugNow
      );
      assert.equal(plugged7.status, ChargingSessionStatus.CHARGING);
      assert.equal(plugged7.chargerId, 'charging-H01-016');
      assert.equal(plugged7.slotId, 'parking-H01-private-016');

      const [veh7Busy, ch2Busy, sp2Busy] = await Promise.all([
        prisma.vehicle.findUniqueOrThrow({ where: { id: 'vehicle-H01-019' } }),
        prisma.chargingPoint.findUniqueOrThrow({ where: { id: 'charging-H01-016' } }),
        prisma.parkingSpace.findUniqueOrThrow({ where: { id: 'parking-H01-private-016' } }),
      ]);
      assert.equal(veh7Busy.status, VehicleStatus.CHARGING);
      assert.equal(ch2Busy.status, ChargingPointStatus.CHARGING);
      assert.equal(sp2Busy.status, ParkingSpaceStatus.OCCUPIED);

      // Physical charger cap blocks vehicle-H01-013 plug-in while charging-H01-016 is busy
      await assert.rejects(
        () => chargingService.plugInFleetSession(q5.sessionId, undefined, hubOp1, plugNow),
        (err: any) => err.errorCode === ChargingErrorCode.CHARGING_PORTS_FULL
      );

      // Deactivate batFirstAllDay -> returns to POL-001; PRIVATE_ONLY charging-H01-004 still rejected
      await chargingPolicyService.deactivatePolicy(batFirstAllDay.id);
      await assert.rejects(
        () =>
          chargingService.plugInFleetSession(
            q5.sessionId,
            { chargerId: 'charging-H01-004' },
            hubOp1,
            plugNow
          ),
        (err: any) => err.errorCode === ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
      );

      // Stop vehicle-H01-019 below 30% -> Phase 1: UNAVAILABLE while bay stays OCCUPIED until Clear Bay / Auto-Swap
      const stopNow7 = new Date(plugNow.getTime() + 10 * 60_000);
      const stopped7 = await chargingService.stopFleetSession(
        q7.sessionId,
        { finalBattery: 25 },
        hubOp1,
        stopNow7
      );
      assert.equal(stopped7.status, 'COMPLETED');
      assert.equal(stopped7.finalBattery, 25);
      assert.equal(stopped7.parkingReleased, false);

      const [veh7After, ch2Occupied, sp2Occupied] = await Promise.all([
        prisma.vehicle.findUniqueOrThrow({ where: { id: 'vehicle-H01-019' } }),
        prisma.chargingPoint.findUniqueOrThrow({ where: { id: 'charging-H01-016' } }),
        prisma.parkingSpace.findUniqueOrThrow({ where: { id: 'parking-H01-private-016' } }),
      ]);
      assert.equal(veh7After.status, VehicleStatus.UNAVAILABLE);
      assert.equal(veh7After.currentBatterySoc, 25);
      assert.equal(veh7After.currentParkingSpaceId, 'parking-H01-private-016');
      assert.equal(ch2Occupied.status, ChargingPointStatus.OCCUPIED);
      assert.equal(sp2Occupied.status, ParkingSpaceStatus.OCCUPIED);

      // SYSTEM_OPERATOR must be blocked (403) from physical bay operations
      await assert.rejects(
        () => chargingService.plugInFleetSession(q5.sessionId, { chargerId: 'charging-H01-016' }, sysOp, stopNow7),
        (err: any) => err.statusCode === 403
      );

      // Phase 2 Auto-Swap: plugging in vehicle-H01-013 automatically moves vehicle-H01-019 out of parking-H01-private-016!
      await chargingService.plugInFleetSession(q5.sessionId, { chargerId: 'charging-H01-016' }, hubOp1, stopNow7);
      const veh7Swapped = await prisma.vehicle.findUniqueOrThrow({ where: { id: 'vehicle-H01-019' } });
      assert.equal(veh7Swapped.currentParkingSpaceId, null);

      const stopNow5 = new Date(stopNow7.getTime() + 15 * 60_000);
      await assert.rejects(
        () => chargingService.stopFleetSession(q5.sessionId, { finalBattery: 85 }, sysOp, stopNow5),
        (err: any) => err.statusCode === 403
      );
      const stopped5 = await chargingService.stopFleetSession(
        q5.sessionId,
        { finalBattery: 85 },
        hubOp1,
        stopNow5
      );
      assert.equal(stopped5.status, 'COMPLETED');
      assert.equal(stopped5.finalBattery, 85);

      const veh5After = await prisma.vehicle.findUniqueOrThrow({ where: { id: 'vehicle-H01-013' } });
      assert.equal(veh5After.status, VehicleStatus.AVAILABLE);
      assert.equal(veh5After.currentBatterySoc, 85);

      await assert.rejects(
        () => chargingService.clearChargingBay('charging-H01-016', sysOp, stopNow5),
        (err: any) => err.statusCode === 403
      );

      // Explicit Operator Clear Bay releases charging-H01-016 & parking-H01-private-016 back to AVAILABLE
      const clearedBay = await chargingService.clearChargingBay('charging-H01-016', hubOp1, stopNow5);
      assert.equal(clearedBay.nextChargerStatus, ChargingPointStatus.AVAILABLE);
      assert.equal(clearedBay.nextParkingStatus, ParkingSpaceStatus.AVAILABLE);

      console.log('✅ Part 5: HUB_VEHICLE fleet queue, scoring, 1h hold & plug-in/stop/cancel passed');
    }

    // ================= 6. 1.A.2 RESCHEDULE & 1.A.5 HANDLE CHARGER FAULT =================
    {
      const rBase = new Date(baseNow.getTime() + 12 * 60 * 60 * 1000);
      const rStart1 = new Date(rBase.getTime());
      const rEnd1 = new Date(rBase.getTime() + 60 * 60_000);

      const bundle = await chargingService.createChargingRequest(
        {
          hubId: 'hub-1',
          startTime: rStart1.toISOString(),
          endTime: rEnd1.toISOString(),
          chargerId: 'charging-H01-002',
        },
        student1.id,
        baseNow
      );
      createdChargingIds.push(bundle.reservationId);
      createdParkingIds.push(bundle.parkingReservationId);

      // Reschedule while charging-H01-002 is free -> stays charging-H01-002 & updates both Charging + Parking
      const rStart2 = new Date(rBase.getTime() + 2 * 60 * 60_000);
      const rEnd2 = new Date(rBase.getTime() + 3.5 * 60 * 60_000);
      const sameChargerMoved = await chargingService.rescheduleSession(
        bundle.sessionId,
        { startTime: rStart2.toISOString(), endTime: rEnd2.toISOString() },
        student1,
        baseNow
      );
      assert.equal(sameChargerMoved.chargerId, 'charging-H01-002');
      const parkMoved = await prisma.parkingReservation.findUniqueOrThrow({
        where: { id: bundle.parkingReservationId },
      });
      assert.equal(new Date(parkMoved.startTime).getTime(), rStart2.getTime());

      // Report charger fault on charging-H01-002 -> sets FAULTED, parking MAINTENANCE, moves bundle elsewhere!
      const faultRes = await chargingService.handleChargerFault('charging-H01-002', 'Contactor error', baseNow);
      assert.equal(faultRes.status, ParkingSpaceStatus.MAINTENANCE);
      assert.equal(faultRes.affectedReservationsCount, 1);
      assert.equal(faultRes.resolutions[0]?.reallocated, true);
      assert.notEqual(faultRes.resolutions[0]?.newChargerId, 'charging-H01-002');
      assert.notEqual(faultRes.resolutions[0]?.newSlotId, 'parking-H01-private-002');

      await chargingService.cancelSession(bundle.sessionId, student1, baseNow);
      await prisma.chargingPoint.update({
        where: { id: 'charging-H01-002' },
        data: { status: ChargingPointStatus.AVAILABLE },
      });
      await prisma.parkingSpace.update({
        where: { id: 'parking-H01-private-002' },
        data: { status: ParkingSpaceStatus.AVAILABLE },
      });

      // Use Case B: DIRECT_PARKING checked-in -> reschedule sub-window allowed on same charger, cannot switch charger
      const dpStart = new Date(baseNow.getTime() + 2 * 60_000);
      const dpEnd = new Date(baseNow.getTime() + 4 * 60 * 60_000);
      const dcStart = new Date(baseNow.getTime() + 60 * 60_000);
      const dcEnd = new Date(baseNow.getTime() + 2 * 60 * 60_000);
      const directB = await chargingService.createChargingRequest(
        {
          hubId: 'hub-1',
          fromParkingFlow: true,
          parkingStartTime: dpStart.toISOString(),
          parkingEndTime: dpEnd.toISOString(),
          startTime: dcStart.toISOString(),
          endTime: dcEnd.toISOString(),
          chargerId: 'charging-2',
        },
        student2.id,
        baseNow
      );
      createdChargingIds.push(directB.reservationId);
      createdParkingIds.push(directB.parkingReservationId);

      await parkingService.checkIn(directB.parkingBookingCode, student2, new Date(dpStart.getTime() + 60_000));

      await assert.rejects(
        () =>
          chargingService.rescheduleSession(
            directB.sessionId,
            {
              startTime: new Date(dpStart.getTime() + 90 * 60_000).toISOString(),
              endTime: new Date(dpStart.getTime() + 150 * 60_000).toISOString(),
              chargerId: 'charging-1',
            },
            student2,
            dpStart
          ),
        (err: any) => err.errorCode === ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
      );

      const newSubStart = new Date(dpStart.getTime() + 90 * 60_000);
      const newSubEnd = new Date(dpStart.getTime() + 150 * 60_000);
      const reschedB = await chargingService.rescheduleSession(
        directB.sessionId,
        { startTime: newSubStart.toISOString(), endTime: newSubEnd.toISOString() },
        student2,
        dpStart
      );
      assert.equal(reschedB.chargerId, 'charging-2');
      await chargingService.cancelSession(directB.sessionId, student2, dpStart);
      await parkingService.endParking(directB.parkingBookingCode, student2, new Date(dpStart.getTime() + 120_000));

      console.log('✅ Part 6: 1.A.2 rescheduleSession (Use Case A & B) & 1.A.5 handleChargerFault passed');
    }

    // ================= 7. 1.B.2 AUTO-COMPLETE AT TARGET BATTERY KEEPING OCCUPIED + EVENT =================
    {
      const emittedEvents: Array<{ event: string; payload: any }> = [];
      const prevBus = (globalThis as any).__EMH_EVENT_BUS__;
      (globalThis as any).__EMH_EVENT_BUS__ = {
        emit(event: string, data: any) {
          emittedEvents.push({ event, payload: data });
        },
      };

      try {
        const autoReq = await chargingService.createFleetChargingRequest(
          { vehicleId: 'vehicle-H01-019', hubId: 'hub-1', batterySoc: 78, targetBattery: 80, force: true },
          hubOp1,
          baseNow
        );
        createdChargingIds.push(autoReq.reservationId);

        const plugTime = new Date(baseNow.getTime() + 1000);
        await chargingService.plugInFleetSession(autoReq.sessionId, { chargerId: 'charging-H01-016' }, hubOp1, plugTime);

        // Advance +60s (at 10s/percent -> +6%, capped at target 80%)
        const sweepTime = new Date(plugTime.getTime() + 60_000);
        const sweepRes = await chargingService.sweepChargingSessions(sweepTime);
        assert.equal(sweepRes.autoCompletedCount, 1);

        const [dbVeh, dbCharger, dbSpace, dbSess] = await Promise.all([
          prisma.vehicle.findUniqueOrThrow({ where: { id: 'vehicle-H01-019' } }),
          prisma.chargingPoint.findUniqueOrThrow({ where: { id: 'charging-H01-016' } }),
          prisma.parkingSpace.findUniqueOrThrow({ where: { id: 'parking-H01-private-016' } }),
          prisma.chargingSession.findUniqueOrThrow({ where: { chargingReservationId: autoReq.reservationId } }),
        ]);

        assert.equal(dbSess.status, ChargingSessionStatus.COMPLETED);
        assert.equal(dbSess.finalBattery, 80);
        assert.equal(dbVeh.status, VehicleStatus.AVAILABLE);
        assert.equal(dbVeh.currentBatterySoc, 80);
        assert.equal(dbVeh.currentParkingSpaceId, 'parking-H01-private-016');
        assert.equal(dbSpace.status, ParkingSpaceStatus.OCCUPIED);
        assert.equal(dbCharger.status, ChargingPointStatus.OCCUPIED);

        assert.ok(
          emittedEvents.some((e) => e.event === SOCKET_EVENTS.CHARGING_FLEET_COMPLETED),
          'Expected CHARGING_FLEET_COMPLETED event emitted for Hub Operator'
        );
        assert.ok(
          emittedEvents.some((e) => e.event === SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED),
          'Expected CHARGING_FLEET_QUEUE_UPDATED event emitted'
        );

        console.log('✅ Part 7: 1.B.2 Auto-complete at targetBattery keeping OCCUPIED + Hub Operator notification passed');
      } finally {
        (globalThis as any).__EMH_EVENT_BUS__ = prevBus;
      }
    }
  } finally {
    await prisma.smartChargingPolicy.updateMany({
      where: { id: 'POL-001' },
      data: { isActive: true, priorityRank: 999 },
    });
    await prisma.smartChargingPolicy.updateMany({
      where: { id: { not: 'POL-001' } },
      data: { isActive: false, priorityRank: null },
    });
    if (pausedPendingQueueIds.length > 0) {
      await prisma.chargingReservation.updateMany({
        where: { id: { in: pausedPendingQueueIds } },
        data: { status: ReservationStatus.PENDING },
      });
    }
    await prisma.vehicle.updateMany({
      where: { id: { in: ['vehicle-H01-013', 'vehicle-H01-016', 'vehicle-H01-019'] } },
      data: { currentParkingSpaceId: null },
    });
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
    if (createdPolicyIds.length > 0) {
      await prisma.smartChargingPolicy.deleteMany({
        where: { id: { in: createdPolicyIds } },
      });
    }
    await prisma.chargingPoint.updateMany({
      where: { id: { in: ['charging-H01-002', 'charging-H01-004', 'charging-H01-016', ...blockedFlexChargerIds] } },
      data: { status: ChargingPointStatus.AVAILABLE },
    });
    await prisma.parkingSpace.updateMany({
      where: { id: { in: ['parking-H01-private-002', 'parking-H01-private-004', 'parking-H01-private-016', 'parking-H01-private-043'] } },
      data: { status: ParkingSpaceStatus.AVAILABLE },
    });
    for (const v of savedVehicleStates) {
      await prisma.vehicle.update({
        where: { id: v.id },
        data: {
          status: v.status,
          currentBatterySoc: v.currentBatterySoc,
          currentParkingSpaceId: v.currentParkingSpaceId,
        },
      });
      if (v.currentParkingSpaceId) {
        await prisma.parkingSpace.update({
          where: { id: v.currentParkingSpaceId },
          data: { status: ParkingSpaceStatus.OCCUPIED },
        });
      }
    }
    await prisma.user.updateMany({
      where: { id: { in: ['user-student-1', 'user-student-2'] } },
      data: { blockedUntil: null },
    });
    await prisma.$disconnect();
  }

  console.log('\n🎉 All UI-09 & UI-14 Charging Tests on PostgreSQL passed!');
}

runChargingTests().catch((err) => {
  console.error('❌ Charging tests failed:', err);
  process.exit(1);
});
