import { check, randomSeed, sleep } from 'k6';
import exec from 'k6/execution';
import { Counter, Rate, Trend } from 'k6/metrics';
import type { Options } from 'k6/options';
import { ApiClient, ApiError } from '../src/api/client.ts';
import { incidentTargetAvailable, PrivateEvApi, reportIncident, type IncidentTarget } from '../src/api/private-ev.ts';
import { RideApi } from '../src/api/ride.ts';
import { StudentSession, type ActiveState } from '../src/api/session.ts';
import { durationMs } from '../src/config.ts';
// ADDED: Sync simulator clock with server accelerated clock (/api/v1/system/clock)
import { fetchServerClock, SimulatorClock, type SimClockSnapshot } from '../src/clock.ts';
import { actions, parseMixedConfig, variants, weighted } from '../src/journeys/mixed-config.ts';
import { PrivateEvJourney } from '../src/journeys/private-ev.ts';
import { categories, chooseCategory, parseRideConfig, type Category } from '../src/journeys/ride-config.ts';
import { RideJourney } from '../src/journeys/ride.ts';
import { assertWorkload, loadRuntime, workload } from '../src/runtime.ts';
import { auditMetadata, snapshotEvidence } from '../src/audit/evidence.ts';
import { journeySummary, performanceSummary } from '../src/performance.ts';
import {isStepped, ladderPlan, ladderSummary, ladderTags} from '../src/load.ts';

const { config, accounts } = loadRuntime(import.meta.resolve('./mixed.ts'), '../config/mixed.json');
const profile = __ENV.SIM_PROFILE;
const behavior = parseMixedConfig(config.mixed);
const ride = parseRideConfig(config.ride);
const audit = auditMetadata(__ENV, config);
const ready = new Counter('students_ready');
const finished = new Counter('students_finished');
const failed = new Counter('students_failed');
const outcomes = new Counter('journey_outcomes');
const duration = new Trend('journey_duration', true);
const iterationsStarted = new Counter('student_iterations_started');
const iterationsFinished = new Counter('student_iterations_finished');
// One sample per iteration that did work: true when the student failed. Stepped profiles stop on this rate
// (load.maxFailureRate), overall and per held level, instead of on the first failed student.
const studentFailureRate = new Rate('student_failure_rate');
// Open model (arrival, breakpoint): k6 starts iterations on a schedule, so iterations must not pad themselves with sleeps.
const openModel = profile === 'arrival' || profile === 'breakpoint';
const stepPlan = isStepped(profile) ? ladderPlan(config, profile) : [];
const causesFailure = new Set(['failed', 'uncertain', 'unfinished', 'blocked_return']);
const outcomeNames = ['completed', 'cancelled', 'no_show', 'unavailable', 'rejected', 'no_vehicle',
  'insufficient_time', 'unfinished', 'uncertain', 'failed', 'blocked_return', 'skipped_busy', 'reported'];
const flags = [...actions, 'issue', 'state'];
const breakdown = flags.flatMap((action) => outcomeNames.map((outcome) => ({
  action, outcome, metric: 'journey_outcomes{action:' + action + ',outcome:' + outcome + '}',
})));
const categoryBreakdown = categories.flatMap((category) => actions.flatMap((action) => outcomeNames.map((outcome) => ({
  category, action, outcome, metric: 'journey_outcomes{action:' + action + ',outcome:' + outcome + ',vehicle_category:' + category + '}',
}))));

export const options: Options = {
  ...workload(config),
  thresholds: {
    ...(!profile ? { students_ready: ['count==' + config.students], students_finished: ['count==' + config.students] } : {}),
    students_failed: ['count==0'],
    checks: ['rate==1'],
    ...Object.fromEntries(breakdown.map(({ metric }) => [metric, ['count>=0']])),
    ...Object.fromEntries(categoryBreakdown.map(({ metric }) => [metric, ['count>=0']])),
    ...(profile ? workload(config).thresholds : {}),
  },
};

export function setup(): { runId: string; clock: SimClockSnapshot } {
  assertWorkload(config);
  for (const metric of [ready, finished, failed, iterationsStarted, iterationsFinished]) metric.add(0);
  const runId = audit.id ?? 'mixed-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  const clock = fetchServerClock(config.baseUrl, config.requestTimeout);
  console.log(JSON.stringify({ event: 'run.started', runId, at: Date.now(), phase: profile ? 5 : 4, runtime: 'k6',
    students: config.students, profile: profile ?? null, accountOffset: config.accountOffset, maxDuration: config.maxDuration,
    clockSpeed: clock.speed, behavior }));
  return { runId, clock };
}
function activeIds(state: ActiveState): string[] {
  return [...state.vehicleReservations.map((row) => row.id), ...(state.trip ? [state.trip.id] : []),
    ...state.parkingReservations.map((row) => row.id), ...state.chargingReservations.map((row) => row.id)];
}

let persistentSession: StudentSession | undefined;
let nextStep = 0;
let stopped = false;
let privateCategory: Category | undefined;
export default function ({ runId, clock }: { runId: string; clock: SimClockSnapshot }): void {
  const account = accounts[config.accountOffset + exec.vu.idInTest - 1];
  if (!account) { exec.test.abort('No exclusive student account for VU.'); return; }
  const simClock = new SimulatorClock(clock);
  if (!persistentSession) randomSeed(ride.randomSeed + config.accountOffset + exec.vu.idInTest);
  privateCategory ??= chooseCategory(behavior.vehicleCategoryWeights);
  const privateBehavior = {...behavior, vehicleCategory: privateCategory};
  const deadline = exec.scenario.startTime + durationMs(config.maxDuration, 'maxDuration', 86_400_000) +
    durationMs(config.gracefulStop, 'gracefulStop', 120_000, true);
  let studentFailed = false;
  let authenticated = false;
  let step = nextStep;
  const log = (event: string, details: object): void => {
    console.log(JSON.stringify({ event, runId, accountId: account.id, step, at: Date.now(), ...details }));
  };
  const isFirst = !persistentSession;
  const session = persistentSession ?? new StudentSession(account, __ENV.STUDENT_SIMULATOR_PASSWORD!, new ApiClient(config), config.maxPages,
    audit.id ? (operation) => log('audit.operation', { ...operation, step: nextStep }) : undefined);
  const rideApi = new RideApi(session);
  const record = (action: string, result: { outcome: string; reason: string }, began: number, details: object, category?: Category): void => {
    const tags = {action, outcome: result.outcome, ...(category ? {vehicle_category: category} : {})};
    outcomes.add(1, tags);
    duration.add(Date.now() - began, tags);
    const passed = !causesFailure.has(result.outcome);
    studentFailed ||= !passed;
    check(passed, { 'journey resolved': (value) => value }, { action });
    log('journey.finished', { action, vehicleCategory: category, ...result, ...details });
  };

  try {
    iterationsStarted.add(1);
    if (audit.id && isFirst) log('audit.student_started', {});
    if (stopped) { if (!openModel) sleep(1); iterationsFinished.add(1); return; }
    if (isFirst) {
      // CHANGED: Scale initial jitter wait by accelerated clock speed
      simClock.sleepSimSeconds(Math.random() * behavior.startJitterSeconds);
      session.login();
      session.readProfile();
      persistentSession = session;
    }
    if (profile === 'login' && !isFirst) session.login();
    authenticated = true;
    let state = session.synchronize();
    if (audit.id && isFirst) log('audit.snapshot', { side: 'before', active: snapshotEvidence(state) });
    if (isFirst) ready.add(1);
    check(true, { 'student synchronized': (value) => value });
    log('student.ready', { activeIds: activeIds(state), privateVehicleCategory: privateCategory });
    for (let localStep = 1; localStep <= (profile ? 1 : behavior.journeysPerStudent); localStep += 1) {
      step = ++nextStep;
      const began = Date.now();
      if (activeIds(state).length) {
        record('state', { outcome: 'skipped_busy', reason: 'EXISTING_SESSION_PRESERVED' }, began, { activeIds: activeIds(state) });
        if (profile && !openModel) sleep(1);
        break;
      }
      if (Date.now() + session.requestTimeoutMs >= deadline) {
        record('state', { outcome: 'insufficient_time', reason: 'TIME_BUDGET' }, began, {});
        if (profile && !openModel) sleep(1);
        break;
      }
      if (profile === 'login') break;
      const action = weighted(behavior.actionWeights, actions);
      let target: IncidentTarget | undefined;
      let targetHub: string | undefined;
      let outcome: string;
      if (action === 'ride') {
        if (audit.id) log('journey.started', { action });
        const result = new RideJourney(rideApi, ride, () => simClock.toSimMs(deadline - Date.now()), runId, step, simClock).run();
        outcome = result.outcome;
        record(action, result, began, {}, result.vehicleCategory);
        if (outcome === 'completed' && result.vehicleId && behavior.issueProbability > 0) {
          target = { targetType: 'VEHICLE', targetId: result.vehicleId };
          targetHub = result.destinationHubId ?? undefined;
        }
      } else {
        const choices = action === 'charging' ? variants.filter((value) => value !== 'extend') : variants;
        const variant = weighted(behavior.variantWeights, choices);
        log('journey.started', { action, variant, vehicleCategory: privateCategory });
        const result = new PrivateEvJourney(new PrivateEvApi(session, action), privateBehavior, deadline,
          (stage, details = {}) => log('journey.progress', { action, variant, stage, ...details }), simClock).run(variant);
        outcome = result.outcome;
        record(action, { outcome, reason: result.reason }, began, { variant, booking: result.booking }, privateCategory);
        target = result.target;
        targetHub = result.booking?.hubId;
      }
      if (studentFailed || outcome === 'insufficient_time') {
        if (profile && !openModel && outcome === 'insufficient_time') sleep(1);
        break;
      }
      if (target && targetHub && Math.random() < behavior.issueProbability &&
        Date.now() + 3 * session.requestTimeoutMs < deadline) {
        const issueBegan = Date.now();
        log('issue.reporting', target);
        try {
          if (!incidentTargetAvailable(session, target, targetHub)) {
            record('issue', { outcome: 'unavailable', reason: 'TARGET_ALREADY_IN_USE_OR_UNAVAILABLE' }, issueBegan, target);
          } else {
            const id = reportIncident(session, target, runId + '/' + account.id + '/' + step, deadline);
            record('issue', id ? { outcome: 'reported', reason: 'OWN_INCIDENT_VERIFIED' }
              : { outcome: 'uncertain', reason: 'INCIDENT_NOT_VERIFIED' }, issueBegan, { ...target, incidentId: id });
          }
        } catch (error) {
          const safe = error instanceof ApiError ? error : new ApiError('contract');
          const duplicate = safe.status === 409 && safe.code === 'DUPLICATE_INCIDENT';
          record('issue', { outcome: duplicate ? 'rejected' : 'failed', reason: safe.code ?? safe.kind },
            issueBegan, target);
        }
        if (studentFailed) break;
      }
      if (!profile && localStep < behavior.journeysPerStudent) {
        simClock.sleepSimSeconds(Math.random() * behavior.thinkSeconds);
        state = session.synchronize();
      }
    }
  } catch (error) {
    const safe = error instanceof ApiError ? error : new ApiError('contract');
    studentFailed = true;
    log('student.failed', { kind: safe.kind, status: safe.status, code: safe.code, operation: safe.operation });
  }
  if (audit.id && authenticated) {
    if (Date.now() + session.requestTimeoutMs >= deadline) {
      log('audit.snapshot_unavailable', { side: 'after', reason: 'TIME_BUDGET' });
    } else {
      try {
        log('audit.snapshot', { side: 'after', active: snapshotEvidence(session.synchronize()) });
      } catch (error) {
        const safe = error instanceof ApiError ? error : new ApiError('contract');
        log('audit.snapshot_unavailable', { side: 'after', reason: safe.code ?? safe.kind, operation: safe.operation });
      }
    }
  }
  if (audit.id) log('audit.student_finished', { failed: studentFailed });
  // breakpoint keeps a failed VU in play: under an arrival-rate executor an idle VU would take scheduled
  // iterations and finish them instantly, so the offered load would silently not be sent. Its next iteration
  // synchronizes first and skips (skipped_busy) if the failed journey left a hold or trip behind.
  if (profile !== 'breakpoint') stopped ||= studentFailed;
  if (studentFailed) failed.add(1);
  studentFailureRate.add(studentFailed, stepPlan.length ? ladderTags(stepPlan, Date.now() - exec.scenario.startTime) : {});
  finished.add(1);
  iterationsFinished.add(1);
  if (profile && !openModel) sleep(Math.max(0.1, Math.random() * behavior.thinkSeconds));
}

interface Summary {
  metrics: Record<string, { values: Record<string, number>; thresholds?: Record<string, { ok: boolean }> }>;
  state?: { testRunDurationMs?: number };
}
export function handleSummary(data: Summary): Record<string, string> {
  const count = (name: string): number => data.metrics[name]?.values.count ?? 0;
  const studentFailures = count('students_failed');
  const incomplete = profile ? Math.max(0, count('student_iterations_started') - count('student_iterations_finished'))
    : Math.max(0, config.students - count('students_finished'));
  const results: Record<string, Record<string, number>> = {};
  for (const { action, outcome, metric } of breakdown) {
    const n = count(metric);
    if (n) (results[action] ??= {})[outcome] = n;
  }
  const summary = { event: 'run.finished', phase: profile ? 5 : 4, runtime: 'k6', profile: profile ?? null,
    status: studentFailures || incomplete || Object.values(data.metrics).some((metric) =>
      Object.values(metric.thresholds ?? {}).some((threshold) => !threshold.ok)) ? 'incomplete' : 'completed',
    planned: config.students, ready: count('students_ready'), finished: count('students_finished'),
    failed: studentFailures, incomplete, results, httpRequests: count('http_reqs'),
    journeys: journeySummary(results),
    byVehicleCategory: Object.fromEntries(categories.map((category) => [category,
      Object.fromEntries(actions.map((action) => [action, Object.fromEntries(categoryBreakdown
        .filter((row) => row.category === category && row.action === action && count(row.metric))
        .map((row) => [row.outcome, count(row.metric)]))]))])),
    iterationStarts: count('student_iterations_started'), iterationFinishes: count('student_iterations_finished'),
    nativeIterations: count('iterations'),
    interruptedIterations: Math.max(0, count('student_iterations_started') - count('iterations')),
    uniqueStudentsReady: count('students_ready'),
    ...performanceSummary(data.metrics),
    ...(isStepped(profile) ? {scale: ladderSummary(config, data.metrics, data.state?.testRunDurationMs ?? 0, profile)} : {}),
    workload: workload(config).scenarios,
    droppedIterations: count('dropped_iterations'), httpRps: data.metrics.http_reqs?.values.rate ?? 0,
    thresholdsPassed: Object.values(data.metrics).every((metric) =>
      Object.values(metric.thresholds ?? {}).every((threshold) => threshold.ok)),
    httpLatencyMs: data.metrics.http_req_duration?.values ?? {} };
  const output: Record<string, string> = { stdout: JSON.stringify(summary, null, 2) + '\n' };
  if (audit.id) {
    output['output/' + audit.id + '.metrics.json'] = JSON.stringify({ ...summary, runId: audit.id,
      gitCommit: audit.gitCommit, environment: audit.environment,
      config: { ...audit.config, ride, mixed: behavior, load: config.load ?? null, profile: profile ?? null },
      durationMs: data.state?.testRunDurationMs ?? null,
      metrics: data.metrics }, null, 2) + '\n';
  }
  return output;
}
