import type { Options } from 'k6/options';
import { durationMs, isRecord, type SimulatorConfig } from './config.ts';

export const scaleLevels = [5, 10, 20, 50, 200, 500, 700, 1000, 1500, 2000] as const;
export const profiles = ['baseline', 'normal', 'peak', 'spike', 'stress', 'arrival', 'hotspot', 'contention', 'login', 'ladder', 'breakpoint'] as const;
/**
 * Stepped profiles share one plan: ramp to each level, hold it, tag every request with the level.
 * ladder: levels are VU counts (closed model, bounded by the account pool).
 * breakpoint: levels are journeys started per minute (open model); VUs = accounts, allocated on demand up to `students`.
 */
export const steppedProfiles = ['ladder', 'breakpoint'] as const;
export type SteppedProfile = typeof steppedProfiles[number];
export function isStepped(name: string | undefined): name is SteppedProfile {
  return (steppedProfiles as readonly string[]).includes(name ?? '');
}
const maxJourneysPerMinute = 1_000_000;
export interface LadderStep { target: number; rampMs: number; holdMs: number; startMs: number; holdStartMs: number; endMs: number }
export function ladderPlan(config: SimulatorConfig, profile: SteppedProfile = 'ladder'): LadderStep[] {
  const raw = config.load;
  if (!isRecord(raw) || !Array.isArray(raw.levels) || !raw.levels.length || raw.levels.length > 20) {
    throw new Error('load.levels must contain 1–20 increasing ' + (profile === 'ladder' ? 'VU targets.' : 'journeys-per-minute rates.'));
  }
  const rampMs = durationMs(raw.rampDuration, 'load.rampDuration', 86400000);
  const holdMs = durationMs(raw.holdDuration, 'load.holdDuration', 86400000);
  const ceiling = profile === 'ladder' ? config.students : maxJourneysPerMinute;
  let endMs = 0;
  let previous = 0;
  const steps = raw.levels.map((target): LadderStep => {
    if (!Number.isInteger(target) || Number(target) <= previous || Number(target) > ceiling) {
      throw new Error(profile === 'ladder' ? 'Ladder targets must increase within students/account pool.'
        : 'Breakpoint rates must be increasing integers (journeys per minute) up to ' + maxJourneysPerMinute + '.');
    }
    previous = Number(target);
    const startMs = endMs;
    const holdStartMs = startMs + rampMs;
    endMs = holdStartMs + holdMs;
    return {target: previous, rampMs, holdMs, startMs, holdStartMs, endMs};
  });
  if (profile === 'ladder' && previous !== config.students) throw new Error('Last ladder target must equal students.');
  if (endMs !== durationMs(config.maxDuration, 'maxDuration', 86400000)) {
    throw new Error('maxDuration must equal levels × (rampDuration + holdDuration).');
  }
  return steps;
}
export function ladderTags(plan: LadderStep[], elapsedMs: number): {load_level: string; load_phase: string} {
  const step = plan.find((value) => elapsedMs < value.endMs);
  return step ? {load_level: String(step.target), load_phase: elapsedMs < step.holdStartMs ? 'ramp' : 'hold'}
    : {load_level: String(plan.at(-1)?.target ?? 0), load_phase: 'grace'};
}
export function ladderSummary(config: SimulatorConfig, metrics: Record<string, {
  values: Record<string, number>; thresholds?: Record<string, {ok: boolean}>;
}>, durationMs: number, profile: SteppedProfile = 'ladder') {
  const levels = ladderPlan(config, profile).map((step) => {
    const tags = '{load_level:' + step.target + ',load_phase:hold}';
    const latency = metrics['http_req_duration' + tags];
    const failures = metrics['http_req_failed' + tags];
    const technical = metrics['api_technical_failed' + tags];
    const students = metrics['student_failure_rate' + tags];
    const requests = metrics['http_reqs' + tags]?.values.count ?? 0;
    const thresholdFailed = [latency, technical, students].some((metric) =>
      Object.values(metric?.thresholds ?? {}).some((threshold) => !threshold.ok));
    const completeEvidence = [latency, technical].every((metric) =>
      metric && Object.values(metric.thresholds ?? {}).some((threshold) => typeof threshold.ok === 'boolean'));
    // An arrival-rate run ends once its last scheduled iteration is done, up to one arrival interval before the
    // plan's end, so a breakpoint level counts as held through if the run lasted that long.
    const slackMs = profile === 'breakpoint' ? 60_000 / step.target : 0;
    const status = !requests ? 'NOT EXECUTED' : thresholdFailed ? 'FAIL' :
      !completeEvidence ? 'INCONCLUSIVE' : durationMs < step.endMs - slackMs ? 'INCOMPLETE' : 'PASS';
    return {...(profile === 'ladder' ? {targetVUs: step.target} : {targetJourneysPerMinute: step.target}),
      status, holdStartMs: step.holdStartMs, holdEndMs: step.endMs,
      httpRequests: requests, httpLatencyMs: latency?.values ?? null, httpFailureRate: failures?.values.rate ?? null,
      technicalFailureRate: technical?.values.rate ?? null, studentFailureRate: students?.values.rate ?? null};
  });
  const target = (step: typeof levels[number] | undefined) =>
    step ? ('targetVUs' in step ? step.targetVUs : step.targetJourneysPerMinute) ?? null : null;
  const dropped = metrics.dropped_iterations?.values.count ?? 0;
  return {unit: profile === 'ladder' ? 'VUs' : 'journeys per minute', levels,
    lastPassedLevel: target(levels.filter((step) => step.status === 'PASS').at(-1)),
    firstFailedLevel: target(levels.find((step) => step.status === 'FAIL')),
    // Open model only: k6 had no free VU (account) to start a scheduled journey, so the offered rate was not
    // reached. A stop caused by this says the account pool ran out, not that the backend failed.
    ...(profile === 'breakpoint' ? {droppedIterations: dropped, vuPoolExhausted: dropped > 0} : {})};
}
export function loadOptions(config: SimulatorConfig, name: string): Options {
  if (!(profiles as readonly string[]).includes(name)) throw new Error('Unknown SIM_PROFILE.');
  const raw = config.load ?? {};
  if (!isRecord(raw) || Object.keys(raw).some((key) => !['rate', 'preAllocatedVUs', 'p95Ms', 'maxFailureRate',
    'levels', 'rampDuration', 'holdDuration', 'stopOnThreshold', 'abortAfter'].includes(key))) {
    throw new Error('Invalid load configuration.');
  }
  const integer = (key: string, fallback: number, max: number): number => {
    const value = raw[key] ?? fallback;
    if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > max) throw new Error('Invalid load.' + key);
    return Number(value);
  };
  const p95 = integer('p95Ms', 2000, 120000);
  const rate = integer('rate', 1, 1000);
  // breakpoint: allocate every account's VU up front. A VU initialised mid-run makes k6 drop iterations meanwhile,
  // which would look like an exhausted pool and stop the run early.
  const pre = integer('preAllocatedVUs', name === 'breakpoint' ? config.students : Math.min(5, config.students), config.students);
  const failureRate = raw.maxFailureRate ?? 0.01;
  if (typeof failureRate !== 'number' || !Number.isFinite(failureRate) || failureRate < 0 || failureRate > 1) throw new Error('Invalid load.maxFailureRate.');
  const ms = durationMs(config.maxDuration, 'maxDuration', 86400000);
  if (ms < 4000) throw new Error('Load duration must be at least 4s.');
  if (raw.stopOnThreshold !== undefined && typeof raw.stopOnThreshold !== 'boolean') throw new Error('Invalid load.stopOnThreshold.');
  const abortMs = durationMs(raw.abortAfter ?? '30s', 'load.abortAfter', 86400000);
  if (raw.stopOnThreshold && abortMs >= ms) throw new Error('load.abortAfter must be shorter than maxDuration.');
  const threshold = (expression: string, delay = abortMs) => raw.stopOnThreshold
    ? {threshold: expression, abortOnFail: true, delayAbortEval: delay + 'ms'} : expression;
  const stepped = isStepped(name);
  const plan = stepped ? ladderPlan(config, name) : [];
  if (!stepped && ['levels', 'rampDuration', 'holdDuration'].some((key) => key in raw)) throw new Error('Ladder fields require SIM_PROFILE=ladder or breakpoint.');
  if (plan.length && raw.stopOnThreshold && abortMs >= plan[0]!.holdMs) throw new Error('load.abortAfter must be shorter than each hold.');
  const part = Math.floor(ms / 4);
  const duration = (n: number) => n + 'ms';
  const max = config.students;
  const low = Math.max(1, Math.floor(max / 4));
  const half = Math.max(1, Math.floor(max / 2));
  const targets = name === 'spike' ? [low, max, low, 0] :
    name === 'stress' || name === 'peak' ? [low, half, max, 0] : [low, max, max, 0];
  const stages = targets.map((target, index) => ({ duration: duration(index === 3 ? ms - part * 3 : part), target }));
  const steppedStages = plan.flatMap((step) => [{duration: duration(step.rampMs), target: step.target},
    {duration: duration(step.holdMs), target: step.target}]);
  const scenario = name === 'ladder'
    ? {executor: 'ramping-vus' as const, startVUs: 0, stages: steppedStages,
      gracefulRampDown: config.gracefulStop, gracefulStop: config.gracefulStop}
    : name === 'breakpoint'
    ? {executor: 'ramping-arrival-rate' as const, startRate: 0, timeUnit: '1m', stages: steppedStages,
      preAllocatedVUs: pre, maxVUs: max, gracefulStop: config.gracefulStop}
    : name === 'arrival'
    ? { executor: 'constant-arrival-rate' as const, rate, timeUnit: '1s', duration: config.maxDuration,
      preAllocatedVUs: pre, maxVUs: max, gracefulStop: config.gracefulStop }
    : name === 'baseline' || name === 'login' || name === 'contention'
      ? { executor: 'constant-vus' as const, vus: max, duration: config.maxDuration, gracefulStop: config.gracefulStop }
      : { executor: 'ramping-vus' as const, startVUs: low, stages,
        gracefulRampDown: config.gracefulStop, gracefulStop: config.gracefulStop };
  // Stepped profiles look for the load at which the system degrades, so one failed student must not end the
  // run: failures are judged as a rate (load.maxFailureRate), overall and per held level. Other profiles keep
  // the strict "no student fails" rule.
  const passRate = Number((1 - failureRate).toFixed(6));
  return {
    scenarios: { students: scenario },
    thresholds: {
      ...(stepped ? {
        students_failed: ['count>=0'],
        checks: [threshold('rate>=' + passRate)],
        student_failure_rate: [threshold('rate<=' + failureRate)],
      } : {students_failed: [threshold('count==0')], checks: [threshold('rate==1')]}),
      ...(name === 'ladder' ? {students_ready: plan.map((step) => threshold('count>=' + step.target, step.holdStartMs + abortMs))} : {}),
      http_req_duration: [threshold('p(95)<' + p95)],
      http_req_failed: [stepped ? 'rate<=1' : threshold('rate<=' + failureRate)],
      ...(stepped ? {api_technical_failed: [threshold('rate<=' + failureRate)]} : {}),
      ...(name === 'arrival' || name === 'breakpoint' ? { dropped_iterations: [threshold('count==0')] } : {}),
      ...Object.fromEntries(plan.flatMap((step) => {
        const tags = '{load_level:' + step.target + ',load_phase:hold}';
        const delay = step.holdStartMs + abortMs;
        return [['http_req_duration' + tags, [threshold('p(95)<' + p95, delay)]],
          ['http_req_failed' + tags, ['rate<=1']],
          ['api_technical_failed' + tags, [threshold('rate<=' + failureRate, delay)]],
          ['student_failure_rate' + tags, [threshold('rate<=' + failureRate, delay)]],
          ['http_reqs' + tags, ['count>=1']]];
      })),
    },
  };
}
