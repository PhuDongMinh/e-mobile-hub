import assert from 'node:assert/strict';
import { createApp } from '../app.js';

async function runUi03Tests() {
  const { httpServer } = createApp();

  await new Promise((resolve) => httpServer.listen(0, resolve));
  const address = httpServer.address();
  const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

  console.log(`🚀 Running UI-03 Search Vehicle & Hub BE Tests on ${baseUrl}...\n`);

  try {
    // 1. Default entering UI03: GET /api/v1/hubs?service=ride
    {
      const res = await fetch(`${baseUrl}/hubs?service=ride`);
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.ok(Array.isArray(body.data.hubs), 'data.hubs should be an array');
      assert.equal(body.data.hubs.length, 3);
      const firstHub = body.data.hubs[0];
      assert.ok(firstHub.resources?.vehicles, 'hub should include resources.vehicles breakdown');
      console.log('✅ Step 1: GET /api/v1/hubs?service=ride passed', {
        hubCount: body.data.hubs.length,
        sampleHub: firstHub.name,
        vehicles: firstHub.resources.vehicles,
      });
    }

    // 2. Ride search with coordinates (POST & GET): /api/v1/hubs?service=ride&lat=10.7721&lng=106.6578
    {
      const res = await fetch(`${baseUrl}/hubs?service=ride`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          latitude: 10.7721,
          longitude: 106.6578,
        }),
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.data.hubs[0].id, 'hub-1');
      assert.equal(body.data.hubs[0].distance, 0);
      assert.ok(body.data.hubs[1].distance > 0);
      console.log('✅ Step 2: POST /api/v1/hubs?service=ride with coordinates sorted nearest first passed', {
        nearest: body.data.hubs[0].name,
        distanceM: body.data.hubs[0].distance,
      });
    }

    // 3. Park search (POST /api/v1/hubs?service=parking&search=campus-core-hub&startTime=...&endTime=...)
    {
      const url = `${baseUrl}/hubs?service=parking&search=campus-core-hub&startTime=2026-10-04T09:30:00&endTime=2026-10-04T11:30:00`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.data.hubs.length, 1);
      assert.equal(body.data.hubs[0].name, 'Campus Core Hub');
      assert.equal(body.data.hubs[0].parking.availSpace, 3);
      assert.equal(body.data.hubs[0].parking.occupiedSpace, 2);
      assert.equal(body.meta.startTime, '2026-10-04T09:30:00');
      assert.equal(body.meta.endTime, '2026-10-04T11:30:00');
      console.log('✅ Step 3: POST /api/v1/hubs?service=parking&search=campus-core-hub passed', {
        hub: body.data.hubs[0].name,
        parking: body.data.hubs[0].parking,
        meta: body.meta,
      });
    }

    // 4. Charge search (POST /api/v1/hubs?service=charging&search=dorm)
    {
      const res = await fetch(`${baseUrl}/hubs?service=charging&search=dorm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.data.hubs.length, 1);
      assert.equal(body.data.hubs[0].name, 'Dorm B Hub');
      assert.equal(body.data.hubs[0].charging.availablePorts, 1);
      assert.equal(body.data.hubs[0].charging.powerKw, 22);
      assert.equal(body.data.hubs[0].charging.status, 'available');
      console.log('✅ Step 4: POST /api/v1/hubs?service=charging&search=dorm passed', {
        hub: body.data.hubs[0].name,
        charging: body.data.hubs[0].charging,
      });
    }

    // 5. HubInformation - Vehicles tab: GET /api/v1/hubs/hub_001/vehicles (and /hub-1/vehicles)
    {
      const res = await fetch(`${baseUrl}/hubs/hub_001/vehicles`);
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.ok(Array.isArray(body.data.vehicles));
      assert.ok(body.data.vehicles.length >= 2);
      assert.ok(body.data.vehicles[0].battery >= body.data.vehicles[1].battery);
      console.log('✅ Step 5: GET /api/v1/hubs/hub_001/vehicles passed', {
        count: body.data.vehicles.length,
        topVehicle: body.data.vehicles[0],
      });
    }

    // 6. HubInformation - Parking tab: GET /api/v1/hubs/reserve/hub-1/parking & /api/v1/hubs/hub-1/parking
    {
      const res = await fetch(`${baseUrl}/hubs/reserve/hub-1/parking`);
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.ok(Array.isArray(body.data.slots));
      assert.equal(body.data.slots.length, 3);
      console.log('✅ Step 6: GET /api/v1/hubs/reserve/hub-1/parking passed', {
        slotCount: body.data.slots.length,
        firstSlot: body.data.slots[0],
      });
    }

    // 7. HubInformation - Charging tab: GET /api/v1/hubs/hub-1/charging
    {
      const res = await fetch(`${baseUrl}/hubs/hub-1/charging`);
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.ok(Array.isArray(body.slots));
      assert.equal(body.slots.length, 2);
      console.log('✅ Step 7: GET /api/v1/hubs/hub-1/charging passed', {
        slotCount: body.slots.length,
        firstSlot: body.slots[0],
      });
    }

    // 8. Error handling check (404 Hub not found & 400 Invalid service)
    {
      const res404 = await fetch(`${baseUrl}/hubs/non-existent-hub/vehicles`);
      assert.equal(res404.status, 404);
      const res400 = await fetch(`${baseUrl}/hubs?service=invalid_mode`);
      assert.equal(res400.status, 400);
      console.log('✅ Step 8: Error handling (404 HUB_NOT_FOUND & 400 INVALID_SERVICE_TYPE) passed');
    }

    console.log('\n🎉 ALL UI-03 BACKEND TESTS PASSED SUCCESSFULLY!');
  } finally {
    httpServer.close();
  }
}

runUi03Tests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
