import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { buildReport } from '../src/audit/report.ts';
import { record } from '../src/audit/invariants.ts';
import { parseMixedConfig, variants, type PrivateAction, type Variant } from '../src/journeys/mixed-config.ts';
import {categories, type Category} from '../src/journeys/ride-config.ts';

const runBinary = promisify(execFile);
const account = { id: 'user-sim-student-0001', email: 'sim.student0001@hcmut.edu.vn', role: 'STUDENT' };
const secret = 'fixture-password';
const token = 'fixture-token';
const hubId = 'hub-fixture';
const slotId = 'slot-fixture';
const chargerId = 'charger-fixture';

test('mixed config rejects a charging-only workload with no eligible branch', () => {
  assert.throws(() => parseMixedConfig({
    actionWeights: { parking: 0, charging: 1, ride: 0 },
    variantWeights: { normal: 0, cancel: 0, reschedule: 0, extend: 1, late: 0, no_show: 0 },
  }), /Charging needs a variant/);
});

test('mixed: parking and bundled charging complete for every configured vehicle category', async () => {
  const results = await Promise.all(categories.flatMap((category) => (['parking', 'charging'] as const).map(async (action) => {
    const result = await run({action, category, useCategoryWeights: true, variant: 'normal'});
    assert.equal(result.exit, 0, result.output);
    assert.match(result.output, new RegExp('"vehicleCategory":"' + category + '"'));
    assert.ok(result.writes.includes(action === 'parking' ? 'end' : 'stop'));
    assert.match(result.output, /"byVehicleCategory"/);
    return result;
  })));
  assert.equal(results.length, 6);
});

test('mixed: a private vehicle category remains stable across repeated load iterations', async () => {
  const result = await run({action: 'parking', category: 'E_BIKE', useCategoryWeights: true,
    allCategoryWeights: true, variant: 'cancel', profile: 'baseline', maxDuration: '8s'});
  assert.equal(result.exit, 0, result.output);
  const assigned = [...result.output.matchAll(/"privateVehicleCategory":"([A-Z_]+)"/g)].map((match) => match[1]);
  assert.ok(assigned.length > 1);
  assert.equal(new Set(assigned).size, 1);
  assert.ok(categories.includes(assigned[0] as Category));
});

interface Fixture {
  action: PrivateAction;
  variant: Variant;
  maxDuration?: string;
  ambiguousCreate?: boolean;
  busy?: boolean;
  staleResource?: boolean;
  issue?: boolean;
  corruptBundle?: boolean;
  interrupt?: boolean;
  profile?: string;
  nativeArgs?: string[];
  slowReads?: boolean;
  capacityConflict?: boolean;
  category?: Category;
  useCategoryWeights?: boolean;
  allCategoryWeights?: boolean;
}
async function run(fixture: Fixture) {
  const category = fixture.category ?? 'E_MOTORCYCLE';
  const dir = await mkdtemp(join(tmpdir(), 'emh mixed-'));
  const booking = { id: 'booking-fixture', code: 'CODE-fixture', start: '', end: '',
    status: '', checkInAt: null as string | null, checkOutAt: null as string | null };
  const charging = fixture.action === 'charging';
  const parkId = charging ? 'bundle-fixture' : booking.id;
  const parkCode = charging ? 'PK-bundle-fixture' : booking.code;
  const writes: string[] = [];
  let expirySeenInList = false;
  let expiryObservedByDetail = false;
  let incident: Record<string, unknown> | null = null;
  let loginCount = 0;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://127.0.0.1');
    const path = url.pathname.replace('/api/v1', '');
    const reply = (data: unknown, status = 200, code?: string) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: status < 400, data, code }));
    };
    const page = (items: unknown[]) => ({ items, pagination: { page: 1, hasNextPage: false } });
    const body: Buffer[] = [];
    try {
      for await (const chunk of req) body.push(chunk as Buffer);
    } catch (error) {
      if (req.aborted) return;
      throw error;
    }
    if (fixture.slowReads && req.method === 'GET') await new Promise((resolve) => setTimeout(resolve, 25));
    if (res.destroyed) return;
    const input = body.length ? JSON.parse(Buffer.concat(body).toString()) : {};
    if (path === '/auth/login') {
      loginCount += 1;
      assert.equal(input.password, secret);
      reply({ user: account, token });
      return;
    }
    if (req.headers.authorization !== 'Bearer ' + token) { reply(null, 401); return; }
    if (path === '/auth/me') { reply(account); return; }
    if (path === '/hubs') { reply([{ id: hubId, name: 'Fixture Hub', status: 'ACTIVE' }]); return; }
    if (path === '/trips/active') {
      reply(fixture.busy ? { tripId: 'existing-trip', vehicle: { id: 'v' }, status: 'ONGOING' } : null);
      return;
    }
    if (path === '/vehicles/reservations') { reply(page([])); return; }
    if (path === '/parking/slots') {
      reply([{ id: slotId, hubId, allowedVehicleType: category, allocationType: 'PRIVATE_ONLY',
        status: fixture.staleResource && booking.status === 'COMPLETED' ? 'OCCUPIED' : 'AVAILABLE' }]);
      return;
    }
    if (path.endsWith('/availability')) {
      reply({ isAvailable: true, availableSlots: [{ id: slotId }],
        availableChargers: [{ id: chargerId, parkingSpaceId: slotId }] });
      return;
    }
    if (path === '/incidents/mine') { reply(incident ? [incident] : []); return; }
    if (path === '/incidents') {
      writes.push('issue');
      assert.equal(input.targetId, slotId);
      assert.equal(input.targetType, 'PARKING_SPACE');
      incident = { ...input, id: 'issue-1', reporterId: account.id };
      reply(incident, 201);
      return;
    }
    const acts = '/' + fixture.action + '/reservations';
    const expiry = () => new Date(Date.parse(booking.start) + (fixture.variant === 'no_show' ? 100 : 900000)).toISOString();
    const checked = booking.checkInAt !== null;
    const parked = booking.status === 'CHARGING' ? 'CHECKED_IN' : booking.status;
    const row = { hubId, slotId, status: booking.status, startTime: booking.start, endTime: booking.end };
    const parkingRow = { ...row, id: parkId, bookingCode: parkCode, origin: 'DIRECT_PARKING',
      vehicleCategory: category, arriveBy: booking.start ? expiry() : '', checkInAt: booking.checkInAt,
      checkOutAt: booking.checkOutAt };
    const chargingRow = { ...row, id: booking.code, reservationId: booking.id, parkingReservationId: parkId,
      parkingBookingCode: parkCode, chargerId, userId: account.id, source: 'MY_EV', origin: 'CHARGING_BUNDLE',
      chargingSessionId: checked ? 'charging-session-fixture' : null };
    if (path === acts && req.method === 'POST') {
      if (fixture.capacityConflict) { reply(null, 409, 'PARKING_SLOT_UNAVAILABLE'); return; }
      writes.push('create');
      assert.equal(input.hubId, hubId);
      assert.equal(input.slotId, slotId);
      assert.equal(input.vehicleCategory, category);
      assert.equal(Date.parse(input.endTime) - Date.parse(input.startTime), 35 * 60000);
      booking.start = input.startTime;
      booking.end = input.endTime;
      booking.status = 'CONFIRMED';
      if (fixture.ambiguousCreate) { reply(null, 503); return; }
      reply({ bookingCode: booking.code, sessionId: booking.code }, 201);
      return;
    }
    if (path === '/parking/reservations' || path === '/charging/reservations') {
      if (path === acts && fixture.variant === 'no_show' && booking.start && Date.now() > Date.parse(expiry())) {
        booking.status = 'EXPIRED';
        expirySeenInList = true;
        parkingRow.status = booking.status;
        chargingRow.status = booking.status;
      }
      reply(page(path === acts && booking.start ? [charging ? chargingRow : parkingRow] : []));
      return;
    }
    const detail = acts + '/' + booking.code;
    if (path === detail && req.method === 'GET') {
      if (fixture.variant === 'no_show' && Date.now() > Date.parse(expiry()) && !expirySeenInList) {
        expiryObservedByDetail = true;
      }
      reply(charging ? { ...chargingRow, linkedParking: { status: fixture.corruptBundle ? 'CONFIRMED' : parked,
        vehicleCategory: category, checkedIn: checked, checkedOut: booking.checkOutAt !== null },
        schedule: { startTime: booking.start, endTime: booking.end, holdUntil: expiry(),
          parkingStartTime: booking.start, parkingEndTime: booking.end } } : parkingRow);
      return;
    }
    if (path === detail + '/extend-options') {
      reply({ bookingCode: booking.code, options: [{ minutes: 30, ok: true,
        newEndTime: new Date(Date.parse(booking.end) + 30 * 60000).toISOString() }] });
      return;
    }
    const update = path.slice(detail.length + 1);
    writes.push(update);
    switch (update) {
      case 'time': case 'schedule': booking.start = input.startTime; booking.end = input.endTime; break;
      case 'check-in': case 'plug-in':
        assert.ok(Date.now() >= Date.parse(booking.start));
        booking.checkInAt = new Date().toISOString();
        booking.status = charging ? 'CHARGING' : 'CHECKED_IN';
        break;
      case 'extend':
        booking.end = new Date(Date.parse(booking.end) + input.extensionMinutes * 60000).toISOString();
        break;
      case 'end': case 'stop': booking.status = 'COMPLETED'; booking.checkOutAt = new Date().toISOString(); break;
      case 'cancel': booking.status = 'CANCELLED'; break;
      default: reply(null, 404); return;
    }
    reply({});
  });

  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No fixture address.');
    await writeFile(join(dir, 'accounts.json'), JSON.stringify({ version: 1, accounts: [{ id: account.id, email: account.email }] }));
    const cfg = join(dir, 'config.json');
    await writeFile(cfg, JSON.stringify({
      baseUrl: 'http://127.0.0.1:' + address.port + '/api/v1', students: 1, accountOffset: 0,
      maxDuration: fixture.maxDuration ?? '20m',
      accountsFile: 'accounts.json', gracefulStop: fixture.profile ? '2s' : '0s',
      requestTimeout: fixture.profile ? '100ms' : '2s', readRetries: 0, maxPages: 2,
      ...(fixture.profile === 'ladder' ? {load: {levels: [1], rampDuration: '1s', holdDuration: '7s',
        ...(fixture.slowReads ? {p95Ms: 1, stopOnThreshold: true, abortAfter: '1s'} : {}),
        ...(fixture.capacityConflict ? {maxFailureRate: 0, stopOnThreshold: true, abortAfter: '1s'} : {})}} : {}),
      ...(fixture.profile === 'breakpoint' ? {load: {levels: [30], rampDuration: '1s', holdDuration: '7s'}} : {}),
      mixed: { startJitterSeconds: 0, thinkSeconds: 0, bookingLeadSeconds: 5, dwellSeconds: 1, noShowPollSeconds: 1,
        ...(fixture.useCategoryWeights ? {vehicleCategoryWeights: fixture.allCategoryWeights
          ? {E_BIKE: 30, E_MOPED: 30, E_MOTORCYCLE: 40}
          : Object.fromEntries(categories.map((key) => [key, Number(key === category)]))} : {vehicleCategory: category}),
        actionWeights: { ride: 0, parking: Number(!charging), charging: Number(charging) },
        variantWeights: Object.fromEntries(variants.map((name) => [name, Number(name === fixture.variant)])),
        issueProbability: fixture.issue ? 1 : 0 },
    }));
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(SIM_|K6_)/.test(name)));
    const runId = 'interrupt-fixture';
    if (fixture.interrupt) await mkdir(join(dir, 'output'));
    const opts = { cwd: dir, env: { ...env, SIM_CONFIG: cfg, STUDENT_SIMULATOR_PASSWORD: secret,
      K6_NO_USAGE_REPORT: 'true' }, timeout: 15000 };
    if (fixture.interrupt) Object.assign(opts.env, { SIM_RUN_ID: runId });
    if (fixture.profile) Object.assign(opts.env, { SIM_PROFILE: fixture.profile });
    let exit = 0;
    let output: string;
    const path = fileURLToPath(new URL('../scenarios/mixed.ts', import.meta.url));
    const job = runBinary('k6', ['run', '--quiet', '--log-format=raw', ...(fixture.nativeArgs ?? []), path], opts);
    if (fixture.interrupt) {
      let stderr = '';
      job.child.stderr?.on('data', (chunk: string) => {
        stderr += chunk;
        if (stderr.includes('"stage":"waiting_for_start"')) job.child.kill('SIGINT');
      });
    }
    try {
      const result = await job;
      output = result.stdout + result.stderr;
    } catch (error) {
      const failure = error as { code?: number; stdout?: string; stderr?: string };
      if (typeof failure.code !== 'number') throw error;
      exit = failure.code;
      output = failure.stdout + '\n' + failure.stderr;
    }
    assert.ok(!output.includes(secret) && !output.includes(token));
    const audit = fixture.interrupt ? buildReport(runId, {
      events: output.split(/\r?\n/).flatMap((line) => {
        try {
          const row = record(JSON.parse(line));
          return row.runId === runId ? [row] : [];
        } catch { return []; }
      }),
      metrics: record(JSON.parse(await readFile(join(dir, 'output', runId + '.metrics.json'), 'utf8'))),
      malformedLines: 0,
    }) : null;
    return { exit, output, writes, expirySeenInList, expiryObservedByDetail, audit, loginCount };
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
}

test('mixed: recovers a committed charging booking with one POST and validates bundled check-in and closure', async () => {
  const result = await run({ action: 'charging', variant: 'normal', ambiguousCreate: true });
  assert.equal(result.exit, 0, result.output);
  assert.deepEqual(result.writes, ['create', 'plug-in', 'stop']);
  assert.match(result.output, /"parkingStatus":"COMPLETED"/);
});

test('mixed: leaves pre-existing trip untouched and emits skipped_busy', async () => {
  const result = await run({ action: 'parking', variant: 'normal', busy: true });
  assert.equal(result.exit, 0, result.output);
  assert.deepEqual(result.writes, []);
  assert.match(result.output, /"outcome":"skipped_busy"/);
});

test('mixed: no-show observes committed expiry from the list before reading charging detail', async () => {
  const result = await run({ action: 'charging', variant: 'no_show' });
  assert.equal(result.exit, 0, result.output);
  assert.deepEqual(result.writes, ['create']);
  assert.ok(result.expirySeenInList);
  assert.equal(result.expiryObservedByDetail, false);
  assert.match(result.output, /PERSISTED_EXPIRY_VERIFIED/);
});

test('mixed: a short no-show run exits before creating a booking it cannot observe', async () => {
  const result = await run({ action: 'parking', variant: 'no_show', maxDuration: '30s' });
  assert.equal(result.exit, 0, result.output);
  assert.deepEqual(result.writes, []);
  assert.match(result.output, /"outcome":"insufficient_time"/);
});

test('mixed: actively checks issue target and verifies a report by its own reporter', async () => {
  const [success, stale] = await Promise.all([false, true].map((staleResource) =>
    run({ action: 'parking', variant: 'normal', issue: true, staleResource })));
  assert.equal(success!.exit, 0, success!.output);
  assert.deepEqual(success!.writes, ['create', 'check-in', 'end', 'issue']);
  assert.match(success!.output, /OWN_INCIDENT_VERIFIED/);
  assert.equal(stale!.exit, 0, stale!.output);
  assert.deepEqual(stale!.writes, ['create', 'check-in', 'end']);
  assert.match(stale!.output, /TARGET_ALREADY_IN_USE_OR_UNAVAILABLE/);
});

test('mixed: fails before stopping charging when the bundled check-in cannot be verified', async () => {
  const result = await run({ action: 'charging', variant: 'normal', corruptBundle: true });
  assert.notEqual(result.exit, 0, result.output);
  assert.deepEqual(result.writes, ['create', 'plug-in']);
  assert.match(result.output, /BOOKING_TRANSITION_NOT_VERIFIED/);
});

test('mixed: SIGINT after booking keeps the reservation and marks the journey interrupted', {
  skip: process.platform === 'win32' ? 'POSIX signal delivery' : false,
}, async () => {
  const result = await run({ action: 'parking', variant: 'normal', interrupt: true });
  assert.notEqual(result.exit, 0, result.output);
  assert.deepEqual(result.writes, ['create']);
  assert.equal(result.audit?.status, 'INCONCLUSIVE');
  assert.equal(result.audit?.interruptedJourneys[0]?.reservationId, 'booking-fixture');
  assert.deepEqual(result.audit?.incompleteAccounts, [account.id]);
});

test('load: repeated iterations keep one login and can create and cancel several bookings', async () => {
  const result = await run({ action: 'parking', variant: 'cancel', profile: 'baseline', maxDuration: '8s' });
  assert.equal(result.exit, 0, result.output);
  assert.equal(result.loginCount, 1);
  assert.ok(result.writes.filter((op) => op === 'create').length > 1);
  assert.match(result.output, /"profile": "baseline"/);
  assert.match(result.output, /"parking.create"/);
});

test('load: native arrival and ramping executors preserve exclusive sessions; login profile explicitly relogs', async () => {
  const profiles = ['arrival', 'normal', 'login', 'ladder'];
  const results = await Promise.all(profiles.map((profile) =>
    run({ action: 'parking', variant: 'cancel', profile, maxDuration: '8s' })));
  for (const [index, result] of results.entries()) {
    assert.equal(result.exit, 0, result.output);
    assert.equal(result.loginCount > 1, profiles[index] === 'login');
    if (profiles[index] === 'login') assert.deepEqual(result.writes, []);
    assert.match(result.output, /"droppedIterations": 0/);
    assert.match(result.output, /"thresholdsPassed": true/);
    if (profiles[index] === 'ladder') assert.match(result.output, /"lastPassedLevel": 1/);
  }
});

test('load: ladder aborts on slow API responses and identifies the failed plateau', async () => {
  const result = await run({action: 'parking', variant: 'cancel', profile: 'ladder', maxDuration: '8s', slowReads: true});
  assert.notEqual(result.exit, 0, result.output);
  assert.match(result.output, /"firstFailedLevel": 1/);
  assert.match(result.output, /"targetVUs": 1/);
  assert.match(result.output, /"status": "FAIL"/);
});

test('load: legitimate capacity conflicts are recorded without triggering the technical failure threshold', async () => {
  const result = await run({action: 'parking', variant: 'cancel', profile: 'ladder', maxDuration: '8s', capacityConflict: true});
  assert.equal(result.exit, 0, result.output);
  assert.match(result.output, /"technicalFailureRate": 0/);
  assert.match(result.output, /"unavailable"/);
  assert.match(result.output, /"lastPassedLevel": 1/);
});

test('load: breakpoint starts journeys on an arrival schedule and reports the level in journeys per minute', async () => {
  const result = await run({action: 'parking', variant: 'cancel', profile: 'breakpoint', maxDuration: '8s'});
  assert.equal(result.exit, 0, result.output);
  assert.equal(result.loginCount, 1);
  assert.ok(result.writes.includes('create'), result.output);
  assert.match(result.output, /"unit": "journeys per minute"/);
  assert.match(result.output, /"targetJourneysPerMinute": 30/);
  assert.match(result.output, /"lastPassedLevel": 30/);
  assert.match(result.output, /"vuPoolExhausted": false/);
});

test('load: overriding native VU allocation is rejected before login', async () => {
  const result = await run({ action: 'parking', variant: 'cancel', profile: 'baseline', maxDuration: '8s',
    nativeArgs: ['--vus', '2', '--duration', '8s'] });
  assert.notEqual(result.exit, 0, result.output);
  assert.equal(result.loginCount, 0);
});
