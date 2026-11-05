import assert from 'node:assert/strict';

process.env.JWT_SECRET ??= 'test-secret-for-maintenance-flow';

const { createApp } = await import('../app.js');

async function runMaintenanceTests() {
  const { httpServer } = createApp();
  await new Promise((resolve) => httpServer.listen(0, resolve));
  const baseUrl = `http://127.0.0.1:${httpServer.address().port}/api/v1`;
  console.log(`🚀 Running UI-17 Maintenance (assigned tasks) BE Tests on ${baseUrl}...\n`);

  const call = async (path, { token, method = 'GET', body } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: await res.json() };
  };
  const login = async (role) => (await call('/auth/demo-login', { method: 'POST', body: { role } })).body.data.token;

  try {
    const tech = await login('MAINTENANCE_STAFF');
    const student = await login('STUDENT');

    {
      assert.equal((await call('/maintenance/tasks')).status, 401);
      const wrongRole = await call('/maintenance/tasks', { token: student });
      assert.equal(wrongRole.status, 403);
      console.log('✅ Step 1: no token -> 401, student token -> 403');
    }

    {
      const { status, body } = await call('/maintenance/tasks', { token: tech });
      assert.equal(status, 200);
      assert.deepEqual(body.data.map((t) => t.id), ['TASK-001', 'TASK-006', 'TASK-007']);
      assert.deepEqual(body.meta.counts, { assigned: 3, in_progress: 3, completed: 3 });
      assert.equal(body.meta.openCount, 6);
      assert.equal(body.meta.team.name, 'Field Maintenance B');
      const first = body.data[0];
      assert.equal(first.severity, 'HIGH');
      assert.equal(first.status, 'assigned');
      assert.equal(first.equipmentId, 'CP-01');
      assert.equal(first.incidentId, 'IR-2001');
      console.log('✅ Step 2: GET /maintenance/tasks (assigned tab) passed', body.meta.counts);
    }

    {
      const { body } = await call('/maintenance/tasks?status=in_progress', { token: tech });
      assert.deepEqual(body.data.map((t) => [t.id, t.status]), [
        ['TASK-004', 'in_progress'],
        ['TASK-005', 'blocked'],
        ['TASK-003', 'accepted'],
      ]);
      console.log('✅ Step 3: in_progress tab keeps each row\'s own status');
    }

    {
      const done = await call('/maintenance/tasks?status=completed', { token: tech });
      assert.deepEqual(done.body.data.map((t) => t.id), ['TASK-002', 'TASK-099', 'TASK-098']);
      assert.ok(done.body.data.every((t) => t.completedAt));
      const search = await call('/maintenance/tasks?status=in_progress&q=cp-b01', { token: tech });
      assert.deepEqual(search.body.data.map((t) => t.id), ['TASK-004']);
      const bad = await call('/maintenance/tasks?status=done', { token: tech });
      assert.equal(bad.status, 400);
      assert.equal(bad.body.code, 'INVALID_TASK_FILTER');
      console.log('✅ Step 4: completed tab, search by equipment code, invalid filter -> 400');
    }

    console.log('\n🎉 ALL UI-17 MAINTENANCE BACKEND TESTS PASSED SUCCESSFULLY!');
  } finally {
    httpServer.close();
  }
}

runMaintenanceTests().catch((error) => {
  console.error('❌ Maintenance tests failed:', error);
  process.exit(1);
});
