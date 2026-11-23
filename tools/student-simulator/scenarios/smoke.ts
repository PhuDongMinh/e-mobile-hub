import { check } from 'k6';
import exec from 'k6/execution';
import { Counter, Trend } from 'k6/metrics';
import type { Options } from 'k6/options';
import { assertWorkload, loadRuntime, workload } from '../src/runtime.ts';
import { ApiClient, ApiError } from '../src/api/client.ts';
import { StudentSession } from '../src/api/session.ts';

const { config, accounts } = loadRuntime(import.meta.resolve('./smoke.ts'), '../config/default.json');

const started = new Counter('students_started');
const ready = new Counter('students_ready');
const failed = new Counter('students_failed');
const syncDuration = new Trend('student_prepare_duration', true);

export const options: Options = {
  ...workload(config),
  thresholds: {
    students_ready: ['count==' + config.students],
    students_failed: ['count==0'],
    checks: ['rate==1'],
  },

};

export function setup(): { runId: string } {
  assertWorkload(config);
  started.add(0); ready.add(0); failed.add(0);
  const runId = 'smoke-' + Date.now();
  console.log(JSON.stringify({ event: 'run.started', runId, phase: 1, runtime: 'k6',
    students: config.students, accountOffset: config.accountOffset,
    maxDuration: config.maxDuration, gracefulStop: config.gracefulStop }));
  return { runId };
}

let session: StudentSession | undefined;

export default function (data: { runId: string }): void {
  const account = accounts[config.accountOffset + exec.vu.idInTest - 1];
  if (!account) {
    exec.test.abort('No exclusive account available for VU; do not override workload options.');
    return;
  }
  const began = Date.now();
  started.add(1);
  try {
    session ??= new StudentSession(account, __ENV.STUDENT_SIMULATOR_PASSWORD!,
      new ApiClient(config), config.maxPages);
    session.login();
    session.readProfile();
    session.readHubs();
    const snapshot = session.synchronize();
    const busy = Boolean(snapshot.trip || snapshot.vehicleReservations.length ||
      snapshot.parkingReservations.length || snapshot.chargingReservations.length);
    check(true, { 'student prepared': (value) => value });
    ready.add(1);
    syncDuration.add(Date.now() - began, { outcome: 'ready' });
    console.log(JSON.stringify({ event: 'student.ready', runId: data.runId, accountId: account.id,
      vu: exec.vu.idInTest, state: busy ? 'busy' : 'idle', active: {
        vehicles: snapshot.vehicleReservations.length, trip: snapshot.trip?.id ?? null,
        parking: snapshot.parkingReservations.length, charging: snapshot.chargingReservations.length,
        chargingParkingLinks: snapshot.chargingReservations.filter((row) => row.parkingReservationId).length,
      } }));
  } catch (error) {
    failed.add(1);
    check(false, { 'student prepared': (value) => value });
    syncDuration.add(Date.now() - began, { outcome: 'failed' });
    const safe = error instanceof ApiError ? error : new ApiError('contract');
    console.error(JSON.stringify({ event: 'student.failed', runId: data.runId, accountId: account.id,
      kind: safe.kind, status: safe.status, code: safe.code, operation: safe.operation }));
  }
}

interface Summary {
  metrics: Record<string, { values: Record<string, number>; thresholds?: Record<string, { ok: boolean }> }>;
}
export function handleSummary(data: Summary): Record<string, string> {
  const value = (name: string, key: string): number => data.metrics[name]?.values[key] ?? 0;
  const prepared = value('students_ready', 'count');
  const errors = value('students_failed', 'count');
  const summary = {
    event: 'run.finished', runtime: 'k6', phase: 1,
    status: prepared === config.students && errors === 0 ? 'completed' : 'incomplete',
    planned: config.students, started: value('students_started', 'count'), ready: prepared, failed: errors,
    incomplete: Math.max(0, config.students - prepared - errors),
    httpRequests: value('http_reqs', 'count'), httpFailedRate: value('http_req_failed', 'rate'),
    httpLatencyMs: data.metrics.http_req_duration?.values ?? {},
    apiFailures: value('api_failures', 'count'),
  };
  return { stdout: JSON.stringify(summary, null, 2) + '\n' };
}
