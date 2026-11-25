import 'dotenv/config';
import assert from 'node:assert/strict';
import {
  HubServiceMode,
  ParkingSpaceStatus,
  ReservationStatus,
  Role,
  TripStatus,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import {
  HubErrorCode,
  ReservationErrorCode,
} from '@e-mobile-hub/shared/domain/error-codes';
import prisma from '../core/database/prisma.js';
import { requestJson, signTestToken, startTestServer } from './helpers/http-test.helper.js';

async function runTests() {
  console.log('\n================================================================');
  console.log('🧪 Running Wave 2A (1A + 1B) Core Mobility Postgres & HTTP Suite');
  console.log('================================================================\n');

  const testServer = await startTestServer();
  const { baseUrl } = testServer;

  const student2Token = signTestToken({
    id: 'user-student-2',
    email: 'student2@hcmut.edu.vn',
    role: Role.STUDENT,
    fullName: 'Student Demo 2',
  });
  const hubOp1Token = signTestToken({
    id: 'user-hub-operator-1',
    email: 'hub@demo.com',
    role: Role.HUB_OPERATOR,
    fullName: 'Hub Operator Demo',
    managedHubId: 'hub-1',
  });
  const sysOpToken = signTestToken({
    id: 'user-system-operator-1',
    email: 'sys@demo.com',
    role: Role.SYSTEM_OPERATOR,
    fullName: 'System Operator Demo',
  });

  // Track original state & created records for deterministic cleanup
  const origVehicles = await prisma.vehicle.findMany({
    where: { id: { in: ['vehicle-H01-013', 'vehicle-H01-014', 'vehicle-H02-013', 'vehicle-H02-014'] } },
  });
  const origSpaces = await prisma.parkingSpace.findMany({
    where: {
      id: {
        in: [
          'parking-H01-fleet-013',
          'parking-H01-fleet-014',
          'parking-H02-fleet-013',
          'parking-H02-fleet-014',
        ],
      },
    },
  });
  const origChargers = await prisma.chargingPoint.findMany({
    where: { id: { in: ['charging-H01-016', 'charging-H02-016', 'charging-H03-016'] } },
  });

  const createdVehicleReservationIds: string[] = [];
  const createdTripIds: string[] = [];
  const createdChargingIds: string[] = [];
  const createdParkingIds: string[] = [];

  try {
    // -------------------------------------------------------------------------
    // 1. Shared Enum HubServiceMode
    // -------------------------------------------------------------------------
    assert.equal(HubServiceMode.VEHICLE, 'vehicle');
    assert.equal(HubServiceMode.PARK, 'park');
    assert.equal(HubServiceMode.CHARGE, 'charge');
    console.log('✅ Step 1: HubServiceMode enum verified (vehicle | park | charge)');

    // -------------------------------------------------------------------------
    // 2. Module Hubs — UI-03 Split Search & Detail + UI-12 Resource Management
    // -------------------------------------------------------------------------
    const vehSearchOk = await requestJson(baseUrl, '/api/v1/hubs/search/vehicle');
    assert.equal(vehSearchOk.status, 200);
    assert.ok(Array.isArray(vehSearchOk.body.data.hubs));
    const hub1Veh = vehSearchOk.body.data.hubs.find((h: any) => h.id === 'hub-1');
    assert.ok(hub1Veh, 'hub-1 must be returned in vehicle search');
    assert.equal(typeof hub1Veh.latitude, 'number');
    assert.equal(typeof hub1Veh.longitude, 'number');
    assert.equal(typeof hub1Veh.vehicles.eBike, 'number');
    assert.equal(typeof hub1Veh.vehicles.totalAvailable, 'number');

    // Vehicle search MUST reject startTime/endTime
    const vehSearchBadTime = await requestJson(
      baseUrl,
      `/api/v1/hubs/search/vehicle?startTime=${encodeURIComponent('2026-11-20T09:00:00+07:00')}`
    );
    assert.equal(vehSearchBadTime.status, 400);
    assert.equal(vehSearchBadTime.body.code, HubErrorCode.INVALID_TIME_RANGE);

    // Parking/Charging search accepts park/charge and returns with/without charger split
    const pcStart = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const pcEnd = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
    const pcSearchOk = await requestJson(
      baseUrl,
      `/api/v1/hubs/search/parking-charging?service=park&startTime=${encodeURIComponent(pcStart)}&endTime=${encodeURIComponent(pcEnd)}`
    );
    assert.equal(pcSearchOk.status, 200);
    const hub1Pc = pcSearchOk.body.data.hubs.find((h: any) => h.id === 'hub-1');
    assert.ok(hub1Pc, 'hub-1 must exist in parking-charging search');
    assert.ok(hub1Pc.parking.availableWithoutCharger >= 1);
    assert.ok(hub1Pc.parking.availableWithCharger >= 1);
    assert.ok(hub1Pc.charging.availableChargers >= 1);

    // Reject service=vehicle on parking-charging search
    const pcSearchBadService = await requestJson(
      baseUrl,
      '/api/v1/hubs/search/parking-charging?service=vehicle'
    );
    assert.equal(pcSearchBadService.status, 400);
    assert.equal(pcSearchBadService.body.code, HubErrorCode.INVALID_SERVICE_TYPE);

    // Case 1 Detail: GET /api/v1/hubs/hub-1/vehicles (sorted SoC DESC)
    const hub1VehDetail = await requestJson(baseUrl, '/api/v1/hubs/hub-1/vehicles');
    assert.equal(hub1VehDetail.status, 200);
    const socs = hub1VehDetail.body.data.vehicles.map((v: any) => v.currentBatterySoc);
    for (let i = 1; i < socs.length; i++) {
      assert.ok(socs[i - 1]! >= socs[i]!, 'Vehicles must be sorted by SoC DESC');
    }

    // Case 2 Detail: GET /api/v1/hubs/hub-1/parking-charging (withCharger & withoutCharger flags)
    const hub1PcDetail = await requestJson(
      baseUrl,
      `/api/v1/hubs/hub-1/parking-charging?startTime=${encodeURIComponent(pcStart)}&endTime=${encodeURIComponent(pcEnd)}`
    );
    assert.equal(hub1PcDetail.status, 200);
    const spacesWithCharger = hub1PcDetail.body.data.parkingSpaces.filter(
      (s: any) => s.hasCharger && s.isAvailableInWindow
    );
    const spacesWithoutCharger = hub1PcDetail.body.data.parkingSpaces.filter(
      (s: any) => !s.hasCharger && s.isAvailableInWindow
    );
    assert.ok(spacesWithCharger.length >= 1, 'Expected at least 1 charger bay at hub-1');
    assert.ok(spacesWithoutCharger.length >= 1, 'Expected at least 1 plain bay at hub-1');
    assert.ok(hub1PcDetail.body.data.chargers.length >= 1);

    // UI-12 Hub Resources (no fake connectors[]) + Hub Scope RBAC
    const ui12Ok = await requestJson(baseUrl, '/api/v1/hubs/hub-1/resources', {
      token: hubOp1Token,
    });
    assert.equal(ui12Ok.status, 200);
    assert.equal('connectors' in ui12Ok.body.data.chargingPoints[0], false);
    const ui12Forbidden = await requestJson(baseUrl, '/api/v1/hubs/hub-2/resources', {
      token: hubOp1Token,
    });
    assert.equal(ui12Forbidden.status, 403);
    console.log('✅ Step 2: Hubs UI-03 Split Search/Detail & UI-12 verified on PostgreSQL');

    // -------------------------------------------------------------------------
    // 3. Charging Route Sync Check (/api/v1/charging/reservations)
    // -------------------------------------------------------------------------
    const chgCreate = await requestJson(baseUrl, '/api/v1/charging/reservations', {
      method: 'POST',
      token: student2Token,
      body: {
        hubId: 'hub-3',
        startTime: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
        endTime: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
      },
    });
    assert.equal(chgCreate.status, 201);
    createdChargingIds.push(chgCreate.body.data.reservationId);
    createdParkingIds.push(chgCreate.body.data.parkingReservationId);

    const chgList = await requestJson(baseUrl, '/api/v1/charging/reservations?page=1&limit=10', {
      token: student2Token,
    });
    assert.equal(chgList.status, 200);
    assert.ok(
      chgList.body.data.items.some((r: any) => r.id === chgCreate.body.data.sessionId),
      'GET /api/v1/charging/reservations must return newly created reservation'
    );

    const chgCancel = await requestJson(
      baseUrl,
      `/api/v1/charging/reservations/${chgCreate.body.data.sessionId}/cancel`,
      { method: 'POST', token: student2Token }
    );
    assert.equal(chgCancel.status, 200);
    console.log('✅ Step 3: /api/v1/charging/reservations RESTful endpoints verified');

    // -------------------------------------------------------------------------
    // 4. Module Vehicles — Detail + Estimated Trip Battery Guard + Reserve + Cancel
    // -------------------------------------------------------------------------
    const vehList = await requestJson(baseUrl, '/api/v1/vehicles?hubId=hub-1&status=AVAILABLE');
    assert.equal(vehList.status, 200);
    assert.ok(vehList.body.data.length >= 1);

    const vehDetail = await requestJson(
      baseUrl,
      '/api/v1/vehicles/vehicle-H01-014?destinationHubId=hub-2'
    );
    assert.equal(vehDetail.status, 200);
    assert.equal(vehDetail.body.data.code, 'EM-101014');
    assert.equal(vehDetail.body.data.tripEstimate.isBatterySufficient, true);

    // Temporarily set vehicle-H02-013 battery to 18% -> reserve MUST reject with VEHICLE_LOW_BATTERY
    await prisma.vehicle.update({
      where: { id: 'vehicle-H02-013' },
      data: { currentBatterySoc: 18 },
    });
    const lowBatReserve = await requestJson(baseUrl, '/api/v1/vehicles/reservations', {
      method: 'POST',
      token: student2Token,
      body: {
        vehicleId: 'vehicle-H02-013',
        pickupHubId: 'hub-2',
        destinationHubId: 'hub-1',
      },
    });
    assert.equal(lowBatReserve.status, 400);
    assert.equal(lowBatReserve.body.code, ReservationErrorCode.VEHICLE_LOW_BATTERY);

    // Reserve vehicle-H01-014 cleanly
    const resCreate = await requestJson(baseUrl, '/api/v1/vehicles/reservations', {
      method: 'POST',
      token: student2Token,
      body: {
        vehicleId: 'vehicle-H01-014',
        pickupHubId: 'hub-1',
        destinationHubId: 'hub-2',
      },
    });
    assert.equal(resCreate.status, 201);
    const holdId = resCreate.body.data.id;
    createdVehicleReservationIds.push(holdId);
    assert.equal(resCreate.body.data.status, ReservationStatus.CONFIRMED);

    // Single Active Hold guard
    const dupHold = await requestJson(baseUrl, '/api/v1/vehicles/reservations', {
      method: 'POST',
      token: student2Token,
      body: {
        vehicleId: 'vehicle-H01-013',
        pickupHubId: 'hub-1',
        destinationHubId: 'hub-2',
      },
    });
    assert.equal(dupHold.status, 409);
    assert.equal(dupHold.body.code, ReservationErrorCode.ACTIVE_RESERVATION_EXISTS);

    // List active vehicle reservations (UI-05 Tab Vehicles)
    const vehResList = await requestJson(
      baseUrl,
      '/api/v1/vehicles/reservations?status=active&page=1&limit=10',
      { token: student2Token }
    );
    assert.equal(vehResList.status, 200);
    assert.ok(vehResList.body.data.items.some((r: any) => r.id === holdId));

    // Wrong code on pickup rejected cleanly
    const badCodePickup = await requestJson(
      baseUrl,
      `/api/v1/vehicles/reservations/${holdId}/pickup`,
      {
        method: 'POST',
        token: student2Token,
        body: { vehicleCode: 'EB-9999' },
      }
    );
    assert.equal(badCodePickup.status, 400);
    assert.equal(badCodePickup.body.code, ReservationErrorCode.INVALID_VEHICLE_CODE);

    // Cancel reservation releases vehicle back to AVAILABLE
    const resCancel = await requestJson(
      baseUrl,
      `/api/v1/vehicles/reservations/${holdId}/cancel`,
      { method: 'PATCH', token: student2Token }
    );
    assert.equal(resCancel.status, 200);
    const v6AfterCancel = await prisma.vehicle.findUnique({ where: { id: 'vehicle-H01-014' } });
    assert.equal(v6AfterCancel?.status, VehicleStatus.AVAILABLE);
    console.log('✅ Step 4: Vehicle reserve, guards, paginated list & cancel verified');

    // -------------------------------------------------------------------------
    // 5. Reserved Pickup (UI-06) -> Active Trip (UI-07) -> Return + Hook 2
    // -------------------------------------------------------------------------
    // Reserve vehicle-H01-013 at 32% SoC (>= POL-001 30% floor) for hub-1 -> hub-2,
    // pick up, then adjust trip.startTime 26 min ago so confirmReturn deducts ~13% -> endBatterySoc ~19% (< 30%) -> triggers Hook 2!
    await prisma.vehicle.update({
      where: { id: 'vehicle-H01-013' },
      data: {
        currentBatterySoc: 32,
        currentHubId: 'hub-1',
        currentParkingSpaceId: 'parking-H01-fleet-013',
        status: VehicleStatus.AVAILABLE,
        isLocked: true,
      },
    });
    await prisma.parkingSpace.update({
      where: { id: 'parking-H01-fleet-013' },
      data: { status: ParkingSpaceStatus.OCCUPIED },
    });

    const res2 = await requestJson(baseUrl, '/api/v1/vehicles/reservations', {
      method: 'POST',
      token: student2Token,
      body: {
        vehicleId: 'vehicle-H01-013',
        pickupHubId: 'hub-1',
        destinationHubId: 'hub-2',
      },
    });
    assert.equal(res2.status, 201);
    const res2Id = res2.body.data.id;
    createdVehicleReservationIds.push(res2Id);

    // Ensure parking-H01-fleet-013 stays OCCUPIED while reserved (until physical pickup!)
    const p3BeforePickup = await prisma.parkingSpace.findUnique({ where: { id: 'parking-H01-fleet-013' } });
    assert.equal(p3BeforePickup?.status, ParkingSpaceStatus.OCCUPIED);

    const pickup1 = await requestJson(
      baseUrl,
      `/api/v1/vehicles/reservations/${res2Id}/pickup`,
      {
        method: 'POST',
        token: student2Token,
        body: { vehicleCode: 'EB-101013' },
      }
    );
    assert.equal(pickup1.status, 200);
    assert.equal(pickup1.body.data.mode, 'reservedPickup');
    const trip1Id = pickup1.body.data.tripId;
    createdTripIds.push(trip1Id);

    // After physical pickup: parking-H01-fleet-013 MUST be released to AVAILABLE & vehicle IN_USE
    const p3AfterPickup = await prisma.parkingSpace.findUnique({ where: { id: 'parking-H01-fleet-013' } });
    assert.equal(p3AfterPickup?.status, ParkingSpaceStatus.AVAILABLE);
    const v5InTrip = await prisma.vehicle.findUnique({ where: { id: 'vehicle-H01-013' } });
    assert.equal(v5InTrip?.status, VehicleStatus.IN_USE);
    assert.equal(v5InTrip?.currentHubId, null);

    // Move trip startTime 24 mins into the past so return drops SoC from 26 -> 14% (< 30%)
    await prisma.trip.update({
      where: { id: trip1Id },
      data: { startTime: new Date(Date.now() - 24 * 60 * 1000) },
    });

    // Vùng trả xe: giả lập IoT đã gửi vị trí cuối của chuyến tại hub đích (xe vẫn khóa vì không có event vehicle.lock)
    const hub2 = await prisma.hub.findUniqueOrThrow({ where: { id: 'hub-2' } });
    await prisma.vehicleTelemetryLog.create({
      data: { vehicleId: 'vehicle-H01-013', tripId: trip1Id, latitude: hub2.latitude, longitude: hub2.longitude, currentBatterySoc: 14 },
    });

    // Active Trip & 3 Return Checks
    const activeTripRes = await requestJson(baseUrl, '/api/v1/trips/active', {
      token: student2Token,
    });
    assert.equal(activeTripRes.status, 200);
    assert.equal(activeTripRes.body.data.tripId, trip1Id);

    const returnChecksRes = await requestJson(
      baseUrl,
      `/api/v1/trips/${trip1Id}/return-checks`,
      { token: student2Token }
    );
    assert.equal(returnChecksRes.status, 200);
    assert.equal(returnChecksRes.body.data.isReadyToReturn, true);
    assert.ok(returnChecksRes.body.data.assignedParkingSlot);

    const notifyRes = await requestJson(
      baseUrl,
      `/api/v1/trips/${trip1Id}/notify-hub-full`,
      {
        method: 'POST',
        token: student2Token,
        body: { hubId: 'hub-2' },
      }
    );
    assert.equal(notifyRes.status, 200);

    // Return Vehicle -> COMPLETED + Triggers Hook 2 auto-charge HUB_VEHICLE!
    const returnRes = await requestJson(baseUrl, `/api/v1/trips/${trip1Id}/return`, {
      method: 'POST',
      token: student2Token,
      body: { returnHubId: 'hub-2' },
    });
    assert.equal(returnRes.status, 200);
    assert.equal(returnRes.body.data.status, TripStatus.COMPLETED);
    assert.ok(returnRes.body.data.distanceKm > 0);

    // Verify Hook 2 created a HUB_VEHICLE ChargingReservation (and auto-plugged in or queued)
    const hook2Chg = await prisma.chargingReservation.findFirst({
      where: {
        vehicleId: 'vehicle-H01-013',
        source: 'HUB_VEHICLE',
        status: { in: [ReservationStatus.PENDING, ReservationStatus.CHECKED_IN] },
      },
      orderBy: { createdAt: 'desc' },
    });
    assert.ok(hook2Chg, 'Hook 2 MUST create a HUB_VEHICLE charging request when SoC < 30%');
    createdChargingIds.push(hook2Chg.id);
    console.log(
      `✅ Step 5: Reserved Pickup -> Return -> Hook 2 auto-charge triggered (${hook2Chg.bookingCode}, status=${hook2Chg.status})`
    );

    // -------------------------------------------------------------------------
    // 6. Student Guard: Forbid Pickup of UNAVAILABLE / Queued Vehicles -> Cancel Queue -> Walk-up QR Pickup
    // -------------------------------------------------------------------------
    // Attempt walk-up pickup while vehicle-H01-013 is UNAVAILABLE / queued for recharge -> MUST reject!
    await prisma.vehicle.update({
      where: { id: 'vehicle-H01-013' },
      data: { currentBatterySoc: 55 },
    });

    const blockedPickupRes = await requestJson(baseUrl, '/api/v1/vehicles/pickup', {
      method: 'POST',
      token: student2Token,
      body: { vehicleCode: 'EB-101013', destinationHubId: 'hub-1' },
    });
    assert.equal(blockedPickupRes.status, 409);
    assert.equal(blockedPickupRes.body.code, ReservationErrorCode.VEHICLE_NOT_AVAILABLE);

    // Operator removes from queue (setting AVAILABLE) -> Student walk-up QR pickup succeeds!
    const cancelQueueRes = await requestJson(
      baseUrl,
      `/api/v1/charging/fleet-queue/${hook2Chg.bookingCode ?? hook2Chg.id}/cancel`,
      { method: 'POST', token: sysOpToken }
    );
    assert.equal(cancelQueueRes.status, 200);

    const walkUpRes = await requestJson(baseUrl, '/api/v1/vehicles/pickup', {
      method: 'POST',
      token: student2Token,
      body: { vehicleCode: 'EB-101013', destinationHubId: 'hub-1' },
    });
    assert.equal(walkUpRes.status, 200);
    assert.equal(walkUpRes.body.data.mode, 'directPickup');
    assert.equal(walkUpRes.body.data.chargingInterrupted, false);
    createdVehicleReservationIds.push(walkUpRes.body.data.reservationId);
    createdTripIds.push(walkUpRes.body.data.tripId);

    // Return walk-up trip cleanly back to hub-1
    const hub1 = await prisma.hub.findUniqueOrThrow({ where: { id: 'hub-1' } });
    await prisma.vehicleTelemetryLog.create({
      data: {
        vehicleId: 'vehicle-H01-013',
        tripId: walkUpRes.body.data.tripId,
        latitude: hub1.latitude,
        longitude: hub1.longitude,
        currentBatterySoc: 55,
      },
    });
    const walkUpReturn = await requestJson(
      baseUrl,
      `/api/v1/trips/${walkUpRes.body.data.tripId}/return`,
      {
        method: 'POST',
        token: student2Token,
        body: { returnHubId: 'hub-1' },
      }
    );
    assert.equal(walkUpReturn.status, 200);
    console.log('✅ Step 6: Forbid PENDING/UNAVAILABLE pickup guard + queue cancel + Walk-up QR Pickup & Return verified');

    // -------------------------------------------------------------------------
    // 7. Batch Relocate (Mục 7) + Hook 2
    // -------------------------------------------------------------------------
    await prisma.vehicle.update({
      where: { id: 'vehicle-H01-014' },
      data: {
        currentHubId: 'hub-1',
        currentParkingSpaceId: null,
        status: VehicleStatus.AVAILABLE,
        currentBatterySoc: 25,
      },
    });

    const relocateRes = await requestJson(baseUrl, '/api/v1/vehicles/relocate', {
      method: 'POST',
      token: hubOp1Token,
      body: {
        vehicleIds: ['vehicle-H01-014'],
        targetHubId: 'hub-1',
      },
    });
    assert.equal(relocateRes.status, 200);
    assert.equal(relocateRes.body.data.relocatedCount, 1);
    assert.equal(relocateRes.body.data.vehicles[0].autoChargeTriggered, true);

    const v6Chg = await prisma.chargingReservation.findFirst({
      where: { vehicleId: 'vehicle-H01-014', source: 'HUB_VEHICLE' },
      orderBy: { createdAt: 'desc' },
    });
    if (v6Chg) createdChargingIds.push(v6Chg.id);
    console.log('✅ Step 7: Batch relocate + Hook 2 verified');

    console.log('\n🎉 ALL WAVE 2A CORE MOBILITY TESTS PASSED 100% ON POSTGRESQL!\n');
  } finally {
    await testServer.close();

    // Release temporary return spaces occupied by relocated/returned vehicles during test
    const currTestVehicles = await prisma.vehicle.findMany({
      where: { id: { in: origVehicles.map((v) => v.id) } },
      select: { currentParkingSpaceId: true },
    });
    const touchedSpaceIds = currTestVehicles
      .map((v) => v.currentParkingSpaceId)
      .filter((id): id is string => Boolean(id));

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
    if (createdTripIds.length > 0) {
      await prisma.vehicleTelemetryLog.deleteMany({ where: { tripId: { in: createdTripIds } } });
      await prisma.trip.deleteMany({ where: { id: { in: createdTripIds } } });
    }
    if (createdVehicleReservationIds.length > 0) {
      await prisma.vehicleReservation.deleteMany({
        where: { id: { in: createdVehicleReservationIds } },
      });
    }

    await prisma.vehicle.updateMany({
      where: { id: { in: origVehicles.map((v) => v.id) } },
      data: { currentParkingSpaceId: null },
    });
    if (touchedSpaceIds.length > 0) {
      await prisma.parkingSpace.updateMany({
        where: { id: { in: touchedSpaceIds } },
        data: { status: ParkingSpaceStatus.AVAILABLE },
      });
    }
    for (const s of origSpaces) {
      await prisma.parkingSpace.update({
        where: { id: s.id },
        data: { status: s.status },
      });
    }
    for (const v of origVehicles) {
      await prisma.vehicle.update({
        where: { id: v.id },
        data: {
          currentHubId: v.currentHubId,
          currentParkingSpaceId: v.currentParkingSpaceId,
          status: v.status,
          currentBatterySoc: v.currentBatterySoc,
          totalDistanceKm: v.totalDistanceKm,
        },
      });
    }
    for (const c of origChargers) {
      await prisma.chargingPoint.update({
        where: { id: c.id },
        data: { status: c.status },
      });
    }

    await prisma.$disconnect();
  }
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
