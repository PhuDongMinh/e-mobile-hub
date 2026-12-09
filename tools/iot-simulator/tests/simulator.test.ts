import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { IotEvent } from '../src/events.ts';
import { buildRoute, pointAt } from '../src/geo.ts';
import { parseStartTrip } from '../src/http.ts';
import { cacheRoutes, createOsrmClient, OsrmError } from '../src/osrm.client.ts';
import { VehicleSimulator } from '../src/simulator.ts';

const A = { lat: 10.7721, lng: 106.6592 };
const B = { lat: 10.7821, lng: 106.6592 };
const route = () => buildRoute([[A.lng, A.lat], [B.lng, B.lat]], 100);
const input = {
  tripId: 'trip-1',
  vehicleId: 'vehicle-1',
  startHubId: 'hub-1',
  endHubId: 'hub-2',
  from: A,
  to: B,
  batterySoc: 80,
  maxRangeKm: 50,
};

function setup() {
  const sent: IotEvent[][] = [];
  let clock = 0;
  const simulator = new VehicleSimulator({
    fetchRoute: async () => route(),
    publish: async (events) => void sent.push(events),
    now: () => clock,
  });
  return { simulator, sent, setClock: (ms: number) => (clock = ms) };
}

test('pointAt interpolates along the route', () => {
  const r = route();
  assert.ok(Math.abs(r.distanceM - 1112) < 5);
  assert.ok(Math.abs(pointAt(r, r.distanceM / 2).lat - 10.7771) < 1e-6);
  assert.deepEqual(pointAt(r, -1), A);
  assert.deepEqual(pointAt(r, 1e9), B);
});

test('start publishes trip.started with the path, unlocks the vehicle, then a first telemetry at the start hub', async () => {
  const { simulator, sent } = setup();
  await simulator.start(input);

  assert.equal(sent.length, 1);
  const [started, unlock, first] = sent[0]!;
  assert.ok(started?.type === 'trip.started');
  assert.deepEqual(started.path, [[A.lat, A.lng], [B.lat, B.lng]]);
  assert.deepEqual(unlock, { type: 'vehicle.lock', tripId: 'trip-1', vehicleId: 'vehicle-1', at: started.at, isLocked: false });
  assert.ok(first?.type === 'vehicle.telemetry');
  assert.equal(first.lat, A.lat);
});

test('tick moves the vehicle, drains battery, then locks the vehicle and sends trip.arrived', async () => {
  const { simulator, sent, setClock } = setup();
  await simulator.start(input);

  setClock(50_000);
  assert.deepEqual(await simulator.tick(), { sent: 1, arrived: [] });
  const mid = sent[1]![0]!;
  assert.ok(mid.type === 'vehicle.telemetry');
  assert.ok(Math.abs(mid.lat - 10.7771) < 1e-6);
  assert.ok(Math.abs(mid.speedKmh - 40) < 0.5);
  assert.ok(Math.abs(mid.batterySoc - (80 - 0.556 * 2)) < 0.05);
  assert.ok(Math.abs(mid.progress - 0.5) < 1e-6);

  setClock(120_000);
  assert.deepEqual(await simulator.tick(), { sent: 3, arrived: ['trip-1'] });
  assert.deepEqual(sent[2]!.map((e) => e.type), ['vehicle.telemetry', 'vehicle.lock', 'trip.arrived']);
  const [last, lock] = sent[2]!;
  assert.ok(last?.type === 'vehicle.telemetry' && last.lat === B.lat && last.lng === B.lng);
  assert.ok(lock?.type === 'vehicle.lock' && lock.isLocked === true && lock.vehicleId === 'vehicle-1');
  assert.equal(simulator.list().length, 0);
  assert.deepEqual(await simulator.tick(), { sent: 0, arrived: [] });
});

test('a failed publish keeps the trip so the next tick retries', async () => {
  let fail = true;
  let clock = 0;
  const simulator = new VehicleSimulator({
    fetchRoute: async () => route(),
    publish: async () => {
      if (fail) throw new Error('down');
    },
    now: () => clock,
  });
  fail = false;
  await simulator.start(input);
  fail = true;
  clock = 120_000;
  await assert.rejects(simulator.tick(), /down/);
  assert.equal(simulator.list().length, 1);
  fail = false;
  assert.deepEqual((await simulator.tick()).arrived, ['trip-1']);
});

test('start rejects duplicate trips and is not registered when publishing fails', async () => {
  const { simulator } = setup();
  await simulator.start(input);
  await assert.rejects(simulator.start(input), /already simulated/);

  const broken = new VehicleSimulator({
    fetchRoute: async () => route(),
    publish: async () => {
      throw new Error('down');
    },
  });
  await assert.rejects(broken.start(input), /down/);
  assert.equal(broken.list().length, 0);
});

test('parseStartTrip validates the picked-up command', () => {
  assert.deepEqual(parseStartTrip(input), input);
  assert.equal(parseStartTrip({ ...input, tripId: '' }), 'tripId must be a non-empty string');
  assert.equal(parseStartTrip({ ...input, to: { lat: 1 } }), 'to must be { lat, lng }');
  assert.equal(parseStartTrip(null), 'tripId must be a non-empty string');
});

test('osrm client sends lng,lat and parses geojson', async () => {
  const urls: string[] = [];
  const fetchImpl = (async (url: string) => {
    urls.push(url);
    return new Response(
      JSON.stringify({ code: 'Ok', routes: [{ duration: 100, geometry: { coordinates: [[A.lng, A.lat], [B.lng, B.lat]] } }] }),
    );
  }) as unknown as typeof fetch;
  const r = await createOsrmClient({ baseUrl: 'http://osrm', minGapMs: 1, fetchImpl })(A, B);
  assert.equal(urls[0], `http://osrm/route/v1/driving/${A.lng},${A.lat};${B.lng},${B.lat}?overview=full&geometries=geojson`);
  assert.equal(r.durationS, 100);
});

test('osrm client surfaces NoRoute as OsrmError', async () => {
  const fetchImpl = (async () =>
    new Response(JSON.stringify({ code: 'NoRoute' }), { status: 400 })) as unknown as typeof fetch;
  await assert.rejects(createOsrmClient({ baseUrl: 'http://osrm', minGapMs: 1, fetchImpl })(A, B), OsrmError);
});

test('cacheRoutes fetches each direction once, even for simultaneous trips', async () => {
  let calls = 0;
  const fetchRoute = cacheRoutes(async () => {
    calls += 1;
    return route();
  });

  const [first, second] = await Promise.all([fetchRoute(A, B), fetchRoute({ ...A }, { ...B })]);
  assert.equal(first, second);
  await fetchRoute(A, B);
  assert.equal(calls, 1);

  await fetchRoute(B, A);
  assert.equal(calls, 2);
});

test('cacheRoutes does not remember a failed lookup', async () => {
  let calls = 0;
  const fetchRoute = cacheRoutes(async () => {
    calls += 1;
    if (calls === 1) throw new OsrmError('down');
    return route();
  });

  await assert.rejects(fetchRoute(A, B), OsrmError);
  assert.equal((await fetchRoute(A, B)).durationS, 100);
  assert.equal(calls, 2);
});

test('trips sharing a cached route move independently', async () => {
  let clock = 0;
  const simulator = new VehicleSimulator({
    fetchRoute: cacheRoutes(async () => route()),
    publish: async () => {},
    now: () => clock,
  });
  await simulator.start(input);
  clock = 50_000;
  await simulator.start({ ...input, tripId: 'trip-2', vehicleId: 'vehicle-2' });

  clock = 100_000;
  assert.deepEqual((await simulator.tick()).arrived, ['trip-1']);
  assert.deepEqual(simulator.list().map((trip) => trip.tripId), ['trip-2']);
  clock = 150_000;
  assert.deepEqual((await simulator.tick()).arrived, ['trip-2']);
});
