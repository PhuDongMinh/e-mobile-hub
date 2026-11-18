import assert from 'node:assert/strict';

process.env.JWT_SECRET ??= 'test-secret-for-incidents-flow';

const { createApp } = await import('../app.js');
const { state } = await import('../state/memory/state.js');

async function runIncidentTests() {
  const { httpServer } = createApp();
  await new Promise((resolve) => httpServer.listen(0, resolve));
  const baseUrl = `http://127.0.0.1:${httpServer.address().port}/api/v1`;
  console.log(`🚀 Running UI-10 / UI-14 Incidents BE Tests on ${baseUrl}...\n`);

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
    const student = await login('STUDENT');
    const sysop = await login('SYSTEM_OPERATOR');
    const vehicle = state.vehicles.find((v) => v.id === 'vehicle-1');

    {
      assert.equal((await call('/incidents')).status, 401);
      assert.equal((await call('/incidents', { token: student })).status, 403);
      assert.equal((await call('/incidents', { token: sysop, method: 'POST', body: {} })).status, 403);
      console.log('✅ Step 1: auth + role guards');
    }

    {
      const { status, body } = await call('/incidents', { token: student, method: 'POST', body: { targetType: 'VEHICLE', equipmentId: 'vehicle-1', issueType: 'Flat tyre', description: 'short' } });
      assert.equal(status, 400);
      assert.equal(body.errorCode ?? body.error?.code ?? body.code, 'INVALID_INCIDENT_INPUT');
      const missing = await call('/incidents', { token: student, method: 'POST', body: { targetType: 'VEHICLE', equipmentId: 'nope', issueType: 'Flat tyre', description: 'Front tyre is flat.' } });
      assert.equal(missing.status, 404);
      console.log('✅ Step 2: validation 400, unknown equipment 404');
    }

    let incidentId;
    {
      const { status, body } = await call('/incidents', {
        token: student,
        method: 'POST',
        body: { targetType: 'VEHICLE', equipmentId: 'vehicle-1', hubId: 'hub-3', issueType: 'Flat tyre', description: 'Front tyre is completely flat.', images: ['https://example.com/a.jpg'] },
      });
      assert.equal(status, 201);
      assert.equal(body.data.status, 'REPORTED');
      assert.equal(body.data.hubId, 'hub-1', 'hub comes from the equipment, not the client');
      assert.equal(body.data.targetCode, 'EB-2041');
      assert.match(body.data.code, /^INC-\d{4}-\d{4}$/);
      assert.equal(vehicle.status, 'MAINTENANCE');
      incidentId = body.data.id;

      const dup = await call('/incidents', { token: student, method: 'POST', body: { targetType: 'VEHICLE', equipmentId: 'vehicle-1', issueType: 'Other', description: 'Same bike again, still broken.' } });
      assert.equal(dup.status, 409);

      const mine = await call('/incidents/mine', { token: student });
      assert.equal(mine.body.data[0].id, incidentId);
      console.log('✅ Step 3: POST /incidents created', body.data.code, '-> vehicle locked, duplicate 409, /mine lists it');
    }

    {
      const { status, body } = await call('/incidents?tab=open', { token: sysop });
      assert.equal(status, 200);
      assert.ok(body.data.some((i) => i.id === incidentId));
      assert.ok(body.meta.counts.triage >= 1);
      assert.equal((await call('/incidents?tab=bad', { token: sysop })).status, 400);
      console.log('✅ Step 4: GET /incidents board', body.meta.counts);
    }

    {
      assert.equal((await call(`/incidents/${incidentId}/dispatch`, { token: sysop, method: 'PATCH', body: { teamId: 'TEAM-B' } })).status, 422);
      const { status, body } = await call(`/incidents/${incidentId}/classify`, { token: sysop, method: 'PATCH', body: { severity: 'HIGH' } });
      assert.equal(status, 200);
      assert.equal(body.data.status, 'INVESTIGATING');
      assert.equal(body.data.severity, 'HIGH');
      console.log('✅ Step 5: dispatch before classify -> 422, classify -> INVESTIGATING');
    }

    {
      assert.equal((await call(`/incidents/${incidentId}/dispatch`, { token: sysop, method: 'PATCH', body: { teamId: 'TEAM-X' } })).status, 404);
      const { status, body } = await call(`/incidents/${incidentId}/dispatch`, { token: sysop, method: 'PATCH', body: { teamId: 'TEAM-B', priority: 'now', note: 'Bring a spare tyre' } });
      assert.equal(status, 200);
      assert.equal(body.data.status, 'ASSIGNED');
      assert.equal(body.data.task.status, 'ASSIGNED');
      assert.equal(body.data.task.teamName, 'Field Maintenance B');
      assert.equal(body.data.task.technicianId, 'user-maintenance-1');
      assert.equal((await call(`/incidents/${incidentId}/dismiss`, { token: sysop, method: 'PATCH', body: {} })).status, 422);
      console.log('✅ Step 6: dispatch -> ASSIGNED with task', body.data.task.id);
    }

    {
      const created = await call('/incidents', { token: student, method: 'POST', body: { targetType: 'PARKING_SPACE', equipmentId: 'parking-1', issueType: 'Bay blocked', description: 'A car is parked across the bay.' } });
      assert.equal(created.status, 201);
      const space = state.parkingSpaces.find((p) => p.id === 'parking-1');
      assert.equal(space.status, 'MAINTENANCE');
      const { status, body } = await call(`/incidents/${created.body.data.code}/dismiss`, { token: sysop, method: 'PATCH', body: { reason: 'Duplicate report' } });
      assert.equal(status, 200);
      assert.equal(body.data.status, 'REJECTED');
      assert.equal(space.status, 'AVAILABLE');
      const done = await call('/incidents?tab=done', { token: sysop });
      assert.ok(done.body.data.some((i) => i.id === created.body.data.id));
      console.log('✅ Step 7: dismiss -> REJECTED, parking bay released, shows in done tab');
    }

    console.log('\n🎉 All UI-10 / UI-14 incident tests passed');
  } finally {
    httpServer.close();
  }
}

runIncidentTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
