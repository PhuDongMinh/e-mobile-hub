import { check, randomSeed } from 'k6';
import exec from 'k6/execution';
import { Counter, Trend } from 'k6/metrics';
import type { Options } from 'k6/options';
import { durationMs } from '../src/config.ts';
// ADDED: Sync simulator clock with server accelerated clock (/api/v1/system/clock)
import { fetchServerClock, SimulatorClock, type SimClockSnapshot } from '../src/clock.ts';
import { assertWorkload, loadRuntime, workload } from '../src/runtime.ts';
import { ApiClient, ApiError } from '../src/api/client.ts';
import { StudentSession } from '../src/api/session.ts';
import { RideApi } from '../src/api/ride.ts';
import { categories, parseRideConfig } from '../src/journeys/ride-config.ts';
import { RideJourney, type RideOutcome, type RideResult } from '../src/journeys/ride.ts';

const { config, accounts } = loadRuntime(import.meta.resolve('./ride.ts'), '../config/ride.json');
const ride = parseRideConfig(config.ride);
const started = new Counter('rides_started');
const finished = new Counter('rides_finished');
const ready = new Counter('students_ready');
const failed = new Counter('rides_failed');
const uncertain = new Counter('rides_uncertain');
const unfinished = new Counter('rides_unfinished');
const outcomes = new Counter('ride_outcomes');
const duration = new Trend('ride_duration', true);
export const options: Options = {
  ...workload(config),
  thresholds: {
    students_ready: ['count==' + config.students],
    rides_finished: ['count==' + config.students],
    rides_failed: ['count==0'], rides_uncertain: ['count==0'], rides_unfinished: ['count==0'],
    checks: ['rate==1'],
  },
};
export function setup(): { runId: string; clock: SimClockSnapshot } {
  assertWorkload(config);
  for (const metric of [started, finished, ready, failed, uncertain, unfinished]) metric.add(0);
  const runId = 'ride-' + Date.now();
  const clock = fetchServerClock(config.baseUrl, config.requestTimeout);
  console.log(JSON.stringify({ event: 'run.started', runId, phase: 2, runtime: 'k6',
    students: config.students, maxDuration: config.maxDuration, clockSpeed: clock.speed, ride }));
  return { runId, clock };
}
function report(result: RideResult, runId: string, accountId: string, began: number): void {
  finished.add(1);
  const tags = {outcome: result.outcome, ...(result.vehicleCategory ? {vehicle_category: result.vehicleCategory} : {})};
  outcomes.add(1, tags);
  duration.add(Date.now() - began, tags);
  if (result.outcome === 'failed') failed.add(1);
  if (result.outcome === 'uncertain') uncertain.add(1);
  if (result.outcome === 'blocked_return') unfinished.add(1);
  check(result.outcome, { 'ride resolved without technical failure': (value) =>
    !['failed', 'uncertain', 'blocked_return'].includes(value) });
  console.log(JSON.stringify({ event: 'ride.finished', runId, accountId, ...result }));
}
export default function (data: { runId: string; clock: SimClockSnapshot }): void {
  const account = accounts[config.accountOffset + exec.vu.idInTest - 1];
  if (!account) { exec.test.abort('No exclusive student account for VU.'); return; }
  const simClock = new SimulatorClock(data.clock);
  const began = Date.now();
  started.add(1);
  // Account index, not scheduling order, determines this VU's random stream.
  randomSeed(ride.randomSeed + config.accountOffset + exec.vu.idInTest);
  const session = new StudentSession(account, __ENV.STUDENT_SIMULATOR_PASSWORD!, new ApiClient(config), config.maxPages);
  try {
    session.login();
    session.readProfile();
    session.synchronize();
    ready.add(1);
    console.log(JSON.stringify({ event: 'student.ready', runId: data.runId, accountId: account.id }));
    const deadline = exec.scenario.startTime +
      durationMs(config.maxDuration, 'maxDuration', 86_400_000) +
      durationMs(config.gracefulStop, 'gracefulStop', 120_000, true);
    report(new RideJourney(new RideApi(session), ride, () => simClock.toSimMs(deadline - Date.now()), data.runId, undefined, simClock).run(),
      data.runId, account.id, began);
  } catch (error) {
    const safe = error instanceof ApiError ? error : new ApiError('contract');
    const result: RideResult = { outcome: 'failed', reason: safe.code ?? safe.kind, stage: 'preparing',
      vehicleId: null, reservationId: null, tripId: null, pickupHubId: null, destinationHubId: null };
    console.error(JSON.stringify({ event: 'student.failed', accountId: account.id,
      kind: safe.kind, status: safe.status, operation: safe.operation }));
    report(result, data.runId, account.id, began);
  }
}
interface Summary { metrics: Record<string, { values: Record<string, number> }> }
export function handleSummary(data: Summary): Record<string, string> {
  const count = (name: string): number => data.metrics[name]?.values.count ?? 0;
  const incomplete = Math.max(0, config.students - count('rides_finished'));
  const byOutcome: Partial<Record<RideOutcome, number>> = {};
  // Tagged submetrics are materialized by thresholds; initialize these in options below.
  for (const outcome of outcomeNames) byOutcome[outcome] = count('ride_outcomes{outcome:' + outcome + '}');
  return { stdout: JSON.stringify({ event: 'run.finished', phase: 2, runtime: 'k6',
    status: incomplete || count('rides_failed') || count('rides_uncertain') || count('rides_unfinished')
      ? 'incomplete' : 'completed',
    planned: config.students, ready: count('students_ready'), started: count('rides_started'),
    finished: count('rides_finished'), incomplete, failed: count('rides_failed'),
    uncertain: count('rides_uncertain'), unfinished: count('rides_unfinished'), outcomes: byOutcome,
    httpRequests: count('http_reqs'), httpLatencyMs: data.metrics.http_req_duration?.values ?? {},
    byVehicleCategory: Object.fromEntries(categories.map((category) => [category, Object.fromEntries(outcomeNames.map((outcome) =>
      [outcome, count('ride_outcomes{outcome:' + outcome + ',vehicle_category:' + category + '}')]))])),
  }, null, 2) + '\n' };
}
const outcomeNames: RideOutcome[] = ['completed', 'cancelled', 'rejected', 'no_vehicle', 'skipped_busy',
  'insufficient_time', 'blocked_return', 'uncertain', 'failed'];
for (const outcome of outcomeNames) {
  options.thresholds!['ride_outcomes{outcome:' + outcome + '}'] = ['count>=0'];
  for (const category of categories) options.thresholds!['ride_outcomes{outcome:' + outcome + ',vehicle_category:' + category + '}'] = ['count>=0'];
}
