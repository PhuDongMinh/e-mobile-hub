import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

const workspace = fileURLToPath(new URL('../', import.meta.url));
const defaults = JSON.parse(await readFile(new URL('../config/default.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const identities = Array.from({ length: 5 }, (_, index) => ({
  id: 'user-sim-student-' + String(index + 1).padStart(4, '0'),
  email: 'sim.student' + String(index + 1).padStart(4, '0') + '@hcmut.edu.vn',
}));
const secret = 'never-print-password';
const page = (items: unknown[] = [], current = 1, more = false) => ({
  items, pagination: { page: current, hasNextPage: more },
});

interface RunOptions {
  mode?: string; students?: number; offset?: number; config?: Record<string, unknown>;
  manifest?: unknown; env?: Record<string, string>; args?: string[]; fileUrl?: boolean;
}
async function run(options: RunOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'emh k6-'));
  const requests: { path: string; user: string | null }[] = [];
  const logins = new Map<string, number>();
  const hits = new Map<string, number>();
  const mode = options.mode ?? 'empty';
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += String(chunk);
    const url = new URL(req.url!, 'http://localhost');
    const token = req.headers.authorization?.replace('Bearer private-token-', '') ?? null;
    const account = identities.find((row) => row.id === token);
    requests.push({ path: url.pathname, user: account?.id ?? null });
    const key = url.pathname + ':' + (account?.id ?? '');
    const hit = (hits.get(key) ?? 0) + 1;
    hits.set(key, hit);
    const respond = (data: unknown, status = 200, success = true) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success, data, code: success ? undefined : 'TEST_REJECTION',
        message: success ? undefined : secret + ' private-token-forbidden' }));
    };
    if (url.pathname.endsWith('/auth/login')) {
      const input = JSON.parse(body) as { email: string; password: string };
      const user = identities.find((row) => row.email === input.email);
      assert.equal(input.password, secret);
      if (!user) { respond(null, 401, false); return; }
      logins.set(user.id, (logins.get(user.id) ?? 0) + 1);
      if (mode === 'deadline') { setTimeout(() => respond(null), 2000); return; }
      if (mode === 'bad-password') { respond(null, 401, false); return; }
      respond({ token: 'private-token-' + user.id,
        user: { ...user, role: mode === 'wrong-identity' ? 'SYSTEM_OPERATOR' : 'STUDENT' } });
      return;
    }
    if (!account) { respond(null, 403, false); return; }
    if (url.pathname.endsWith('/auth/me')) {
      if ((mode === 'recover' && hit === 1) || mode === 'persistent-401') {
        respond(null, 401, false); return;
      }
      respond({ ...account, role: 'STUDENT' }); return;
    }
    if (url.pathname.endsWith('/hubs')) { respond([{ id: 'hub-1', name: 'Hub 1' }]); return; }
    if (url.pathname.endsWith('/trips/active')) {
      respond(mode === 'busy' ? { tripId: 'trip-own', vehicle: { id: 'vehicle-own' }, status: 'ONGOING' } : null);
      return;
    }
    const current = Number(url.searchParams.get('page'));
    assert.equal(url.searchParams.get('limit'), '100');
    if (url.pathname.endsWith('/vehicles/reservations')) {
      assert.equal(url.searchParams.get('status'), 'active');
      if (['busy', 'foreign-user', 'page-limit', 'duplicate-pages'].includes(mode)) {
        const item = { reservationId: mode === 'duplicate-pages' ? 'hold' : 'hold-' + current,
          vehicle: { id: 'vehicle-' + current }, userId: mode === 'foreign-user' ? 'other' : account.id,
          status: 'CONFIRMED', heldUntil: '2027-01-01T00:00:00Z' };
        respond(page([item], current, current === 1)); return;
      }
      respond(page([], current)); return;
    }
    if (url.pathname.endsWith('/parking/reservations')) {
      if (mode === 'recover' && hit === 1) { respond(null, 503, false); return; }
      if (mode === 'timeout') { setTimeout(() => respond(page()), 200); return; }
      if (mode === 'malformed') { respond({ items: [], pagination: { page: '1', hasNextPage: false } }); return; }
      respond(page(mode === 'busy' ? [{ id: 'parking-id', bookingCode: 'PK-OWN', hubId: 'hub-1',
        slotId: 'slot-1', status: 'CHECKED_IN' }] : [], current));
      return;
    }
    if (url.pathname.endsWith('/charging/reservations')) {
      respond(page(mode === 'busy' ? [{
        reservationId: 'charging-id', id: 'CHG-OWN', userId: account.id, source: 'MY_EV',
        hubId: 'hub-1', chargerId: 'charger-1', status: 'CHARGING', chargingSessionId: 'session-1',
        parkingReservationId: 'bundled-parking-id', parkingBookingCode: 'PK-BUNDLE',
      }] : [], current)); return;
    }
    respond(null, 404, false);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('No fixture port.');
  await mkdir(join(dir, 'config'));
  await writeFile(join(dir, 'accounts.json'), JSON.stringify(options.manifest ?? { version: 1, accounts: identities }));
  const configPath = join(dir, 'config', 'smoke.json');
  await writeFile(configPath, JSON.stringify({ ...defaults,
    baseUrl: 'http://127.0.0.1:' + address.port + '/api/v1',
    accountsFile: '../accounts.json', students: options.students ?? 1, accountOffset: options.offset ?? 0,
    maxDuration: '3s', gracefulStop: '0s', ...options.config }));
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('SIM_') || key.startsWith('K6_') || key === 'STUDENT_SIMULATOR_PASSWORD') delete env[key];
  }
  Object.assign(env, { SIM_CONFIG: options.fileUrl ? pathToFileURL(configPath).href : configPath, STUDENT_SIMULATOR_PASSWORD: secret,
    K6_NO_USAGE_REPORT: 'true', ...options.env });
  try {
    const result = await new Promise<{ code: number | null; output: string }>((resolve, reject) => {
      const child = spawn('k6', ['run', '--quiet', '--no-color', '--log-format=raw', '--address=',
        '--summary-export', join(dir, 'summary.json'), ...(options.args ?? []), 'scenarios/smoke.ts'],
      { cwd: workspace, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let output = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('k6 fixture timed out')); }, 12_000);
      child.stdout.on('data', (chunk) => { output += String(chunk); });
      child.stderr.on('data', (chunk) => { output += String(chunk); });
      child.on('error', (error) => { clearTimeout(timer); reject(error); });
      child.on('close', (code) => { clearTimeout(timer); resolve({ code, output }); });
    });
    assert.ok(!result.output.includes(secret), 'password must not reach logs');
    assert.ok(!result.output.includes('private-token-'), 'tokens must not reach logs');
    let summary: { metrics: Record<string, { count?: number; values?: Record<string, number> }> } | undefined;
    try { summary = JSON.parse(await readFile(join(dir, 'summary.json'), 'utf8')); } catch { /* Init failure has no summary. */ }
    return { ...result, requests, logins, summary,
      // --summary-export has a legacy flat shape; handleSummary gets nested values.
      count: (name: string) => summary?.metrics[name]?.values?.count ?? summary?.metrics[name]?.count ?? 0 };
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
}

test('k6: 5 VUs use exclusive accounts and sync without writing business resources', async () => {
  const result = await run({ students: 5 });
  assert.equal(result.code, 0, result.output);
  assert.equal(result.count('students_ready'), 5);
  assert.equal(result.count('http_reqs'), 35);
  assert.equal(result.logins.size, 5);
  assert.ok([...result.logins.values()].every((count) => count === 1));
  assert.equal(result.count('students_failed'), 0);
  assert.match(result.output, /student.ready/);
  assert.match(result.output, /"state":"idle"/);
});

test('k6: offset selects a distinct partition, without modulo account reuse', async () => {
  const result = await run({ students: 2, offset: 3, fileUrl: true });
  assert.equal(result.code, 0, result.output);
  assert.deepEqual([...result.logins.keys()].sort(), identities.slice(3).map((row) => row.id));
});

test('k6: workload guard accepts durations normalized to compound minutes by k6', async () => {
  const result = await run({ config: { maxDuration: '1m' } });
  assert.equal(result.code, 0, result.output);
  assert.equal(result.count('students_ready'), 1);
});

test('k6: complete pagination and charging bundle links report an existing busy student', async () => {
  const result = await run({ mode: 'busy' });
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /"state":"busy"/);
  assert.match(result.output, /"vehicles":2/);
  assert.match(result.output, /"chargingParkingLinks":1/);
  assert.equal(result.count('http_reqs'), 8);
});

test('k6: GET 401 reauthenticates once; a transient GET 503 retries within budget', async () => {
  const result = await run({ mode: 'recover' });
  assert.equal(result.code, 0, result.output);
  assert.equal([...result.logins.values()][0], 2);
  assert.equal(result.count('api_failures'), 2);
  assert.equal(result.count('students_ready'), 1);
});

for (const [mode, kind] of [
  ['bad-password', 'http'], ['wrong-identity', 'identity'], ['foreign-user', 'identity'],
  ['malformed', 'contract'], ['duplicate-pages', 'contract'], ['persistent-401', 'http'],
] as const) {
  test('k6: ' + mode + ' fails the run without leaking server bodies or credentials', async () => {
    const result = await run({ mode });
    assert.notEqual(result.code, 0, result.output);
    assert.equal(result.count('students_ready'), 0);
    assert.equal(result.count('students_failed'), 1);
    assert.match(result.output, new RegExp('"kind":"' + kind + '"'));
    if (mode === 'bad-password') assert.equal([...result.logins.values()][0], 1);
    if (mode === 'persistent-401') assert.equal([...result.logins.values()][0], 2);
  });
}

test('k6: page limit fails instead of publishing a truncated idle snapshot', async () => {
  const result = await run({ mode: 'page-limit', config: { maxPages: 1 } });
  assert.notEqual(result.code, 0);
  assert.match(result.output, /SNAPSHOT_PAGE_LIMIT/);
  assert.equal(result.count('students_ready'), 0);
});

test('k6: HTTP timeout is classified, bounded and does not mark a student ready', async () => {
  const result = await run({ mode: 'timeout', config: { requestTimeout: '50ms', readRetries: 0 } });
  assert.notEqual(result.code, 0);
  assert.equal(result.count('students_failed'), 1);
  assert.match(result.output, /"kind":"timeout"/);
});

test('k6: maxDuration interrupts unfinished preparation and fails readiness threshold', async () => {
  const result = await run({ mode: 'deadline', config: { maxDuration: '1s', requestTimeout: '3s' } });
  assert.notEqual(result.code, 0, result.output);
  assert.equal(result.count('students_ready'), 0);
  assert.match(result.output, /"status": "incomplete"/);
});

for (const [name, options] of Object.entries({
  'insufficient accounts': { students: 5, offset: 1 },
  'duplicate account': { manifest: { version: 1, accounts: [identities[0], identities[0]] } },
  'credential in manifest': { manifest: { version: 1, accounts: [{ ...identities[0], password: secret }] } },
  'unknown config': { config: { maxRequestsPerSecond: 10 } },
  'invalid env': { env: { SIM_STUDENTS: 'NaN' } },
  'missing password': { env: { STUDENT_SIMULATOR_PASSWORD: '' } },
  'native workload override': { args: ['--vus=2'] },
})) {
  test('k6: ' + name + ' stops before any HTTP request', async () => {
    const result = await run(options);
    assert.notEqual(result.code, 0, result.output);
    assert.equal(result.requests.length, 0, result.output);
  });
}
