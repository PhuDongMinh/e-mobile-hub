import assert from 'node:assert/strict';
import {
  DispatchOrderStatus,
  Role,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import {
  DashboardMockRepository,
} from '../modules/dashboard/dashboard.repository.js';
import { DashboardService } from '../modules/dashboard/dashboard.service.js';
import { DispatchService } from '../modules/dispatch/dispatch.service.js';
import { DispatchMockRepository } from '../modules/dispatch/repository/dispatch.mock.repo.js';
import { initializeState } from '../state/initializeState.js';
import state from '../state/memory/state.js';

async function runLoadBalancingTests() {
  initializeState();
  const dispatchRepo = new DispatchMockRepository();
  const dispatchSvc = new DispatchService(dispatchRepo);
  const dashboardSvc = new DashboardService(new DashboardMockRepository());

  const sysUser = {
    id: 'user-system-operator-1',
    email: 'sys@demo.com',
    // ADDED: Required fullName field in AuthUserPayload
    fullName: 'System Operator Demo',
    role: Role.SYSTEM_OPERATOR,
  };
  const hub1User = {
    id: 'user-hub-operator-1',
    email: 'hub@demo.com',
    // ADDED: Required fullName field in AuthUserPayload
    fullName: 'Hub Operator Demo',
    role: Role.HUB_OPERATOR,
    managedHubId: 'hub-1',
  };

  console.log('🚀 Running UI-11 & UI-13 Load Balancing / Dispatch BE Tests...\n');

  // 1. Test Dashboard Network Overview (UI-11)
  const overview = await dashboardSvc.getNetworkOverview();
  assert.equal(overview.totalHubs, 3);
  assert.equal(overview.totalSharedVehicles, 10);
  assert.equal(overview.totalAvailableVehicles, 7);
  console.log('✅ Step 1: UI-11 Dashboard Network Overview passed', {
    totalHubs: overview.totalHubs,
    totalSharedVehicles: overview.totalSharedVehicles,
    totalAvailableVehicles: overview.totalAvailableVehicles,
    hubs: overview.hubs.map((h) => ({
      code: h.hubCode,
      name: h.name,
      avail: h.vehiclesAvailable,
      totalAtHub: h.totalVehiclesAtHub,
      operator: h.hubOperatorName,
    })),
  });

  // 2. Test Live Hub Load Balancing & Suggested Pairs (UI-11 & UI-13)
  const list1 = await dispatchSvc.listDispatchOrders({}, sysUser);
  assert.equal(list1.data.hubBalances.length, 3);
  assert.ok(list1.data.suggestedPairs.length >= 1);
  console.log('✅ Step 2: Live Hub Balances & Suggested Rebalance Pairs passed', {
    hubBalances: list1.data.hubBalances.map((b) => ({
      hub: b.hubCode,
      avail: b.availableVehicles,
      target: b.targetVehicles,
      spare: b.spareVehicles,
      delta: b.delta,
      status: b.balanceStatus,
    })),
    suggestedPairs: list1.data.suggestedPairs.map((p) => ({
      from: p.fromHubCode,
      to: p.toHubCode,
      qty: p.suggestedVehicleCount,
      kind: p.vehicleKind,
      beforePct: p.beforePct,
      afterPct: p.afterPct,
    })),
  });

  // 3. Test Creating Rebalance Order by (fromId, toId, kind, qty) like UI-11/UI-13 Drawer
  const created = await dispatchSvc.createDispatchOrder(
    {
      fromId: 'HUB-01',
      toId: 'HUB-03',
      kind: 'E-bike',
      qty: 2,
      notes: 'Cân bằng tải xe giờ cao điểm',
    },
    sysUser
  );
  assert.equal(created.data.status, DispatchOrderStatus.PENDING);
  assert.equal(created.data.uiStatus, 'awaiting');
  assert.equal(created.data.requestedCount, 2);
  assert.equal(created.data.vehicles.length, 2);
  assert.equal(created.data.vehicles[0]?.code, 'EB-2041');
  assert.equal(created.data.vehicles[1]?.code, 'EB-2045');
  console.log(
    '✅ Step 3: Create Rebalance Order by (kind + qty) auto-picked highest battery vehicles passed',
    {
      code: created.data.code,
      uiStatus: created.data.uiStatus,
      vehicles: created.data.vehicles.map(
        (v) => `${v.code} (${v.currentBatterySoc}%)`
      ),
    }
  );

  // 4. Test Hub Operator Accept / Dispatch Order
  const accepted = await dispatchSvc.acceptDispatchOrder(
    created.data.id,
    hub1User
  );
  assert.equal(accepted.status, DispatchOrderStatus.IN_TRANSIT);
  assert.equal(accepted.uiStatus, 'transit');
  console.log('✅ Step 4: Hub Operator Accept / Dispatch Order passed', {
    code: accepted.code,
    status: accepted.status,
    uiStatus: accepted.uiStatus,
  });

  // 5. Test Partial Delivery (A3: requested 2, delivered 1)
  const partial = await dispatchSvc.completeDispatchOrder(
    created.data.id,
    hub1User,
    {
      deliveredCount: 1,
      reason: 'Vehicles failed on the way (battery / brake)',
      notes: 'EB-2045 had low tire pressure',
    }
  );
  assert.equal(partial.status, DispatchOrderStatus.COMPLETED);
  assert.equal(partial.uiStatus, 'partial');
  assert.equal(partial.isPartial, true);
  assert.equal(partial.deliveredCount, 1);
  assert.equal(partial.requestedCount, 2);
  assert.equal(
    partial.shortReason,
    'Vehicles failed on the way (battery / brake)'
  );

  // Verify 1st vehicle arrived at hub-3 AVAILABLE, 2nd vehicle returned to hub-1 AVAILABLE
  const v1 = state.vehicles.find((v) => v.code === 'EB-2041');
  const v2 = state.vehicles.find((v) => v.code === 'EB-2045');
  assert.equal(v1?.currentHubId, 'hub-3');
  assert.equal(v1?.status, VehicleStatus.AVAILABLE);
  assert.equal(v2?.currentHubId, 'hub-1');
  assert.equal(v2?.status, VehicleStatus.AVAILABLE);
  console.log(
    '✅ Step 5: Partial Delivery (1 of 2 delivered, 1 returned to source hub) passed',
    {
      code: partial.code,
      uiStatus: partial.uiStatus,
      delivered: `${partial.deliveredCount}/${partial.requestedCount}`,
      v1Hub: v1?.currentHubId,
      v2Hub: v2?.currentHubId,
    }
  );

  // 6. Test Reject Order by Hub Operator (A2)
  const created2 = await dispatchSvc.createDispatchOrder(
    {
      fromHubId: 'hub-1',
      toHubId: 'hub-2',
      quantity: 1,
    },
    sysUser
  );
  const rejected = await dispatchSvc.cancelDispatchOrder(
    created2.data.id,
    'Vehicles needed locally for upcoming classes',
    hub1User,
    true
  );
  assert.equal(rejected.status, DispatchOrderStatus.CANCELLED);
  assert.equal(rejected.uiStatus, 'rejected');
  console.log(
    '✅ Step 6: Hub Operator Reject Order (vehicles unlocked back to AVAILABLE) passed',
    {
      code: rejected.code,
      status: rejected.status,
      uiStatus: rejected.uiStatus,
      notes: rejected.notes,
    }
  );

  console.log('\n🎉 ALL 6 LOAD BALANCING & DASHBOARD VERIFICATION STEPS PASSED!');
  process.exit(0);
}

runLoadBalancingTests().catch((err) => {
  console.error('❌ Load Balancing Test failed:', err);
  process.exit(1);
});
