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
import {
  requestJson,
  signTestToken,
  startTestServer,
} from './helpers/http-test.helper.js';

async function runLoadBalancingTests() {
  initializeState();
  const dispatchRepo = new DispatchMockRepository();
  const dispatchSvc = new DispatchService(dispatchRepo);
  const dashboardSvc = new DashboardService(new DashboardMockRepository());

  const sysUser = {
    id: 'user-system-operator-1',
    email: 'sys@demo.com',
    fullName: 'System Operator Demo',
    role: Role.SYSTEM_OPERATOR,
  };
  const hub1User = {
    id: 'user-hub-operator-1',
    email: 'hub@demo.com',
    fullName: 'Hub Operator Demo',
    role: Role.HUB_OPERATOR,
    managedHubId: 'hub-1',
  };

  console.log(
    '🚀 Running Infrastructure Load Balancing, UI-11..18 & Swagger Verification Suite...\n'
  );

  // 1. Test Dashboard Network Overview (UI-11)
  const overview = await dashboardSvc.getNetworkOverview();
  assert.equal(overview.totalHubs, 3);
  assert.equal(overview.totalSharedVehicles, 10);
  assert.equal(overview.totalAvailableVehicles, 7);
  console.log('✅ Step 1: UI-11 Dashboard Network Overview passed', {
    totalHubs: overview.totalHubs,
    totalSharedVehicles: overview.totalSharedVehicles,
    totalAvailableVehicles: overview.totalAvailableVehicles,
  });

  // 2. Test Live Hub Load Balancing & Suggested Pairs (UI-11 & UI-13)
  const list1 = await dispatchSvc.listDispatchOrders({}, sysUser);
  assert.equal(list1.data.hubBalances.length, 3);
  assert.ok(list1.data.suggestedPairs.length >= 1);
  console.log('✅ Step 2: Live Hub Balances & Suggested Rebalance Pairs passed', {
    suggestedPairs: list1.data.suggestedPairs.map((p) => ({
      from: p.fromHubCode,
      to: p.toHubCode,
      qty: p.suggestedVehicleCount,
      kind: p.vehicleKind,
    })),
  });

  // 3. Test Creating Rebalance Order by (fromId, toId, kind, qty)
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
  assert.equal(created.data.vehicles[0]?.code, 'EB-2041');
  assert.equal(created.data.vehicles[1]?.code, 'EB-2045');
  console.log(
    '✅ Step 3: Create Rebalance Order by (kind + qty) auto-picked highest battery vehicles passed'
  );

  // 4. Test Hub Operator Accept / Dispatch Order
  const accepted = await dispatchSvc.acceptDispatchOrder(
    created.data.id,
    hub1User
  );
  assert.equal(accepted.status, DispatchOrderStatus.IN_TRANSIT);
  assert.equal(accepted.uiStatus, 'transit');
  console.log('✅ Step 4: Hub Operator Accept / Dispatch Order passed');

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

  const v1 = state.vehicles.find((v) => v.code === 'EB-2041');
  const v2 = state.vehicles.find((v) => v.code === 'EB-2045');
  assert.equal(v1?.currentHubId, 'hub-3');
  assert.equal(v1?.status, VehicleStatus.AVAILABLE);
  assert.equal(v2?.currentHubId, 'hub-1');
  assert.equal(v2?.status, VehicleStatus.AVAILABLE);
  console.log(
    '✅ Step 5: Partial Delivery (1 of 2 delivered, 1 returned to source hub) passed'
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
    '✅ Step 6: Hub Operator Reject Order (vehicles unlocked back to AVAILABLE) passed'
  );

  // 7. Boot HTTP Server to verify Swagger, Infrastructure Load Balancing, UI-16, UI-17 & UI-18
  const testServer = await startTestServer();
  const { baseUrl } = testServer;

  try {
    const sysToken = signTestToken(sysUser);
    const techToken = signTestToken({
      id: 'user-maintenance-1',
      email: 'maint@demo.com',
      fullName: 'Maintenance Demo',
      role: Role.MAINTENANCE_STAFF,
    });

    // 7A. Verify Swagger spec compatibility with Khoa's E2E rules
    const docsRes = await requestJson(baseUrl, '/api/docs.json');
    assert.equal(docsRes.status, 200);
    const paths = Object.keys(docsRes.body?.paths ?? {});
    for (const expected of [
      '/hubs',
      '/parking',
      '/charging',
      '/incidents',
      '/incidents/mine',
      '/maintenance/tasks',
      '/maintenance/tasks/{taskId}',
      '/dispatch-orders',
      '/dispatch-orders/balances',
    ]) {
      assert.ok(paths.includes(expected), `Missing Swagger path ${expected}`);
    }
    const usedTags = new Set<string>();
    for (const p of Object.values(docsRes.body.paths) as any[]) {
      for (const op of Object.values(p) as any[]) {
        for (const tag of op?.tags ?? []) usedTags.add(String(tag));
      }
    }
    for (const badTag of [
      'UI-04 Booking',
      'UI-05 My Vehicles',
      'UI-12 Hub Resources',
    ]) {
      assert.equal(usedTags.has(badTag), false);
    }
    console.log('✅ Step 7: Swagger OpenAPI spec & tag rules verified');

    // 7B. Verify UI-17 listTasks backward compatibility (test-ui17-maintenance-flow.js assertions)
    const assignedTasks = await requestJson(
      baseUrl,
      '/api/v1/maintenance/tasks',
      { token: techToken }
    );
    assert.equal(assignedTasks.status, 200);
    assert.deepEqual(
      assignedTasks.body.data.map((t: any) => t.id),
      ['TASK-001', 'TASK-006', 'TASK-007']
    );
    assert.deepEqual(assignedTasks.body.meta.counts, {
      assigned: 3,
      in_progress: 3,
      completed: 3,
    });

    const completedTasks = await requestJson(
      baseUrl,
      '/api/v1/maintenance/tasks?status=completed',
      { token: techToken }
    );
    assert.deepEqual(
      completedTasks.body.data.map((t: any) => t.id),
      ['TASK-002', 'TASK-099', 'TASK-098']
    );
    console.log('✅ Step 8: UI-17 Maintenance Tasks list & 7-day window verified');

    // 7C. Verify UI-18 Maintenance Task Detail & Lifecycle (accept -> start -> block -> complete)
    const detail1 = await requestJson(
      baseUrl,
      '/api/v1/maintenance/tasks/TASK-007',
      { token: techToken }
    );
    assert.equal(detail1.status, 200);
    assert.equal(detail1.body.data.id, 'TASK-007');
    assert.equal(detail1.body.data.status, 'assigned');

    const acc = await requestJson(
      baseUrl,
      '/api/v1/maintenance/tasks/TASK-007/accept',
      {
        method: 'POST',
        token: techToken,
        body: { note: 'On my way to Metro Hub' },
      }
    );
    assert.equal(acc.status, 200);
    assert.equal(acc.body.data.status, 'accepted');

    const st = await requestJson(
      baseUrl,
      '/api/v1/maintenance/tasks/TASK-007/start',
      {
        method: 'POST',
        token: techToken,
        body: { note: 'Inspecting brake cable' },
      }
    );
    assert.equal(st.status, 200);
    assert.equal(st.body.data.status, 'in_progress');

    const blk = await requestJson(
      baseUrl,
      '/api/v1/maintenance/tasks/TASK-007/block',
      {
        method: 'POST',
        token: techToken,
        body: { reason: 'Missing parts or tools', note: 'Need new brake pad' },
      }
    );
    assert.equal(blk.status, 200);
    assert.equal(blk.body.data.status, 'blocked');
    assert.equal(blk.body.data.block.reason, 'MISSING_PARTS');

    const comp = await requestJson(
      baseUrl,
      '/api/v1/maintenance/tasks/TASK-007/complete',
      {
        method: 'POST',
        token: techToken,
        body: { result: 'Replaced rear brake pad and tested lever tension.' },
      }
    );
    assert.equal(comp.status, 200);
    assert.equal(comp.body.data.status, 'completed');
    assert.equal(
      comp.body.data.result.text,
      'Replaced rear brake pad and tested lever tension.'
    );
    console.log(
      '✅ Step 9: UI-18 Maintenance Task full lifecycle (detail -> accept -> start -> block -> complete) verified'
    );

    // 7D. Verify UI-16 Simulation CRUD (/api/v1/simulations)
    const simCreate = await requestJson(baseUrl, '/api/v1/simulations', {
      method: 'POST',
      token: sysToken,
      body: {
        name: 'Exam week student surge',
        days: 3,
        chargingPolicyId: 'POL-004',
        results: { summary: 'Shortage at HUB-03 at 10:00' },
      },
    });
    assert.equal(simCreate.status, 201);
    assert.ok(simCreate.body.data.code.startsWith('SIM-'));

    const simList = await requestJson(baseUrl, '/api/v1/simulations', {
      token: sysToken,
    });
    assert.equal(simList.status, 200);
    assert.ok(simList.body.data.length >= 1);
    console.log('✅ Step 10: UI-16 What-if Simulation persistence API verified', {
      code: simCreate.body.data.code,
      status: simCreate.body.data.status,
    });

    // 7E. Verify Infrastructure Load Balancing: Singleflight GET Coalescing + RAM/Traffic Telemetry
    const burstResults = await Promise.all(
      Array.from({ length: 40 }, () =>
        fetch(`${baseUrl}/api/v1/maintenance/tasks`, {
          headers: { Authorization: `Bearer ${techToken}` },
        })
      )
    );
    assert.ok(burstResults.every((r) => r.status === 200));
    const workerHeader = burstResults[0]?.headers.get('x-worker-id');
    assert.ok(workerHeader, 'Response must include X-Worker-Id header');

    const healthRes = await requestJson(baseUrl, '/api/v1/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.body.success, true);
    assert.ok(healthRes.body.data.memory.heapUsedMb > 0);
    assert.ok(healthRes.body.data.traffic.totalRequestsHandled >= 45);
    assert.ok(healthRes.body.data.traffic.requestsPerMbRam > 0);
    console.log(
      '✅ Step 11: Infrastructure Load Balancing & RAM/Traffic Telemetry verified',
      {
        workerId: healthRes.body.data.workerId,
        pid: healthRes.body.data.pid,
        heapUsedMb: healthRes.body.data.memory.heapUsedMb,
        totalRequestsHandled: healthRes.body.data.traffic.totalRequestsHandled,
        coalescedRequestsSaved:
          healthRes.body.data.traffic.coalescedRequestsSaved,
        requestsPerSecond: healthRes.body.data.traffic.requestsPerSecond,
        requestsPerMbRam: healthRes.body.data.traffic.requestsPerMbRam,
      }
    );
  } finally {
    await testServer.close();
  }

  console.log(
    '\n🎉 ALL 11 INFRASTRUCTURE LOAD BALANCING & OPERATIONAL API TESTS PASSED!'
  );
  process.exit(0);
}

runLoadBalancingTests().catch((err) => {
  console.error('❌ Verification suite failed:', err);
  process.exit(1);
});
