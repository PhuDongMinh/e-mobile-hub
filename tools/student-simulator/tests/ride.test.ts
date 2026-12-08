import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { categories, parseRideConfig, type Category } from '../src/journeys/ride-config.ts';

const workspace = fileURLToPath(new URL('../', import.meta.url));
const base = JSON.parse(await readFile(new URL('../config/ride.json', import.meta.url), 'utf8'));
const accounts = [1, 2].map((index) => ({ id: 'user-sim-student-000' + index, email: 'sim.student000' + index + '@hcmut.edu.vn' }));
const secret = 'fixture-private-password';

test('ride config rejects unsafe speeds, probabilities, weights and unknown fields', () => {
  for (const value of [{ speedKmh: { E_BIKE: 0 } }, { cancelProbability: 2 },
    { thinkTimeSeconds: [3, 1] }, { pickupHubWeights: { h: -1 } },
    { returnAttempts: 0 }, { arrivalPollSeconds: 0 }, { teleport: true }, { constructor: 'invalid' }]) assert.throws(() => parseRideConfig(value));
  assert.equal(parseRideConfig(undefined).speedKmh.E_BIKE, 15);
});

async function run(mode: string, ride: Record<string, unknown> = {}, category: Category = 'E_BIKE') {
  const dir = await mkdtemp(join(tmpdir(), 'emh ride-'));
  const histories: Record<string, any> = {};
  const trips: Record<string, any> = {};
  const writes: { operation: string; body: any; user: string }[] = [];
  let state = 'AVAILABLE';
  let vehicleHub: string | null = 'a';
  let vehicleSpace: string | null = 'source-slot';
  let returning = 0;
  let arrivalPolls = 0;
  let lastArrival = 'PENDING';
  let reserveGate: (() => void) | undefined;
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += String(chunk);
    const url = new URL(req.url!, 'http://localhost');
    const user = req.headers.authorization?.replace('Bearer private-token-', '') ?? '';
    const respond = (data: unknown, status = 200, code = 'FIXTURE_ERROR') => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: status < 300, data, code, message: secret }));
    };
    const page = (items: unknown[]) => ({ items, pagination: { page: Number(url.searchParams.get('page')), hasNextPage: false } });
    const vehicle = () => ({ id: 'v', code: 'EV-1', category, status: state,
      currentHubId: vehicleHub, currentParkingSpaceId: vehicleSpace,
      tripEstimate: { destinationHubId: 'b', estimatedDistanceKm: mode === 'budget' ? 1 : 0.00001, isBatterySufficient: true } });
    const hold = histories[user];
    const trip = trips[user];
    const summary = () => ({ tripId: trip.tripId, vehicle: { id: 'v' }, status: trip.status, returnHub: { id: 'b' } });
    if (url.pathname.endsWith('/auth/login')) {
      const input = JSON.parse(body);
      assert.equal(input.password, secret);
      const account = accounts.find((row) => row.email === input.email)!;
      respond({ token: 'private-token-' + account.id, user: { ...account, role: 'STUDENT' } }); return;
    }
    if (!accounts.some((row) => row.id === user)) { respond(null, 403); return; }
    if (req.method !== 'GET') {
      const operation = url.pathname.endsWith('/cancel') ? 'cancel' : url.pathname.endsWith('/return') ? 'return' :
        url.pathname.endsWith('/pickup') ? 'pickup' : 'reserve';
      const input = body ? JSON.parse(body) : {};
      writes.push({ operation, body: input, user });
      if (mode === operation + '-unknown') {
        setTimeout(() => respond(null, 503), 150); return;
      }
      if (operation === 'reserve') {
        if (mode === 'contention' && writes.filter((row) => row.operation === 'reserve').length === 1) {
          await new Promise<void>((resolve) => { reserveGate = resolve; });
        } else reserveGate?.();
        if (mode === 'unknown-conflict') { respond(null, 409, 'UNEXPECTED_CONFLICT'); return; }
        if (mode === 'conflict' || state !== 'AVAILABLE') { respond(null, 409, 'VEHICLE_NOT_AVAILABLE'); return; }
        histories[user] = { id: 'hold-' + user, reservationId: 'hold-' + user, userId: user,
          vehicle: { id: 'v', code: 'EV-1' }, pickupHub: { id: 'a' }, destinationHub: { id: 'b' },
          status: 'CONFIRMED', heldUntil: new Date(Date.now() + 900000).toISOString(), createdAt: new Date().toISOString() };
        state = 'RESERVED';
      }
      if (operation === 'cancel') { hold.status = 'CANCELLED'; state = mode === 'cancel-leak' ? 'RESERVED' : 'AVAILABLE'; }
      if (operation === 'pickup') {
        if (mode === 'pickup-low-battery') { respond(null, 400, 'VEHICLE_LOW_BATTERY'); return; }
        hold.status = 'CHECKED_IN'; state = 'IN_USE'; vehicleHub = null; vehicleSpace = null;
        trips[user] = { tripId: 'trip-' + user, status: 'ONGOING', vehicle: { id: 'v' },
          pickupHub: { id: 'a' }, destinationHub: { id: 'b' }, startedAt: Date.now() };
      }
      if (operation === 'return') {
        if (lastArrival !== 'ARRIVED') { respond(null, 409, 'RETURNED_BEFORE_ARRIVAL'); return; }
        returning += 1;
        if (mode === 'return-race' && returning === 1) { respond(null, 409, 'NO_PARKING_AVAILABLE'); return; }
        trips[user].status = 'COMPLETED'; hold.status = 'COMPLETED';
        state = mode === 'return-leak' ? 'IN_USE' : 'AVAILABLE';
        vehicleHub = mode === 'wrong-return-hub' ? 'a' : 'b'; vehicleSpace = 'dest-slot';
      }
      const output = () => {
        if (operation === 'reserve') respond(histories[user]);
        if (operation === 'cancel') respond({ reservationId: hold.reservationId, vehicleId: 'v', status: 'CANCELLED' });
        if (operation === 'pickup') respond({ reservationId: hold.reservationId, tripId: trips[user].tripId,
          mode: 'reservedPickup', reservationStatus: 'CHECKED_IN', vehicle: { id: 'v' },
          pickupHub: { id: 'a' }, destinationHub: { id: 'b' } });
        if (operation === 'return') respond(summary());
      };
      if (mode === operation + '-timeout') setTimeout(output, 150);
      else if (mode === operation + '-malformed') respond({ broken: true });
      else output();
      return;
    }
    if (url.pathname.endsWith('/auth/me')) { respond({ ...accounts.find((row) => row.id === user), role: 'STUDENT' }); return; }
    if (url.pathname.endsWith('/hubs')) {
      respond([{ id: 'a', name: 'Origin', status: 'ACTIVE' }, { id: 'b', name: 'Destination', status: 'ACTIVE' }]); return;
    }
    if (/\/hubs\/[^/]+\/vehicles$/.test(url.pathname)) {
      assert.equal(url.searchParams.has('category'), false);
      assert.equal(url.searchParams.has('limit'), false);
      const otherCategory = category === 'E_MOTORCYCLE' ? 'E_BIKE' : 'E_MOTORCYCLE';
      const others = Array.from({length: 35}, (_, index) => ({...vehicle(), id: 'other-' + index,
        code: 'OTHER-' + index, category: otherCategory}));
      respond({hub: {id: 'a'}, vehicles: mode === 'empty' ? [] : mode === 'other-categories-only' ? others :
        mode === 'mixed-categories' ? [...others, vehicle()] : [vehicle()]}); return;
    }
    if (url.pathname.endsWith('/vehicles/v')) { respond(vehicle()); return; }
    if (url.pathname.endsWith('/vehicles/reservations')) {
      const active = hold && ['CONFIRMED', 'CHECKED_IN'].includes(hold.status);
      const rows = hold && (url.searchParams.get('status') === 'all' || active) ? [hold] : [];
      respond(page(rows)); return;
    }
    if (/\/vehicles\/reservations\/[^/]+$/.test(url.pathname)) { respond(hold); return; }
    if (url.pathname.endsWith('/trips/active')) {
      respond(mode === 'busy' ? { tripId: 'old-trip', status: 'ONGOING', vehicle: { id: 'old-vehicle' } } :
        trip?.status === 'ONGOING' ? trip : null); return;
    }
    if (/\/tracking\/trips\/[^/]+\/status$/.test(url.pathname)) {
      arrivalPolls += 1;
      lastArrival = mode === 'never-arrives' || arrivalPolls < 3 ? (arrivalPolls < 2 ? 'PENDING' : 'MOVING') : 'ARRIVED';
      respond({ tripId: trip.tripId, state: lastArrival, progress: lastArrival === 'ARRIVED' ? 1 : 0.5,
        arrivedAt: null }); return;
    }
    if (url.pathname.endsWith('/return-checks')) {
      const full = mode === 'full';
      const position = mode !== 'no-position';
      const zone = position && mode !== 'out-of-zone';
      const locked = mode !== 'unlocked';
      respond({ returnHubId: 'b', isReadyToReturn: !full && zone && locked, isParkingSpaceAvailable: !full,
        isWithinReturnZone: zone, isPositionAvailable: position, distanceToHubM: position ? (zone ? 8 : 450) : null,
        returnZoneRadiusM: 200, isVehicleLocked: locked, assignedParkingSpaceId: full ? null : 'dest-slot' }); return;
    }
    if (/\/trips\/[^/]+$/.test(url.pathname)) { respond(summary()); return; }
    if (url.pathname.endsWith('/parking/slots')) {
      respond([{ id: 'dest-slot', hubId: 'b', allowedVehicleType: mode === 'wrong-slot' ? 'E_MOPED' : category,
        allocationType: 'SHARED_ONLY', status: vehicleSpace === 'dest-slot' ? 'OCCUPIED' : 'AVAILABLE' }]); return;
    }
    if (url.pathname.endsWith('/parking/reservations') || url.pathname.endsWith('/charging/reservations')) {
      respond(page([])); return;
    }
    respond(null, 404);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No fixture port');
  await writeFile(join(dir, 'accounts.json'), JSON.stringify({ version: 1, accounts }));
  const students = mode === 'contention' ? 2 : 1;
  await writeFile(join(dir, 'config.json'), JSON.stringify({ ...base, students, maxDuration: '4s', gracefulStop: '0s',
    baseUrl: 'http://127.0.0.1:' + address.port + '/api/v1', accountsFile: 'accounts.json',
    requestTimeout: '50ms', readRetries: 0, ride: {
      thinkTimeSeconds: [0, 0], cancelProbability: 0, selectionAttempts: 1,
      returnAttempts: 2, reconcileAttempts: 2, reconcileDelaySeconds: 0.01, arrivalPollSeconds: 0.05,
      pickupHubWeights: { a: 1 }, destinationHubWeights: { b: 1 }, ...ride,
      vehicleCategoryWeights: Object.fromEntries(categories.map((key) => [key, Number(key === category)])),
    } }));
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('SIM_') || key.startsWith('K6_')) delete env[key];
  Object.assign(env, { SIM_CONFIG: join(dir, 'config.json'), STUDENT_SIMULATOR_PASSWORD: secret, K6_NO_USAGE_REPORT: 'true' });
  try {
    const result = await new Promise<{ code: number | null; output: string }>((resolve, reject) => {
      const child = spawn('k6', ['run', '--quiet', '--no-color', '--log-format=raw', '--address=',
        '--summary-export', join(dir, 'summary.json'), 'scenarios/ride.ts'], { cwd: workspace, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('ride fixture timed out')); }, 10000);
      child.stdout.on('data', (chunk) => { output += String(chunk); });
      child.stderr.on('data', (chunk) => { output += String(chunk); });
      child.on('error', (error) => { clearTimeout(timer); reject(error); });
      child.on('close', (code) => { clearTimeout(timer); resolve({ code, output }); });
    });
    assert.ok(!result.output.includes(secret) && !result.output.includes('private-token-'));
    const metrics = JSON.parse(await readFile(join(dir, 'summary.json'), 'utf8')).metrics;
    return { ...result, writes, histories, trips, state, vehicleSpace, arrivalPolls,
      count: (name: string): number => metrics[name]?.values?.count ?? metrics[name]?.count ?? 0 };
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
}

test('ride: complete journey verifies persisted trip, hold and compatible parking without sending battery/GPS', async () => {
  const result = await run('complete');
  assert.equal(result.code, 0, result.output);
  assert.equal(result.count('ride_outcomes{outcome:completed}'), 1);
  assert.deepEqual(result.writes.map((row) => row.operation), ['reserve', 'pickup', 'return']);
  assert.equal(result.vehicleSpace, 'dest-slot');
  assert.equal(Object.values(result.trips)[0].status, 'COMPLETED');
  assert.ok(result.writes.every((row) => !('endBatterySoc' in row.body) && !('latitude' in row.body)));
});

test('ride: all three categories can reserve, pick up and return to a matching bay', async () => {
  for (const category of categories) {
    const result = await run('complete', {}, category);
    assert.equal(result.code, 0, result.output);
    assert.deepEqual(result.writes.map((row) => row.operation), ['reserve', 'pickup', 'return']);
    assert.equal(result.count('ride_outcomes{outcome:completed,vehicle_category:' + category + '}'), 1);
    assert.match(result.output, new RegExp('"vehicleCategory":"' + category + '"'));
  }
});

test('ride: filters a mixed backend list before the local candidate limit for every category', async () => {
  for (const category of categories) {
    const result = await run('mixed-categories', {vehicleLimit: 1}, category);
    assert.equal(result.code, 0, result.output);
    assert.deepEqual(result.writes.map((row) => row.operation), ['reserve', 'pickup', 'return']);
    assert.equal(result.count('ride_outcomes{outcome:completed,vehicle_category:' + category + '}'), 1);
  }
});

test('ride: other categories in the backend list are valid but do not satisfy the requested category', async () => {
  const result = await run('other-categories-only');
  assert.equal(result.code, 0, result.output);
  assert.deepEqual(result.writes, []);
  assert.equal(result.count('ride_outcomes{outcome:no_vehicle}'), 1);
});
test('ride: cancellation verifies hold released without pickup/trip', async () => {
  const result = await run('complete', { cancelProbability: 1 });
  assert.equal(result.code, 0, result.output);
  assert.equal(result.count('ride_outcomes{outcome:cancelled}'), 1);
  assert.deepEqual(result.writes.map((row) => row.operation), ['reserve', 'cancel']);
  assert.equal(result.state, 'AVAILABLE');
  assert.equal(Object.keys(result.trips).length, 0);
});
for (const operation of ['reserve', 'pickup', 'return', 'cancel']) {
  for (const failure of ['timeout', 'malformed']) {
    test('ride: reconciles committed ' + operation + ' after ' + failure + ', dispatches write once', async () => {
      const result = await run(operation + '-' + failure, { cancelProbability: operation === 'cancel' ? 1 : 0 });
      assert.equal(result.code, 0, result.output);
      assert.equal(result.writes.filter((row) => row.operation === operation).length, 1);
      assert.equal(result.count('rides_uncertain'), 0);
    });
  }
  test('ride: unproven ' + operation + ' is uncertain, not retried or followed by another write', async () => {
    const result = await run(operation + '-unknown', { cancelProbability: operation === 'cancel' ? 1 : 0 });
    assert.notEqual(result.code, 0, result.output);
    assert.equal(result.count('rides_uncertain'), 1);
    assert.equal(result.writes.filter((row) => row.operation === operation).length, 1);
    assert.equal(result.writes.at(-1)?.operation, operation);
  });
}
for (const [mode, outcome] of [
  ['empty', 'no_vehicle'], ['busy', 'skipped_busy'], ['budget', 'insufficient_time'], ['conflict', 'rejected'],
] as const) {
  test('ride: ' + mode + ' is classified and does not allocate unexpected resources', async () => {
    const result = await run(mode);
    assert.equal(result.code, 0, result.output);
    assert.equal(result.count('ride_outcomes{outcome:' + outcome + '}'), 1);
    assert.equal(result.writes.length, mode === 'conflict' ? 1 : 0);
  });
}
test('ride: unknown 409 is a failure, not an accepted business rejection', async () => {
  const result = await run('unknown-conflict');
  assert.notEqual(result.code, 0);
  assert.equal(result.count('rides_failed'), 1);
});
test('ride: full hub keeps trip identified and reports unfinished; never teleports to a different hub', async () => {
  const result = await run('full');
  assert.notEqual(result.code, 0);
  assert.equal(result.count('rides_unfinished'), 1);
  assert.match(result.output, /"tripId":"trip-user-sim-student-0001"/);
  assert.equal(result.writes.filter((row) => row.operation === 'return').length, 0);
});
for (const mode of ['out-of-zone', 'no-position', 'unlocked']) {
  test('ride: ' + mode + ' return check blocks the return without a return write', async () => {
    const result = await run(mode);
    assert.notEqual(result.code, 0);
    assert.equal(result.count('rides_unfinished'), 1);
    assert.match(result.output, /RETURN_CONDITIONS_NOT_MET/);
    assert.equal(result.writes.filter((row) => row.operation === 'return').length, 0);
  });
}
test('ride: waits for the IoT simulator to report arrival before returning', async () => {
  const result = await run('complete');
  assert.equal(result.code, 0, result.output);
  assert.equal(result.arrivalPolls, 3);
  assert.match(result.output, /"stage":"arrived"/);
});
test('ride: never returns when the IoT simulator does not report arrival', async () => {
  const result = await run('never-arrives');
  assert.notEqual(result.code, 0);
  assert.equal(result.count('rides_unfinished'), 1);
  assert.match(result.output, /ARRIVAL_NOT_REPORTED/);
  assert.equal(result.writes.filter((row) => row.operation === 'return').length, 0);
});
test('ride: explicit return race obtains fresh checks before a second attempt', async () => {
  const result = await run('return-race');
  assert.equal(result.code, 0, result.output);
  assert.equal(result.writes.filter((row) => row.operation === 'return').length, 2);
});
test('ride: incompatible parking is rejected before return write', async () => {
  const result = await run('wrong-slot');
  assert.notEqual(result.code, 0);
  assert.match(result.output, /INCOMPATIBLE_RETURN_SPACE/);
  assert.equal(result.writes.filter((row) => row.operation === 'return').length, 0);
});
test('ride: two students contest one vehicle; only winner picks up and completes', async () => {
  const result = await run('contention');
  assert.equal(result.code, 0, result.output);
  assert.equal(result.count('ride_outcomes{outcome:completed}'), 1);
  assert.equal(result.count('ride_outcomes{outcome:rejected}'), 1);
  assert.equal(Object.keys(result.trips).length, 1);
});

test('ride: definitive low battery at pickup cancels the owned hold and is a business rejection', async () => {
  const result = await run('pickup-low-battery');
  assert.equal(result.code, 0, result.output);
  assert.equal(result.count('ride_outcomes{outcome:rejected}'), 1);
  assert.equal(result.state, 'AVAILABLE');
  assert.deepEqual(result.writes.map((row) => row.operation), ['reserve', 'pickup', 'cancel']);
});

for (const mode of ['cancel-leak', 'return-leak', 'wrong-return-hub']) {
  test('ride: ' + mode + ' cannot be reported as verified completion', async () => {
    const result = await run(mode, { cancelProbability: mode === 'cancel-leak' ? 1 : 0 });
    assert.notEqual(result.code, 0, result.output);
    assert.equal(result.count('ride_outcomes{outcome:completed}'), 0);
    assert.equal(result.count('ride_outcomes{outcome:cancelled}'), 0);
  });
}
