import assert from 'node:assert/strict';
import {
  ChargingPointStatus,
  ParkingReservationOrigin,
  ParkingSpaceStatus,
  Role,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { ChargingErrorCode, ParkingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import prisma from '../core/database/prisma.js';
import { requestJson, signTestToken, startTestServer } from './helpers/http-test.helper.js';

async function runHttpAndSwaggerTests() {
  console.log('🌐 Running HTTP Auth/RBAC & Swagger Verification (PostgreSQL)...\n');

  const testServer = await startTestServer();
  const { baseUrl } = testServer;

  const createdParkingIds: string[] = [];
  const createdChargingIds: string[] = [];

  try {
    // 1. Swagger /api/docs.json contains all updated UI-08, UI-09 & UI-14 paths
    const docsRes = await requestJson(baseUrl, '/api/docs.json');
    assert.equal(docsRes.status, 200);
    const paths = Object.keys(docsRes.body?.paths || {});
    for (const expectedPath of [
      '/parking/slots',
      '/parking/prepare-charging',
      '/parking/availability',
      '/parking/reservations',
      '/parking/reservations/{bookingCode}',
      '/parking/reservations/{bookingCode}/end',
      '/parking/sweeper/run',
      '/charging/availability',
      '/charging/reservations',
      '/charging/reservations/{id}/plug-in',
      '/charging/reservations/{id}/stop',
      '/charging/reservations/{id}/cancel',
      '/charging/reservations/{id}/schedule',
      '/charging/points/{chargerId}/fault',
      '/charging/policies',
      '/charging/fleet-requests',
      '/charging/fleet-queue',
      '/charging/fleet-queue/{id}/plug-in',
      '/charging/fleet-queue/{id}/stop',
      '/hubs/search/vehicle',
      '/hubs/search/parking-charging',
      '/hubs/{hubId}/vehicles',
      '/hubs/{hubId}/parking-charging',
      '/vehicles',
      '/vehicles/relocate',
      '/vehicles/reservations',
      '/vehicles/pickup',
      '/trips/active',
      '/trips/{tripId}/return-checks',
      '/trips/{tripId}/return',
    ]) {
      assert.ok(paths.includes(expectedPath), `Swagger spec missing path: ${expectedPath}`);
    }
    assert.equal(paths.includes('/charging/preview'), false, 'Deprecated /charging/preview should be removed');
    assert.ok(docsRes.body?.components?.securitySchemes?.bearerAuth);
    console.log('✅ Step 1: Swagger /api/docs.json exposes all redesigned UI-08, UI-09 & UI-14 paths');

    // 2. Unauthenticated requests MUST return 401
    for (const unauthUrl of [
      '/api/v1/parking/slots?hubId=hub-1',
      '/api/v1/parking/availability?hubId=hub-1&startTime=2026-11-18T09:00:00%2B07:00&endTime=2026-11-18T11:00:00%2B07:00',
      '/api/v1/charging/availability?hubId=hub-1&startTime=2026-11-18T09:00:00%2B07:00&endTime=2026-11-18T11:00:00%2B07:00',
      '/api/v1/charging/reservations',
      '/api/v1/charging/policies',
    ]) {
      const unauth = await requestJson(baseUrl, unauthUrl);
      assert.equal(unauth.status, 401, `Expected 401 on ${unauthUrl}`);
    }
    console.log('✅ Step 2: Protected routes reject unauthenticated requests with 401');

    // 3. Login tokens via /auth/demo-login + RBAC check
    const stuLogin = await requestJson(baseUrl, '/api/v1/auth/demo-login', {
      method: 'POST',
      body: { role: Role.STUDENT },
    });
    assert.equal(stuLogin.status, 200);
    const student1Token: string = stuLogin.body.data.token;

    const sysLogin = await requestJson(baseUrl, '/api/v1/auth/demo-login', {
      method: 'POST',
      body: { role: Role.SYSTEM_OPERATOR },
    });
    assert.equal(sysLogin.status, 200);
    const sysToken: string = sysLogin.body.data.token;

    const student2Token = signTestToken({
      id: 'user-student-2',
      email: 'student2@hcmut.edu.vn',
      role: Role.STUDENT,
    });

    const stuPolicyRes = await requestJson(baseUrl, '/api/v1/charging/policies', {
      token: student1Token,
    });
    assert.equal(stuPolicyRes.status, 403);

    const stuSweepRes = await requestJson(baseUrl, '/api/v1/parking/sweeper/run', {
      method: 'POST',
      token: student1Token,
    });
    assert.equal(stuSweepRes.status, 403);

    const sysPolicyRes = await requestJson(baseUrl, '/api/v1/charging/policies', {
      token: sysToken,
    });
    assert.equal(sysPolicyRes.status, 200);
    console.log('✅ Step 3: RBAC (403 for Student on Ops routes, 200 for Operators) passed');

    // 4. Full HTTP Flow on Hub 3: Plain dropdown, Use Case B prepare-charging, 404 bad bookingCode, Use Case A bundle lifecycle
    const now = Date.now();
    const startIso = new Date(now + 2 * 60 * 1000).toISOString();
    const endIso = new Date(now + 2 * 60 * 60 * 1000).toISOString();

    const slotsRes = await requestJson(baseUrl, '/api/v1/parking/slots?hubId=hub-3', {
      token: student1Token,
    });
    assert.equal(slotsRes.status, 200);
    assert.equal(slotsRes.body.data.some((s: any) => s.id === 'parking-H03-private-016'), false);

    // Prepare charging auto-reassigns P-H03-043 -> nearest free charger bay
    const prepRes = await requestJson(
      baseUrl,
      `/api/v1/parking/prepare-charging?hubId=hub-3&slotId=parking-H03-private-043&startTime=${encodeURIComponent(startIso)}&endTime=${encodeURIComponent(endIso)}`,
      { token: student1Token }
    );
    assert.equal(prepRes.status, 200);
    assert.equal(prepRes.body.data.isAvailable, true);
    assert.equal(prepRes.body.data.slotReassigned, true);
    assert.ok(String(prepRes.body.data.resolvedSlot.id).startsWith('parking-H03-private-'));
    assert.ok(String(prepRes.body.data.resolvedCharger.id).startsWith('charging-H03-'));

    // Bad bookingCode -> 404
    const badCodeRes = await requestJson(baseUrl, '/api/v1/charging/requests', {
      method: 'POST',
      token: student1Token,
      body: {
        hubId: 'hub-3',
        bookingCode: 'PK-WRONG99',
        startTime: startIso,
        endTime: endIso,
      },
    });
    assert.equal(badCodeRes.status, 404);
    assert.equal(badCodeRes.body.code, ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND);

    // Charging availability check
    const chgAvail = await requestJson(
      baseUrl,
      `/api/v1/charging/availability?hubId=hub-3&startTime=${encodeURIComponent(startIso)}&endTime=${encodeURIComponent(endIso)}`,
      { token: student1Token }
    );
    assert.equal(chgAvail.status, 200);
    assert.equal(chgAvail.body.data.isAvailable, true);

    // Use Case A direct charging request -> creates bundle
    const chgCreate = await requestJson(baseUrl, '/api/v1/charging/requests', {
      method: 'POST',
      token: student1Token,
      body: {
        hubId: 'hub-3',
        startTime: startIso,
        endTime: endIso,
      },
    });
    assert.equal(chgCreate.status, 201);
    assert.equal(chgCreate.body.data.origin, ParkingReservationOrigin.CHARGING_BUNDLE);
    const chgCode = chgCreate.body.data.sessionId;
    createdChargingIds.push(chgCreate.body.data.reservationId);
    createdParkingIds.push(chgCreate.body.data.parkingReservationId);

    // Hidden from Student 1's /parking/reservations list
    const myParkingList = await requestJson(baseUrl, '/api/v1/parking/reservations', {
      token: student1Token,
    });
    assert.equal(myParkingList.status, 200);
    assert.equal(
      myParkingList.body.data.some((r: any) => r.id === chgCreate.body.data.parkingReservationId),
      false
    );

    // Student 2 blocked with 403
    const forbiddenDetail = await requestJson(baseUrl, `/api/v1/charging/sessions/${chgCode}`, {
      token: student2Token,
    });
    assert.equal(forbiddenDetail.status, 403);

    // Wait a moment if startTime was in +2m: actually pass startTime slightly in past/now or use Use Case B?
    // Since startIso = now + 2m, calling plug-in 2m before scheduled start rejects before startTime!
    const tooEarlyPlug = await requestJson(
      baseUrl,
      `/api/v1/charging/sessions/${chgCode}/plug-in`,
      { method: 'POST', token: student1Token }
    );
    assert.equal(tooEarlyPlug.status, 400);
    assert.equal(tooEarlyPlug.body.code, ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS);

    // Cancel Use Case A bundle cleanly releases both!
    const cancelRes = await requestJson(baseUrl, `/api/v1/charging/sessions/${chgCode}/cancel`, {
      method: 'POST',
      token: student1Token,
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.parkingCancelled, true);

    // Now test immediate start (now - 10s) for HTTP plug-in -> stop!
    const immediateStartIso = new Date(Date.now() - 10 * 1000).toISOString();
    const immediateEndIso = new Date(Date.now() + 90 * 60 * 1000).toISOString();
    const chgImmediate = await requestJson(baseUrl, '/api/v1/charging/requests', {
      method: 'POST',
      token: student1Token,
      body: {
        hubId: 'hub-3',
        startTime: immediateStartIso,
        endTime: immediateEndIso,
      },
    });
    assert.equal(chgImmediate.status, 201);
    const chgImmediateCode = chgImmediate.body.data.sessionId;
    createdChargingIds.push(chgImmediate.body.data.reservationId);
    createdParkingIds.push(chgImmediate.body.data.parkingReservationId);

    const plugRes = await requestJson(
      baseUrl,
      `/api/v1/charging/sessions/${chgImmediateCode}/plug-in`,
      { method: 'POST', token: student1Token }
    );
    assert.equal(plugRes.status, 200);
    assert.equal(plugRes.body.data.status, 'CHARGING');

    const stopRes = await requestJson(
      baseUrl,
      `/api/v1/charging/sessions/${chgImmediateCode}/stop`,
      { method: 'POST', token: student1Token }
    );
    assert.equal(stopRes.status, 200);
    assert.equal(stopRes.body.data.status, 'COMPLETED');
    assert.equal(stopRes.body.data.parkingReleased, true);

    console.log('✅ Step 4: Full HTTP Parking + Charging + Ownership + Swagger flow passed on PostgreSQL');

    // 5. HUB_VEHICLE Fleet Charging HTTP Flow + RBAC & Hub Scope
    const hubLogin = await requestJson(baseUrl, '/api/v1/auth/demo-login', {
      method: 'POST',
      body: { role: Role.HUB_OPERATOR },
    });
    assert.equal(hubLogin.status, 200);
    const hubOpToken = signTestToken({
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

    const stuFleetDenied = await requestJson(baseUrl, '/api/v1/charging/fleet-queue?hubId=hub-1', {
      token: student1Token,
    });
    assert.equal(stuFleetDenied.status, 403);

    const crossHubDenied = await requestJson(baseUrl, '/api/v1/charging/fleet-queue?hubId=hub-2', {
      token: hubOpToken,
    });
    assert.equal(crossHubDenied.status, 403);

    const fleetBadBat = await requestJson(baseUrl, '/api/v1/charging/fleet-requests', {
      method: 'POST',
      token: hubOpToken,
      body: { vehicleId: 'vehicle-H01-013', hubId: 'hub-1', batterySoc: 65 },
    });
    assert.equal(fleetBadBat.status, 400);
    assert.equal(fleetBadBat.body?.code, ChargingErrorCode.VEHICLE_BATTERY_NOT_ELIGIBLE);

    const fleetCreate = await requestJson(baseUrl, '/api/v1/charging/fleet-requests', {
      method: 'POST',
      token: hubOpToken,
      body: { vehicleId: 'vehicle-H01-013', hubId: 'hub-1', batterySoc: 22, targetBattery: 85, force: true },
    });
    assert.equal(fleetCreate.status, 201);
    const fleetSessionCode: string = fleetCreate.body.data.sessionId;
    createdChargingIds.push(fleetCreate.body.data.reservationId);

    const fleetQueue = await requestJson(baseUrl, '/api/v1/charging/fleet-queue', {
      token: hubOpToken,
    });
    assert.equal(fleetQueue.status, 200);
    assert.equal(fleetQueue.body.data.hubId, 'hub-1');
    assert.ok(fleetQueue.body.data.items.some((i: any) => i.sessionId === fleetSessionCode));

    // SYSTEM_OPERATOR must receive 403 on all physical bay operations (direct + session bypass routes)
    const sysPlugDenied = await requestJson(
      baseUrl,
      `/api/v1/charging/fleet-queue/${fleetSessionCode}/plug-in`,
      { method: 'POST', token: sysOpToken, body: { chargerId: 'charging-H01-016' } }
    );
    assert.equal(sysPlugDenied.status, 403);

    const sysBatchPlugDenied = await requestJson(
      baseUrl,
      '/api/v1/charging/fleet-queue/plug-in/batch',
      { method: 'POST', token: sysOpToken, body: { hubId: 'hub-1', sessionIds: [fleetSessionCode] } }
    );
    assert.equal(sysBatchPlugDenied.status, 403);

    const sysBypassPlugDenied = await requestJson(
      baseUrl,
      `/api/v1/charging/sessions/${fleetSessionCode}/plug-in`,
      { method: 'POST', token: sysOpToken }
    );
    assert.equal(sysBypassPlugDenied.status, 403);

    const sysCancelDenied = await requestJson(
      baseUrl,
      `/api/v1/charging/fleet-queue/${fleetSessionCode}/cancel`,
      { method: 'POST', token: sysOpToken }
    );
    assert.equal(sysCancelDenied.status, 403);

    const fleetPlug = await requestJson(
      baseUrl,
      `/api/v1/charging/fleet-queue/${fleetSessionCode}/plug-in`,
      { method: 'POST', token: hubOpToken, body: { chargerId: 'charging-H01-016' } }
    );
    assert.equal(fleetPlug.status, 200);
    assert.equal(fleetPlug.body.data.status, 'CHARGING');
    assert.equal(fleetPlug.body.data.chargerId, 'charging-H01-016');

    const sysStopDenied = await requestJson(
      baseUrl,
      `/api/v1/charging/fleet-queue/${fleetSessionCode}/stop`,
      { method: 'POST', token: sysOpToken, body: { finalBattery: 85 } }
    );
    assert.equal(sysStopDenied.status, 403);

    const sysBypassStopDenied = await requestJson(
      baseUrl,
      `/api/v1/charging/sessions/${fleetSessionCode}/stop`,
      { method: 'POST', token: sysOpToken }
    );
    assert.equal(sysBypassStopDenied.status, 403);

    const fleetStop = await requestJson(
      baseUrl,
      `/api/v1/charging/fleet-queue/${fleetSessionCode}/stop`,
      { method: 'POST', token: hubOpToken, body: { finalBattery: 85 } }
    );
    assert.equal(fleetStop.status, 200);
    assert.equal(fleetStop.body.data.status, 'COMPLETED');
    assert.equal(fleetStop.body.data.finalBattery, 85);

    const sysClearDenied = await requestJson(
      baseUrl,
      '/api/v1/charging/points/charging-H01-016/clear-bay',
      { method: 'POST', token: sysOpToken }
    );
    assert.equal(sysClearDenied.status, 403);

    const hubClearOk = await requestJson(
      baseUrl,
      '/api/v1/charging/points/charging-H01-016/clear-bay',
      { method: 'POST', token: hubOpToken }
    );
    assert.equal(hubClearOk.status, 200);

    // Hub Operator Policy RBAC HTTP verification
    const hubGlobalCreateDenied = await requestJson(baseUrl, '/api/v1/charging/policies', {
      method: 'POST',
      token: hubOpToken,
      body: { name: 'Forbidden Global', hubId: null, startTime: '08:00', endTime: '10:00', days: ['Mon'], priority: 'fifo', minimumVehicleBatteryPercent: 30 },
    });
    assert.equal(hubGlobalCreateDenied.status, 403);

    const hubOtherCreateDenied = await requestJson(baseUrl, '/api/v1/charging/policies', {
      method: 'POST',
      token: hubOpToken,
      body: { name: 'Forbidden Hub2', hubId: 'hub-2', startTime: '08:00', endTime: '10:00', days: ['Mon'], priority: 'fifo', minimumVehicleBatteryPercent: 30 },
    });
    assert.equal(hubOtherCreateDenied.status, 403);

    const hubOwnCreate = await requestJson(baseUrl, '/api/v1/charging/policies', {
      method: 'POST',
      token: hubOpToken,
      body: { name: 'Hub1 HTTP Test Policy', hubId: 'hub-1', startTime: '08:00', endTime: '10:00', days: ['Mon'], priority: 'battery_first', minimumVehicleBatteryPercent: 35 },
    });
    assert.equal(hubOwnCreate.status, 201);
    const hubPolId = hubOwnCreate.body.data.id;
    try {
      const hubOwnActivate = await requestJson(baseUrl, `/api/v1/charging/policies/${hubPolId}/activate`, {
        method: 'POST',
        token: hubOpToken,
      });
      assert.equal(hubOwnActivate.status, 200);
      assert.equal(hubOwnActivate.body.data.priorityRank, 1);

      const hubOwnDeactivate = await requestJson(baseUrl, `/api/v1/charging/policies/${hubPolId}/deactivate`, {
        method: 'POST',
        token: hubOpToken,
      });
      assert.equal(hubOwnDeactivate.status, 200);
    } finally {
      const hubOwnDelete = await requestJson(baseUrl, `/api/v1/charging/policies/${hubPolId}`, {
        method: 'DELETE',
        token: hubOpToken,
      });
      assert.equal(hubOwnDelete.status, 200);
    }

    console.log('✅ Step 5: HUB_VEHICLE Fleet Queue HTTP & Hub-Scoped RBAC flow passed on PostgreSQL');

    // 6. Hardening HTTP Checks: 1.A.1 (400 Bundle Block), 1.A.2 (PATCH /schedule), 1.A.3 (RECONFIRM_REQUIRED), 1.A.5 (Charger Fault)
    const hBase = Date.now() + 30 * 60 * 60 * 1000;
    const hbStart = new Date(hBase).toISOString();
    const hbEnd = new Date(hBase + 2 * 60 * 60_000).toISOString();

    const bundleReq = await requestJson(baseUrl, '/api/v1/charging/requests', {
      method: 'POST',
      token: student1Token,
      body: { hubId: 'hub-3', startTime: hbStart, endTime: hbEnd },
    });
    assert.equal(bundleReq.status, 201);
    const bundleChgCode = bundleReq.body.data.sessionId;
    const bundlePkCode = bundleReq.body.data.parkingBookingCode;
    const step6SlotId = bundleReq.body.data.slotId as string;
    const step6ChargerId = bundleReq.body.data.chargerId as string;
    createdChargingIds.push(bundleReq.body.data.reservationId);
    createdParkingIds.push(bundleReq.body.data.parkingReservationId);

    // 1.A.1: Blocked on Parking endpoints for both Student and Operator with 400 PARKING_MANAGED_BY_CHARGING_BUNDLE
    for (const tok of [student1Token, sysToken]) {
      const blockedPk = await requestJson(baseUrl, `/api/v1/parking/reservations/${bundlePkCode}`, {
        token: tok,
      });
      assert.equal(blockedPk.status, 400);
      assert.equal(blockedPk.body?.code, ParkingErrorCode.PARKING_MANAGED_BY_CHARGING_BUNDLE);
    }

    // 1.A.2: Reschedule bundle via PATCH /charging/sessions/:id/schedule
    const hbStart2 = new Date(hBase + 3 * 60 * 60_000).toISOString();
    const hbEnd2 = new Date(hBase + 4.5 * 60 * 60_000).toISOString();
    const reschedBundle = await requestJson(
      baseUrl,
      `/api/v1/charging/sessions/${bundleChgCode}/schedule`,
      {
        method: 'PATCH',
        token: student1Token,
        body: { startTime: hbStart2, endTime: hbEnd2 },
      }
    );
    assert.equal(reschedBundle.status, 200);
    assert.equal(new Date(reschedBundle.body.data.schedule.startTime).getTime(), new Date(hbStart2).getTime());

    // 1.A.5: Charger fault HTTP RBAC & handling
    const stuFaultDenied = await requestJson(baseUrl, '/api/v1/charging/points/charging-5/fault', {
      method: 'POST',
      token: student1Token,
      body: { reason: 'Unauthorized fault' },
    });
    assert.equal(stuFaultDenied.status, 403);

    const sysFaultOk = await requestJson(baseUrl, '/api/v1/charging/points/charging-5/fault', {
      method: 'POST',
      token: sysToken,
      body: { reason: 'Smoke test fault' },
    });
    assert.equal(sysFaultOk.status, 200);
    assert.equal(sysFaultOk.body.data.affectedReservationsCount, 1);

    // 1.A.3: Use Case B DIRECT_PARKING change-time requires charging reconfirmation -> 400 then 200
    await prisma.chargingPoint.update({
      where: { id: step6ChargerId },
      data: { status: ChargingPointStatus.AVAILABLE },
    });
    await prisma.parkingSpace.update({
      where: { id: step6SlotId },
      data: { status: ParkingSpaceStatus.AVAILABLE },
    });

    const dPkStart = new Date(hBase + 6 * 60 * 60_000);
    const dPkEnd = new Date(hBase + 9.5 * 60 * 60_000);
    const dChStart = new Date(hBase + 6.5 * 60 * 60_000);
    const dChEnd = new Date(hBase + 8 * 60 * 60_000);
    const directReq = await requestJson(baseUrl, '/api/v1/charging/requests', {
      method: 'POST',
      token: student2Token,
      body: {
        hubId: 'hub-3',
        fromParkingFlow: true,
        parkingStartTime: dPkStart.toISOString(),
        parkingEndTime: dPkEnd.toISOString(),
        startTime: dChStart.toISOString(),
        endTime: dChEnd.toISOString(),
      },
    });
    assert.equal(directReq.status, 201);
    createdChargingIds.push(directReq.body.data.reservationId);
    createdParkingIds.push(directReq.body.data.parkingReservationId);

    const dMovedStart = new Date(hBase + 10 * 60 * 60_000).toISOString();
    const dMovedEnd = new Date(hBase + 13 * 60 * 60_000).toISOString();
    const missingReconfirm = await requestJson(
      baseUrl,
      `/api/v1/parking/reservations/${directReq.body.data.parkingBookingCode}/time`,
      {
        method: 'POST',
        token: student2Token,
        body: { startTime: dMovedStart, endTime: dMovedEnd },
      }
    );
    assert.equal(missingReconfirm.status, 400);
    assert.equal(missingReconfirm.body?.code, ChargingErrorCode.CHARGING_SCHEDULE_RECONFIRM_REQUIRED);

    const validMoved = await requestJson(
      baseUrl,
      `/api/v1/parking/reservations/${directReq.body.data.parkingBookingCode}/time`,
      {
        method: 'POST',
        token: student2Token,
        body: {
          startTime: dMovedStart,
          endTime: dMovedEnd,
          chargingStartTime: new Date(hBase + 10.5 * 60 * 60_000).toISOString(),
          chargingEndTime: new Date(hBase + 12 * 60 * 60_000).toISOString(),
        },
      }
    );
    assert.equal(validMoved.status, 200);

    console.log('✅ Step 6: Hardening HTTP routes (1.A.1 400 block, 1.A.2 PATCH /schedule, 1.A.3 reconfirm, 1.A.5 charger fault) passed on PostgreSQL');
  } finally {
    await testServer.close();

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
            'parking-H03-private-043',
            'parking-H01-private-016',
            'parking-H03-private-001',
            'parking-H03-private-002',
            'parking-H03-private-016',
          ],
        },
      },
      data: { status: ParkingSpaceStatus.AVAILABLE },
    });
    await prisma.chargingPoint.updateMany({
      where: {
        id: {
          in: ['charging-H01-016', 'charging-H03-001', 'charging-H03-002', 'charging-H03-016'],
        },
      },
      data: { status: ChargingPointStatus.AVAILABLE },
    });
    await prisma.vehicle.update({
      where: { id: 'vehicle-H01-013' },
      data: {
        status: VehicleStatus.AVAILABLE,
        currentBatterySoc: 70.0,
        currentParkingSpaceId: 'parking-H01-fleet-013',
      },
    });
    await prisma.parkingSpace.update({
      where: { id: 'parking-H01-fleet-013' },
      data: { status: ParkingSpaceStatus.OCCUPIED },
    });
    await prisma.$disconnect();
  }

  console.log('\n🎉 All HTTP Auth/RBAC & Swagger Verification Tests passed!');
}

runHttpAndSwaggerTests().catch((err) => {
  console.error('❌ HTTP & Swagger Verification failed:', err);
  process.exit(1);
});
