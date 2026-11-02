import assert from 'node:assert/strict';
import { initializeState } from '../state/initializeState.js';
import { chargingService } from '../modules/charging/charging.service.js';
import { chargingWorker } from '../modules/charging/charging.worker.js';
import { ChargingController } from '../modules/charging/charging.controller.js';
import { ChargingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { ChargingPointStatus, ChargingSessionStatus, ParkingSpaceStatus } from '@e-mobile-hub/shared/domain/enum';
import { AppError } from '../core/errors/app.error.js';

async function runChargingModule5Tests() {
  (globalThis as any).__EMH_STATE__ = initializeState();

  console.log('⚡ Running UI-09 Charging Module 5 (Lifecycle & Sweeper) Tests...\n');

  const baseNow = new Date();
  baseNow.setHours(10, 0, 0, 0); // 10:00 AM local time

  // Test 1: getSessionDetail for CONFIRMED status
  let confirmedSessionId = '';
  {
    const req = await chargingService.createChargingRequest(
      {
        hubId: 'hub-1',
        vehicleSource: 'MY_EV',
        battery: 25,
        leaveBy: '15:00',
        vehicleLabel: 'Student EV 101',
      },
      'user-student-1',
      baseNow
    );
    confirmedSessionId = req.sessionId;

    const detail = await chargingService.getSessionDetail(confirmedSessionId, baseNow);
    assert.equal(detail.id, confirmedSessionId);
    assert.equal(detail.status, ChargingSessionStatus.CONFIRMED);
    assert.equal(detail.battery.start, 25);
    assert.equal(detail.battery.current, 25);
    assert.equal(detail.battery.target, 80);
    assert.equal(detail.noteCard.tone, 'success');
    assert.equal(detail.noteCard.title, 'Plug in within 10 min');
    assert.ok(detail.noteCard.description.includes('Port 1 is held for you until'));
    assert.ok(detail.schedule.holdUntil);

    // Verify dual resource lock: both charger and underlying parking space are OCCUPIED
    const live = (globalThis as any).__EMH_STATE__;
    const charger = live.chargingPoints.find((c: any) => c.id === 'charging-1');
    assert.equal(charger.status, ChargingPointStatus.OCCUPIED);
    const space = live.parkingSpaces.find((s: any) => s.id === charger.parkingSpaceId);
    assert.equal(space.status, ParkingSpaceStatus.OCCUPIED);

    console.log('✅ Test 1 passed: getSessionDetail for CONFIRMED returns countdown and details (dual lock verified)');
  }

  // Test 2: plugInSession within 10-minute hold window
  {
    const plugInTime = new Date(baseNow.getTime() + 3 * 60 * 1000); // 3 minutes later
    const detail = await chargingService.plugInSession(confirmedSessionId, plugInTime);

    assert.equal(detail.status, ChargingSessionStatus.CHARGING);
    assert.equal(detail.noteCard.tone, 'neutral');
    assert.equal(detail.noteCard.title, 'Charging in progress');
    assert.ok(detail.schedule.startedAt);
    assert.ok(detail.schedule.remainingMinutes! > 0);
    console.log('✅ Test 2 passed: plugInSession within 10 minutes transitions to CHARGING');
  }

  // Test 3: plugInSession rejected when past 10 minutes (PORT_HOLD_EXPIRED)
  {
    const lateReq = await chargingService.createChargingRequest(
      {
        hubId: 'hub-2',
        vehicleSource: 'MY_EV',
        battery: 30,
        leaveBy: '15:00',
        vehicleLabel: 'Late Student EV',
      },
      'user-student-2',
      baseNow
    );

    const lateTime = new Date(baseNow.getTime() + 11 * 60 * 1000); // 11 minutes later (> 10m)
    try {
      await chargingService.plugInSession(lateReq.sessionId, lateTime);
      assert.fail('Should have rejected late plug-in');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.errorCode, ChargingErrorCode.PORT_HOLD_EXPIRED);
      assert.equal(err.statusCode, 400);

      // Verify session was cancelled and charger released to AVAILABLE
      const detail = await chargingService.getSessionDetail(lateReq.sessionId, lateTime);
      assert.equal(detail.status, ChargingSessionStatus.CANCELLED);

      const live = (globalThis as any).__EMH_STATE__;
      const charger = live.chargingPoints.find((c: any) => c.id === lateReq.chargerId);
      assert.equal(charger.status, ChargingPointStatus.AVAILABLE);

      console.log('✅ Test 3 passed: Late plug-in (> 10m) rejected with PORT_HOLD_EXPIRED & charger released');
    }
  }

  // Test 4: Dynamic battery level and remaining time during CHARGING
  {
    // Session 1 started at baseNow + 3m with battery 25%
    // At baseNow + 3m + 60s (10 intervals of 6s = +10% battery)
    const checkTime = new Date(baseNow.getTime() + 3 * 60 * 1000 + 60 * 1000);
    const detail = await chargingService.getSessionDetail(confirmedSessionId, checkTime);

    assert.equal(detail.status, ChargingSessionStatus.CHARGING);
    assert.equal(detail.battery.start, 25);
    assert.equal(detail.battery.current, 35); // 25 + 10%
    assert.equal(detail.battery.statusText, 'Updating in real time · Target 80%');
    // Remaining = (80 - 35) * 6s = 270s = 4.5min -> ceil 5 min
    assert.equal(detail.schedule.remainingMinutes, 5);
    console.log('✅ Test 4 passed: Dynamic battery calculation increases battery % over time', {
      currentBattery: detail.battery.current,
      remainingMinutes: detail.schedule.remainingMinutes,
    });
  }

  // Test 5: stopCharging manual stop
  {
    // Stop at baseNow + 3m + 120s (+20% battery -> 45%)
    const stopTime = new Date(baseNow.getTime() + 3 * 60 * 1000 + 120 * 1000);
    const stopRes = await chargingService.stopCharging(confirmedSessionId, stopTime);

    assert.equal(stopRes.status, 'COMPLETED');
    assert.equal(stopRes.finalBattery, 45); // 25 + 20%
    assert.ok(stopRes.chargedDurationMinutes > 0);
    assert.ok(stopRes.totalEnergyKwh > 0);
    assert.equal(new Date(stopRes.endedAt).getTime(), stopTime.getTime());
    assert.ok(stopRes.endedAt.endsWith('+07:00'), 'endedAt must reflect +07:00 timezone');

    // Verify charger and underlying parking space unlocked to AVAILABLE
    const live = (globalThis as any).__EMH_STATE__;
    const charger = live.chargingPoints.find((c: any) => c.id === 'charging-1');
    assert.equal(charger.status, ChargingPointStatus.AVAILABLE);
    const space = live.parkingSpaces.find((s: any) => s.id === charger.parkingSpaceId);
    assert.equal(space.status, ParkingSpaceStatus.AVAILABLE);

    console.log('✅ Test 5 passed: stopCharging completed session, recorded kWh, and released dual resources (charger & slot)', {
      finalBattery: stopRes.finalBattery,
      totalEnergyKwh: stopRes.totalEnergyKwh,
    });
  }

  // Test 6: cancelSession on CONFIRMED request
  {
    const cancelReq = await chargingService.createChargingRequest(
      {
        hubId: 'hub-1',
        vehicleSource: 'MY_EV',
        battery: 40,
        leaveBy: '15:00',
        vehicleLabel: 'Cancel EV Demo',
      },
      'user-student-1',
      baseNow
    );

    const cancelRes = await chargingService.cancelSession(cancelReq.sessionId, baseNow);
    assert.equal(cancelRes.status, 'CANCELLED');
    assert.ok(cancelRes.cancelledAt);

    // Verify charger and underlying parking space unlocked to AVAILABLE
    const live = (globalThis as any).__EMH_STATE__;
    const charger = live.chargingPoints.find((c: any) => c.id === cancelReq.chargerId);
    assert.equal(charger.status, ChargingPointStatus.AVAILABLE);
    const space = live.parkingSpaces.find((s: any) => s.id === charger.parkingSpaceId);
    assert.equal(space.status, ParkingSpaceStatus.AVAILABLE);

    console.log('✅ Test 6 passed: cancelSession cancelled CONFIRMED session and released dual resources (charger & slot)');
  }

  // Test 7: Invalid state transitions rejected
  {
    // 7a: Stop on a cancelled session
    try {
      await chargingService.stopCharging(confirmedSessionId, baseNow);
      assert.fail('Should not allow stop on non-charging session');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.errorCode, ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS);
      console.log('✅ Test 7a passed: Stop rejected on COMPLETED session');
    }

    // 7b: Cancel on a non-confirmed session
    try {
      await chargingService.cancelSession(confirmedSessionId, baseNow);
      assert.fail('Should not allow cancel on non-confirmed session');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.errorCode, ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS);
      console.log('✅ Test 7b passed: Cancel rejected on COMPLETED session');
    }
  }

  // Test 8: sweepChargingSessions — Ghost Hold Timeout
  {
    // Create an expired confirmed session
    const oldTime = new Date(baseNow.getTime() - 15 * 60 * 1000); // 15 mins ago
    const ghostSession = await chargingService.createChargingRequest(
      {
        hubId: 'hub-1',
        vehicleSource: 'MY_EV',
        battery: 50,
        leaveBy: '15:00',
        vehicleLabel: 'Ghost EV',
      },
      'user-student-ghost',
      oldTime
    );

    const sweepRes = await chargingService.sweepChargingSessions(baseNow);
    assert.ok(sweepRes.expiredHoldCount >= 1);
    assert.ok(sweepRes.releasedChargerIds.includes(ghostSession.chargerId));

    const checkGhost = await chargingService.getSessionDetail(ghostSession.sessionId, baseNow);
    assert.equal(checkGhost.status, ChargingSessionStatus.CANCELLED);
    console.log('✅ Test 8 passed: sweepChargingSessions cancelled expired ghost hold (> 10m)');
  }

  // Test 9: Physical charge stops at 80% Target SOC without auto-releasing (Overstay protection)
  {
    // Create and plug in a session at 75% battery, 60 seconds ago (+10% -> 85% >= 80%)
    const autoStartTime = new Date(baseNow.getTime() - 60 * 1000);
    const autoReq = await chargingService.createChargingRequest(
      {
        hubId: 'hub-1',
        vehicleSource: 'MY_EV',
        battery: 75,
        leaveBy: '15:00',
        vehicleLabel: 'Overstay EV Demo',
      },
      'user-student-auto',
      autoStartTime
    );

    await chargingService.plugInSession(autoReq.sessionId, autoStartTime);

    // Sweep at baseNow — updates battery but DOES NOT auto-complete session (anti-hogging overstay protection)
    await chargingService.sweepChargingSessions(baseNow);

    const autoDetail = await chargingService.getSessionDetail(autoReq.sessionId, baseNow);
    assert.equal(autoDetail.status, ChargingSessionStatus.CHARGING);
    assert.equal(autoDetail.battery.current, 80);
    assert.equal(autoDetail.noteCard.title, 'Target battery reached');
    assert.equal(autoDetail.schedule.remainingMinutes, 0);

    // Verify spot and charger REMAIN OCCUPIED (physical car is still plugged in)
    const live = (globalThis as any).__EMH_STATE__;
    const charger = live.chargingPoints.find((c: any) => c.id === autoReq.chargerId);
    assert.equal(charger.status, ChargingPointStatus.OCCUPIED);
    const space = live.parkingSpaces.find((s: any) => s.id === charger.parkingSpaceId);
    assert.equal(space.status, ParkingSpaceStatus.OCCUPIED);

    // When student explicitly stops charging -> session completes and BOTH resources become AVAILABLE
    const stopRes = await chargingService.stopCharging(autoReq.sessionId, baseNow);
    assert.equal(stopRes.status, 'COMPLETED');
    assert.equal(charger.status, ChargingPointStatus.AVAILABLE);
    assert.equal(space.status, ParkingSpaceStatus.AVAILABLE);

    console.log('✅ Test 9 passed: Physical charge stopped at 80% with overstay hold; explicit stop released both charger & bay');
  }

  // Test 10: ChargingWorker lifecycle
  {
    // Start worker with custom interval (e.g. 500ms)
    chargingWorker.start(500);
    // Stop worker cleanly
    chargingWorker.stop();
    console.log('✅ Test 10 passed: ChargingWorker started and stopped cleanly without hanging process');
  }

  // Test 11: listSessions filter queries
  {
    const userSessions = await chargingService.listSessions('user-student-1');
    assert.ok(Array.isArray(userSessions));
    assert.ok(userSessions.length > 0);

    const hubSessions = await chargingService.listSessions(undefined, 'hub-1');
    assert.ok(Array.isArray(hubSessions));
    assert.ok(hubSessions.length > 0);
    console.log('✅ Test 11 passed: listSessions returned filtered session history');
  }

  // Test 12: Controller Direct Integration Test
  {
    const controller = new ChargingController();

    // 12a: getSessionDetail via controller
    let detailStatus = 0;
    let detailData: any = null;
    const mockReqDetail: any = { params: { id: confirmedSessionId } };
    const mockResDetail: any = {
      status(code: number) { detailStatus = code; return this; },
      json(payload: any) { detailData = payload; return this; },
    };
    await controller.getSessionDetail(mockReqDetail, mockResDetail, (err) => { if (err) throw err; });
    assert.equal(detailStatus, 200);
    assert.equal(detailData.success, true);
    assert.equal(detailData.data.id, confirmedSessionId);
    console.log('✅ Test 12a: Controller getSessionDetail returned 200 with session JSON');

    // 12b: listSessions via controller
    let listStatus = 0;
    let listData: any = null;
    const mockReqList: any = { query: { userId: 'user-student-1' } };
    const mockResList: any = {
      status(code: number) { listStatus = code; return this; },
      json(payload: any) { listData = payload; return this; },
    };
    await controller.listSessions(mockReqList, mockResList, (err) => { if (err) throw err; });
    assert.equal(listStatus, 200);
    assert.equal(listData.success, true);
    assert.ok(Array.isArray(listData.data));
    console.log('✅ Test 12b: Controller listSessions returned 200 with session array');
  }

  console.log('\n🎉 ALL 12 TESTS FOR UI-09 CHARGING MODULE 5 PASSED PERFECTLY!\n');
}

runChargingModule5Tests().catch((err) => {
  console.error('❌ Test failed with error:', err);
  process.exit(1);
});
