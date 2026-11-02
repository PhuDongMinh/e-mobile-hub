import assert from 'node:assert/strict';
import { initializeState } from '../state/initializeState.js';
import { chargingService, ChargingService } from '../modules/charging/charging.service.js';
import { ChargingMockRepository } from '../modules/charging/repository/charging.mock.repo.js';
import { ChargingErrorCode, HubErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { ChargingPointStatus } from '@e-mobile-hub/shared/domain/enum';
import { AppError } from '../core/errors/app.error.js';
import { createApp } from '../app.js';
import http from 'http';

async function runChargingModule4Tests() {
  (globalThis as any).__EMH_STATE__ = initializeState();

  console.log('⚡ Running UI-09 Charging Module 4 Tests...\n');

  const now = new Date();
  now.setHours(10, 0, 0, 0); // 10:00 AM local time

  // Test 1: Preview — High Priority due to Low Battery (< 30%)
  {
    const res = await chargingService.getChargingPreview(
      {
        hubId: 'hub-1',
        vehicleSource: 'MY_EV',
        battery: 22,
        leaveBy: '15:00', // +5h
      },
      now
    );
    assert.equal(res.state, 'ASSIGNED');
    assert.equal(res.title, 'Port assigned by priority');
    assert.ok(res.description.includes('Battery under 30%'));
    assert.ok(res.charger);
    assert.equal(res.charger.id, 'charging-1');
    assert.equal(res.charger.code, 'CP-01');
    console.log('✅ Test 1 passed: Port assigned by priority for low battery (< 30%)');
  }

  // Test 2: Preview — High Priority due to Leaving Soon (<= 2h)
  {
    const res = await chargingService.getChargingPreview(
      {
        hubId: 'hub-1',
        vehicleSource: 'MY_EV',
        battery: 50,
        leaveBy: '11:30', // 1.5h from 10:00
      },
      now
    );
    assert.equal(res.state, 'ASSIGNED');
    assert.equal(res.title, 'Port assigned by priority');
    assert.ok(res.description.toLowerCase().includes('leaving at 11:30'));
    assert.ok(res.charger);
    console.log('✅ Test 2 passed: Port assigned by priority for leaving soon (<= 2h)');
  }

  // Test 3: Preview — Normal Priority (Port available now)
  {
    const res = await chargingService.getChargingPreview(
      {
        hubId: 'hub-1',
        vehicleSource: 'MY_EV',
        battery: 65,
        leaveBy: '15:00', // 5h from 10:00, pin 65%
      },
      now
    );
    assert.equal(res.state, 'ASSIGNED');
    assert.equal(res.title, 'Port available now');
    assert.ok(res.description.includes('Expected start within 5 min'));
    assert.ok(res.charger);
    console.log('✅ Test 3 passed: Normal priority gets available port immediately');
  }

  // Test 4: Preview — Preferred charger selection
  {
    const res = await chargingService.getChargingPreview(
      {
        hubId: 'hub-1',
        vehicleSource: 'MY_EV',
        battery: 40,
        leaveBy: '15:00',
        preferredChargerId: 'charging-2',
      },
      now
    );
    assert.equal(res.state, 'ASSIGNED');
    assert.ok(res.charger);
    assert.equal(res.charger.id, 'charging-2');
    assert.equal(res.charger.code, 'CP-02');
    console.log('✅ Test 4 passed: Preferred charger correctly chosen when free');
  }

  // Test 5: Preview — Battery >= 80% rejected
  {
    try {
      await chargingService.getChargingPreview(
        {
          hubId: 'hub-1',
          vehicleSource: 'MY_EV',
          battery: 85,
          leaveBy: '15:00',
        },
        now
      );
      assert.fail('Should have rejected battery >= 80%');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.errorCode, ChargingErrorCode.BATTERY_ABOVE_THRESHOLD);
      assert.equal(err.statusCode, 400);
      console.log('✅ Test 5 passed: Battery >= 80% rejected with BATTERY_ABOVE_THRESHOLD');
    }
  }

  // Test 6: Preview — Leave-by time in the past rejected
  {
    try {
      await chargingService.getChargingPreview(
        {
          hubId: 'hub-1',
          vehicleSource: 'MY_EV',
          battery: 40,
          leaveBy: '08:00', // Past (before 10:00)
        },
        now
      );
      assert.fail('Should have rejected past leaveBy');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.errorCode, ChargingErrorCode.INVALID_LEAVE_BY_TIME);
      assert.equal(err.statusCode, 400);
      console.log('✅ Test 6 passed: Past leave-by time rejected with INVALID_LEAVE_BY_TIME');
    }
  }

  // Test 7: Preview — Hub not found rejected
  {
    try {
      await chargingService.getChargingPreview(
        {
          hubId: 'hub-999',
          vehicleSource: 'MY_EV',
          battery: 40,
          leaveBy: '15:00',
        },
        now
      );
      assert.fail('Should have rejected non-existent hub');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.errorCode, HubErrorCode.HUB_NOT_FOUND);
      assert.equal(err.statusCode, 404);
      console.log('✅ Test 7 passed: Non-existent hub rejected with HUB_NOT_FOUND');
    }
  }

  // Test 8: Preview — All ports occupied -> UNAVAILABLE with nearby alternatives
  {
    // Hub 1 has charging-1 and charging-2. Let's make both occupied
    const live = (globalThis as any).__EMH_STATE__;
    const c1 = live.chargingPoints.find((c: any) => c.id === 'charging-1');
    const c2 = live.chargingPoints.find((c: any) => c.id === 'charging-2');
    const originalStatus1 = c1.status;
    const originalStatus2 = c2.status;

    c1.status = ChargingPointStatus.OCCUPIED;
    c2.status = ChargingPointStatus.OCCUPIED;

    const res = await chargingService.getChargingPreview(
      {
        hubId: 'hub-1',
        vehicleSource: 'MY_EV',
        battery: 20,
        leaveBy: '15:00',
      },
      now
    );

    assert.equal(res.state, 'UNAVAILABLE');
    assert.equal(res.title, 'All ports currently occupied');
    assert.ok(Array.isArray(res.nearbyAlternatives));
    assert.ok(res.nearbyAlternatives.length > 0);
    // Should include hub-2 or hub-3 with distance and free ports
    const altHub = res.nearbyAlternatives[0];
    assert.ok(altHub.hubId);
    assert.ok(altHub.availablePorts > 0);
    console.log('✅ Test 8 passed: Occupied hub returns UNAVAILABLE with nearby alternatives', {
      alternativesCount: res.nearbyAlternatives.length,
      sampleAlt: altHub,
    });

    // Restore
    c1.status = originalStatus1;
    c2.status = originalStatus2;
  }

  // Test 9: Preview — All chargers at Hub faulted -> REJECTED with nearby alternatives
  {
    const live = (globalThis as any).__EMH_STATE__;
    const c1 = live.chargingPoints.find((c: any) => c.id === 'charging-1');
    const c2 = live.chargingPoints.find((c: any) => c.id === 'charging-2');
    const originalStatus1 = c1.status;
    const originalStatus2 = c2.status;

    c1.status = ChargingPointStatus.FAULTED;
    c2.status = ChargingPointStatus.MAINTENANCE;

    const res = await chargingService.getChargingPreview(
      {
        hubId: 'hub-1',
        vehicleSource: 'MY_EV',
        battery: 20,
        leaveBy: '15:00',
      },
      now
    );

    assert.equal(res.state, 'REJECTED');
    assert.equal(res.title, 'No compatible port');
    assert.ok(Array.isArray(res.nearbyAlternatives));
    assert.ok(res.nearbyAlternatives.length > 0);
    console.log('✅ Test 9 passed: Faulted hub returns REJECTED with nearby alternatives');

    // Restore
    c1.status = originalStatus1;
    c2.status = originalStatus2;
  }

  // Test 10: Submit Charging Request — Successfully locks charger for 10 minutes (CONFIRMED)
  let createdSessionId = '';
  {
    const res = await chargingService.createChargingRequest(
      {
        hubId: 'hub-1',
        vehicleSource: 'MY_EV',
        battery: 25,
        leaveBy: '15:00',
        bookingCode: 'PK-M4-01',
        vehicleLabel: 'Your EV · space P-01',
      },
      'user-student-1',
      now
    );

    assert.equal(res.status, 'CONFIRMED');
    assert.ok(res.sessionId.startsWith('CHG-'));
    assert.equal(res.chargerId, 'charging-1');
    assert.equal(res.port, 1);
    assert.equal(res.batteryStart, 25);
    assert.equal(res.targetBattery, 80);

    // Verify 10-minute hold window
    const assignedTime = new Date(res.assignedAt).getTime();
    const holdTime = new Date(res.holdUntil).getTime();
    assert.equal(holdTime - assignedTime, 10 * 60 * 1000); // exactly 10 minutes

    // Verify charger status changed to OCCUPIED
    const live = (globalThis as any).__EMH_STATE__;
    const charger = live.chargingPoints.find((c: any) => c.id === 'charging-1');
    assert.equal(charger.status, ChargingPointStatus.OCCUPIED);

    createdSessionId = res.sessionId;
    console.log('✅ Test 10 passed: Created CONFIRMED charging session with 10-minute hold', {
      sessionId: res.sessionId,
      chargerCode: res.chargerCode,
      holdUntil: res.holdUntil,
    });
  }

  // Test 11: Submit Charging Request — Block double request for same vehicle (ACTIVE_SESSION_EXISTS)
  {
    try {
      await chargingService.createChargingRequest(
        {
          hubId: 'hub-1',
          vehicleSource: 'MY_EV',
          battery: 30,
          leaveBy: '15:00',
          bookingCode: 'PK-M4-01',
          vehicleLabel: 'Your EV · space P-01',
        },
        'user-student-1',
        now
      );
      assert.fail('Should have rejected second active request for same vehicle');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.errorCode, ChargingErrorCode.ACTIVE_SESSION_EXISTS);
      assert.equal(err.statusCode, 400);
      console.log('✅ Test 11 passed: Blocked double request with ACTIVE_SESSION_EXISTS');
    }
  }

  // Test 12: Submit Charging Request — Fails with 409 CHARGING_PORTS_FULL when all ports are taken
  {
    // Occupy the remaining charger at hub-1 (charging-2)
    const live = (globalThis as any).__EMH_STATE__;
    const c2 = live.chargingPoints.find((c: any) => c.id === 'charging-2');
    c2.status = ChargingPointStatus.OCCUPIED;

    try {
      await chargingService.createChargingRequest(
        {
          hubId: 'hub-1',
          vehicleSource: 'MY_EV',
          battery: 20,
          leaveBy: '15:00',
          vehicleLabel: 'Another Student EV',
        },
        'user-student-2',
        now
      );
      assert.fail('Should have rejected when all ports full');
    } catch (err: any) {
      assert.ok(err instanceof AppError);
      assert.equal(err.errorCode, ChargingErrorCode.CHARGING_PORTS_FULL);
      assert.equal(err.statusCode, 409);
      console.log('✅ Test 12 passed: All ports occupied rejected with 409 CHARGING_PORTS_FULL');
    }

    // Reset c2
    c2.status = ChargingPointStatus.OPERATIONAL;
  }

  // Test 13: Controller Integration Test
  {
    const { ChargingController } = await import('../modules/charging/charging.controller.js');
    const controller = new ChargingController();

    const futureHour = (new Date().getHours() + 2) % 24;
    const futureLeaveBy = `${String(futureHour > new Date().getHours() ? futureHour : 23).padStart(2, '0')}:59`;

    // 13a: GET preview handler
    let previewResponse: any = null;
    let previewStatus = 0;
    const mockReqPreview: any = {
      query: { hubId: 'hub-2', battery: '25', leaveBy: futureLeaveBy },
    };
    const mockResPreview: any = {
      status(code: number) {
        previewStatus = code;
        return this;
      },
      json(data: any) {
        previewResponse = data;
        return this;
      },
    };
    await controller.getPreview(mockReqPreview, mockResPreview, (err: any) => {
      if (err) throw err;
    });

    assert.equal(previewStatus, 200);
    assert.equal(previewResponse.success, true);
    assert.equal(previewResponse.data.state, 'ASSIGNED');
    console.log('✅ Test 13a: Controller getPreview returned 200 with ASSIGNED state');

    // 13b: POST requests handler
    let createResponse: any = null;
    let createStatus = 0;
    const mockReqCreate: any = {
      body: {
        hubId: 'hub-2',
        vehicleSource: 'MY_EV',
        battery: 28,
        leaveBy: futureLeaveBy,
        vehicleLabel: 'Test Controller EV 999',
      },
    };
    const mockResCreate: any = {
      status(code: number) {
        createStatus = code;
        return this;
      },
      json(data: any) {
        createResponse = data;
        return this;
      },
    };
    await controller.createRequest(mockReqCreate, mockResCreate, (err: any) => {
      if (err) throw err;
    });

    assert.equal(createStatus, 201);
    assert.equal(createResponse.success, true);
    assert.equal(createResponse.data.status, 'CONFIRMED');
    assert.ok(createResponse.data.holdUntil);
    console.log('✅ Test 13b: Controller createRequest returned 201 with CONFIRMED session');
  }

  console.log('\n🎉 ALL 13 TESTS FOR UI-09 CHARGING MODULE 4 PASSED PERFECTLY!\n');
}

runChargingModule4Tests().catch((err) => {
  console.error('❌ Test failed with error:', err);
  process.exit(1);
});
