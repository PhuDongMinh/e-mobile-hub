import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import { eventBus } from '../core/events/EventBus.js';
import type { PickedUpCommand } from '../modules/tracking/iot.client.js';
import { createIotSimulatorClient } from '../modules/tracking/iot.client.js';
import { registerTrackingListener } from '../modules/tracking/tracking.listener.js';
import { TrackingController } from '../modules/tracking/tracking.controller.js';
import type { TelemetryRow, TrackingRepository } from '../modules/tracking/tracking.repository.js';
import { TrackingService } from '../modules/tracking/tracking.service.js';

const A = { lat: 10.7721, lng: 106.6592 };
const B = { lat: 10.7821, lng: 106.6592 };
const at = '2026-11-24T10:00:00.000Z';

function fakeRepo(): TrackingRepository & {
  rows: TelemetryRow[];
  locks: { vehicleId: string; isLocked: boolean }[];
} {
  const rows: TelemetryRow[] = [];
  const locks: { vehicleId: string; isLocked: boolean }[] = [];
  const hubs: Record<string, typeof A> = { 'hub-1': A, 'hub-2': B };
  return {
    rows,
    locks,
    getVehicle: async (id) => (id === 'vehicle-1' ? { batterySoc: 80, maxRangeKm: 50 } : null),
    getHubLocation: async (id) => hubs[id] ?? null,
    insertTelemetry: async (r) => void rows.push(...r),
    setVehicleLock: async (vehicleId, isLocked) => void locks.push({ vehicleId, isLocked }),
  };
}

function setup() {
  const repo = fakeRepo();
  const commands: PickedUpCommand[] = [];
  const service = new TrackingService({ repo, iot: { pickedUp: async (c) => void commands.push(c) } });
  return { repo, commands, service };
}

const input = { tripId: 'trip-1', vehicleId: 'vehicle-1', startHubId: 'hub-1', endHubId: 'hub-2' };
const started = {
  type: 'trip.started', tripId: 'trip-1', vehicleId: 'vehicle-1', at,
  startHubId: 'hub-1', endHubId: 'hub-2', distanceM: 1112, durationS: 100,
  path: [[A.lat, A.lng], [B.lat, B.lng]],
};
const telemetry = (lat: number, progress: number) => ({
  type: 'vehicle.telemetry', tripId: 'trip-1', vehicleId: 'vehicle-1', at,
  lat, lng: A.lng, speedKmh: 40, batterySoc: 79, progress,
});

test('dispatch sends a picked-up command with hub coordinates and battery to the iot-simulator', async () => {
  const { commands, service } = setup();
  await service.dispatch(input);
  assert.deepEqual(commands, [{ ...input, from: A, to: B, batterySoc: 80, maxRangeKm: 50 }]);

  await assert.rejects(service.dispatch({ ...input, vehicleId: 'nope' }), /vehicle nope not found/);
  await assert.rejects(service.dispatch({ ...input, endHubId: 'hub-x' }), /hub hub-x not found/);
});

test('ingest tracks a trip from trip.started to trip.arrived and stores telemetry rows', async () => {
  const { repo, service } = setup();

  assert.deepEqual(await service.ingest([started, telemetry(10.7771, 0.5)]), { accepted: 2, rejected: 0 });
  const [trip] = service.list();
  assert.equal(trip!.tripId, 'trip-1');
  assert.deepEqual(trip!.position, { lat: 10.7771, lng: A.lng });
  assert.equal(trip!.progress, 0.5);
  assert.equal(trip!.distanceM, 1112);
  assert.deepEqual(service.getPath('trip-1'), started.path);
  assert.equal(repo.rows.length, 1);
  assert.equal(repo.rows[0]!.timestamp.toISOString(), at);

  await service.ingest([telemetry(B.lat, 1), { type: 'trip.arrived', tripId: 'trip-1', vehicleId: 'vehicle-1', at }]);
  assert.equal(service.list().length, 0);
  assert.equal(service.getPath('trip-1'), null);
  assert.equal(repo.rows.length, 2);
});

test('getStatus goes PENDING → MOVING → ARRIVED so the student agent knows when it may return', async () => {
  const { service } = setup();
  assert.deepEqual(service.getStatus('trip-1'), { tripId: 'trip-1', state: 'PENDING', progress: 0, arrivedAt: null });

  await service.ingest([started, telemetry(10.7771, 0.5)]);
  assert.deepEqual(service.getStatus('trip-1'), { tripId: 'trip-1', state: 'MOVING', progress: 0.5, arrivedAt: null });

  await service.ingest([{ type: 'trip.arrived', tripId: 'trip-1', vehicleId: 'vehicle-1', at }]);
  assert.deepEqual(service.getStatus('trip-1'), { tripId: 'trip-1', state: 'ARRIVED', progress: 1, arrivedAt: at });
});

test('peer: events ingested by one backend update the other backend in memory without a second DB write', async () => {
  const peerRepo = fakeRepo();
  const peer = new TrackingService({ repo: peerRepo, iot: { pickedUp: async () => {} }, publish: () => {} });
  const repo = fakeRepo();
  const service = new TrackingService({
    repo,
    iot: { pickedUp: async () => {} },
    publish: (events) => peer.applyPeerEvents(events),
  });

  await service.ingest([started, telemetry(10.7771, 0.5)]);
  assert.deepEqual(peer.getStatus('trip-1'), { tripId: 'trip-1', state: 'MOVING', progress: 0.5, arrivedAt: null });

  await service.ingest([{ type: 'trip.arrived', tripId: 'trip-1', vehicleId: 'vehicle-1', at }]);
  assert.deepEqual(peer.getStatus('trip-1'), { tripId: 'trip-1', state: 'ARRIVED', progress: 1, arrivedAt: at });
  assert.equal(repo.rows.length, 1);
  assert.equal(peerRepo.rows.length, 0);

  peer.applyPeerEvents('not-an-array');
});

test('ingest rejects malformed events but keeps the valid ones', async () => {
  const { repo, service } = setup();
  const result = await service.ingest([
    null,
    { type: 'vehicle.telemetry', tripId: 'trip-1', vehicleId: 'vehicle-1', at: 'not-a-date', lat: 1, lng: 1 },
    { ...telemetry(1, 0), lat: 'x' },
    { ...telemetry(1, 0), type: 'unknown' },
    telemetry(10.775, 0.3),
  ]);
  assert.deepEqual(result, { accepted: 1, rejected: 4 });
  assert.equal(repo.rows.length, 1);
});

const lock = (isLocked: unknown) => ({ type: 'vehicle.lock', tripId: 'trip-1', vehicleId: 'vehicle-1', at, isLocked });

test('ingest applies vehicle.lock events in order and rejects malformed ones', async () => {
  const { repo, service } = setup();
  const result = await service.ingest([
    lock(false),
    lock('yes'),
    { ...lock(true), vehicleId: '' },
    { type: 'vehicle.lock', tripId: 'trip-1', vehicleId: 'vehicle-1', at },
    lock(true),
  ]);
  assert.deepEqual(result, { accepted: 2, rejected: 3 });
  assert.deepEqual(repo.locks, [
    { vehicleId: 'vehicle-1', isLocked: false },
    { vehicleId: 'vehicle-1', isLocked: true },
  ]);
});

test('ARRIVED becomes visible only after the batch telemetry and lock state are persisted', async () => {
  const repo = fakeRepo();
  let releaseInsert!: () => void;
  let releaseLock!: () => void;
  const insertGate = new Promise<void>((resolve) => (releaseInsert = resolve));
  const lockGate = new Promise<void>((resolve) => (releaseLock = resolve));
  const service = new TrackingService({
    repo: {
      ...repo,
      insertTelemetry: async (r) => {
        await insertGate;
        repo.rows.push(...r);
      },
      setVehicleLock: async (vehicleId, isLocked) => {
        await lockGate;
        repo.locks.push({ vehicleId, isLocked });
      },
    },
    iot: { pickedUp: async () => {} },
  });

  const pending = service.ingest([
    telemetry(B.lat, 1),
    lock(true),
    { type: 'trip.arrived', tripId: 'trip-1', vehicleId: 'vehicle-1', at },
  ]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.notEqual(service.getStatus('trip-1').state, 'ARRIVED');

  releaseInsert();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(repo.rows.length, 1);
  assert.notEqual(service.getStatus('trip-1').state, 'ARRIVED', 'lock not persisted yet');

  releaseLock();
  assert.deepEqual(await pending, { accepted: 3, rejected: 0 });
  assert.deepEqual(repo.locks, [{ vehicleId: 'vehicle-1', isLocked: true }]);
  assert.equal(service.getStatus('trip-1').state, 'ARRIVED');
});

test('ARRIVED is not recorded when persisting the batch fails (fake-azure retries the batch)', async () => {
  const repo = fakeRepo();
  const service = new TrackingService({
    repo: { ...repo, insertTelemetry: async () => { throw new Error('db down'); } },
    iot: { pickedUp: async () => {} },
  });
  await assert.rejects(
    service.ingest([telemetry(B.lat, 1), { type: 'trip.arrived', tripId: 'trip-1', vehicleId: 'vehicle-1', at }]),
    /db down/
  );
  assert.equal(service.getStatus('trip-1').state, 'PENDING');
});

test('ingest endpoint requires the ingest key', async () => {
  const { service } = setup();
  const controller = new TrackingController(service, 'secret');
  const call = async (headers: Record<string, string>, body: unknown) => {
    let status = 0;
    let json: unknown;
    const res = { status: (s: number) => ((status = s), res), json: (j: unknown) => ((json = j), res) };
    await controller.ingest({ headers, body } as any, res as any, (err) => assert.fail(String(err)));
    return { status, json };
  };

  assert.equal((await call({}, { events: [] })).status, 401);
  assert.equal((await call({ 'x-ingest-key': 'wrong' }, { events: [] })).status, 401);
  assert.equal((await call({ 'x-ingest-key': 'secret' }, {})).status, 400);
  const ok = await call({ 'x-ingest-key': 'secret' }, { events: [started] });
  assert.equal(ok.status, 200);
  assert.deepEqual((ok.json as any).data, { accepted: 1, rejected: 0 });
});

test('iot client posts the command and surfaces simulator errors', async () => {
  const calls: { url: string; body: unknown }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return calls.length === 1
      ? new Response('{}', { status: 201 })
      : new Response(JSON.stringify({ error: 'trip trip-1 is already simulated' }), { status: 409 });
  }) as unknown as typeof fetch;
  const client = createIotSimulatorClient('http://iot', fetchImpl);
  const command = { ...input, from: A, to: B, batterySoc: 80, maxRangeKm: 50 };

  await client.pickedUp(command);
  assert.deepEqual(calls[0], { url: 'http://iot/trips', body: command });
  await assert.rejects(client.pickedUp(command), /409: trip trip-1 is already simulated/);
});

test('listener dispatches when vehicle.service emits TRIP_STARTED', async () => {
  const { commands, service } = setup();
  const off = registerTrackingListener(service);
  try {
    eventBus.emit(SOCKET_EVENTS.TRIP_STARTED, {
      hubId: 'hub-1',
      payload: { trip: { id: 'trip-9', vehicleId: 'vehicle-1', startHubId: 'hub-1', endHubId: 'hub-2' } },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(commands.length, 1);
    assert.equal(commands[0]!.tripId, 'trip-9');
  } finally {
    off();
  }
});
