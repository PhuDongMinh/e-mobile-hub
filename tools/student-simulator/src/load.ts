import type { Options } from 'k6/options';
import { durationMs, isRecord, type SimulatorConfig } from './config.ts';

export const scaleLevels = [5, 10, 20, 50, 200, 500, 700, 1000, 1500, 2000] as const;
export const profiles = ['baseline', 'normal', 'peak', 'spike', 'stress', 'arrival', 'hotspot', 'contention', 'login', 'ladder'] as const;
export interface LadderStep { target: number; rampMs: number; holdMs: number; startMs: number; holdStartMs: number; endMs: number }
export function ladderPlan(config: SimulatorConfig): LadderStep[] {
  const raw = config.load;
  if (!isRecord(raw) || !Array.isArray(raw.levels) || !raw.levels.length || raw.levels.length > 20) throw new Error('load.levels must contain 1–20 increasing VU targets.');
  const rampMs = durationMs(raw.rampDuration, 'load.rampDuration', 86400000);
  const holdMs = durationMs(raw.holdDuration, 'load.holdDuration', 86400000);
  let endMs = 0;
  let previous = 0;
  const steps = raw.levels.map((target): LadderStep => {
    if (!Number.isInteger(target) || Number(target) <= previous || Number(target) > config.students) throw new Error('Ladder targets must increase within students/account pool.');
    previous = Number(target);
    const startMs = endMs;
    const holdStartMs = startMs + rampMs;
    endMs = holdStartMs + holdMs;
    return {target: previous, rampMs, holdMs, startMs, holdStartMs, endMs};
  });
  if (previous !== config.students || endMs !== durationMs(config.maxDuration, 'maxDuration', 86400000)) {
    throw new Error('Last ladder target must equal students; maxDuration must equal levels × (rampDuration + holdDuration).');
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
}>, durationMs: number) {
  const levels = ladderPlan(config).map((step) => {
    const tags = '{load_level:' + step.target + ',load_phase:hold}';
    const latency = metrics['http_req_duration' + tags];
    const failures = metrics['http_req_failed' + tags];
    const technical = metrics['api_technical_failed' + tags];
    const requests = metrics['http_reqs' + tags]?.values.count ?? 0;
    const thresholdFailed = [latency, technical].some((metric) =>
      Object.values(metric?.thresholds ?? {}).some((threshold) => !threshold.ok));
    const completeEvidence = [latency, technical].every((metric) =>
      metric && Object.values(metric.thresholds ?? {}).some((threshold) => typeof threshold.ok === 'boolean'));
    const status = !requests ? 'NOT EXECUTED' : thresholdFailed ? 'FAIL' :
      !completeEvidence ? 'INCONCLUSIVE' : durationMs < step.endMs ? 'INCOMPLETE' : 'PASS';
    return {targetVUs: step.target, status, holdStartMs: step.holdStartMs, holdEndMs: step.endMs,
      httpRequests: requests, httpLatencyMs: latency?.values ?? null, httpFailureRate: failures?.values.rate ?? null,
      technicalFailureRate: technical?.values.rate ?? null};
  });
  return {levels, lastPassedLevel: levels.filter((step) => step.status === 'PASS').at(-1)?.targetVUs ?? null,
    firstFailedLevel: levels.find((step) => step.status === 'FAIL')?.targetVUs ?? null};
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
  const pre = integer('preAllocatedVUs', Math.min(5, config.students), config.students);
  const failureRate = raw.maxFailureRate ?? 0.01;
  if (typeof failureRate !== 'number' || !Number.isFinite(failureRate) || failureRate < 0 || failureRate > 1) throw new Error('Invalid load.maxFailureRate.');
  const ms = durationMs(config.maxDuration, 'maxDuration', 86400000);
  if (ms < 4000) throw new Error('Load duration must be at least 4s.');
  if (raw.stopOnThreshold !== undefined && typeof raw.stopOnThreshold !== 'boolean') throw new Error('Invalid load.stopOnThreshold.');
  const abortMs = durationMs(raw.abortAfter ?? '30s', 'load.abortAfter', 86400000);
  if (raw.stopOnThreshold && abortMs >= ms) throw new Error('load.abortAfter must be shorter than maxDuration.');
  const threshold = (expression: string, delay = abortMs) => raw.stopOnThreshold
    ? {threshold: expression, abortOnFail: true, delayAbortEval: delay + 'ms'} : expression;
  const plan = name === 'ladder' ? ladderPlan(config) : [];
  if (name !== 'ladder' && ['levels', 'rampDuration', 'holdDuration'].some((key) => key in raw)) throw new Error('Ladder fields require SIM_PROFILE=ladder.');
  if (plan.length && raw.stopOnThreshold && abortMs >= plan[0]!.holdMs) throw new Error('load.abortAfter must be shorter than each hold.');
  const part = Math.floor(ms / 4);
  const duration = (n: number) => n + 'ms';
  const max = config.students;
  const low = Math.max(1, Math.floor(max / 4));
  const half = Math.max(1, Math.floor(max / 2));
  const targets = name === 'spike' ? [low, max, low, 0] :
    name === 'stress' || name === 'peak' ? [low, half, max, 0] : [low, max, max, 0];
  const stages = targets.map((target, index) => ({ duration: duration(index === 3 ? ms - part * 3 : part), target }));
  const scenario = name === 'ladder'
    ? {executor: 'ramping-vus' as const, startVUs: 0,
      stages: plan.flatMap((step) => [{duration: duration(step.rampMs), target: step.target}, {duration: duration(step.holdMs), target: step.target}]),
      gracefulRampDown: config.gracefulStop, gracefulStop: config.gracefulStop}
    : name === 'arrival'
    ? { executor: 'constant-arrival-rate' as const, rate, timeUnit: '1s', duration: config.maxDuration,
      preAllocatedVUs: pre, maxVUs: max, gracefulStop: config.gracefulStop }
    : name === 'baseline' || name === 'login' || name === 'contention'
      ? { executor: 'constant-vus' as const, vus: max, duration: config.maxDuration, gracefulStop: config.gracefulStop }
      : { executor: 'ramping-vus' as const, startVUs: low, stages,
        gracefulRampDown: config.gracefulStop, gracefulStop: config.gracefulStop };
  return {
    scenarios: { students: scenario },
    thresholds: {
      students_failed: [threshold('count==0')], checks: [threshold('rate==1')],
      ...(plan.length ? {students_ready: plan.map((step) => threshold('count>=' + step.target, step.holdStartMs + abortMs))} : {}),
      http_req_duration: [threshold('p(95)<' + p95)],
      http_req_failed: [name === 'ladder' ? 'rate<=1' : threshold('rate<=' + failureRate)],
      ...(name === 'ladder' ? {api_technical_failed: [threshold('rate<=' + failureRate)]} : {}),
      ...(name === 'arrival' ? { dropped_iterations: [threshold('count==0')] } : {}),
      ...Object.fromEntries(plan.flatMap((step) => {
        const tags = '{load_level:' + step.target + ',load_phase:hold}';
        const delay = step.holdStartMs + abortMs;
        return [['http_req_duration' + tags, [threshold('p(95)<' + p95, delay)]],
          ['http_req_failed' + tags, ['rate<=1']],
          ['api_technical_failed' + tags, [threshold('rate<=' + failureRate, delay)]], ['http_reqs' + tags, ['count>=1']]];
      })),
    },
  };
}
