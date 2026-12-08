import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {parseConfig} from '../src/config.ts';
import {isStepped, ladderPlan, ladderSummary, ladderTags, loadOptions, profiles, scaleLevels} from '../src/load.ts';
import {failureClass, journeySummary, performanceSummary} from '../src/performance.ts';
const raw = JSON.parse(await readFile(new URL('../config/mixed.json',import.meta.url),'utf8'));
test('load profiles cap allocation at the account pool and reject invalid thresholds', () => {
  const config=parseConfig(raw,{});
  for(const profile of profiles.filter((name)=>!isStepped(name))) assert.ok(loadOptions(config,profile).scenarios?.students);
  assert.throws(()=>loadOptions({...config,load:{preAllocatedVUs:6}},'arrival'));
  assert.throws(()=>loadOptions({...config,load:{maxFailureRate:2}},'baseline'));
  assert.throws(()=>loadOptions(config,'unknown'));
  assert.equal(loadOptions(config,'arrival').scenarios?.students?.executor,'constant-arrival-rate');
  assert.equal(loadOptions(config,'spike').scenarios?.students?.executor,'ramping-vus');
});

test('scale presets cover all requested user levels with consistent mixed behavior and bounded ramps', async () => {
  let behavior: unknown;
  for (const students of scaleLevels) {
    const input = JSON.parse(await readFile(new URL('../config/scale/users-' + students + '.json', import.meta.url), 'utf8'));
    const config = parseConfig(input, {});
    assert.equal(config.students, students);
    assert.equal(ladderPlan(config)[0]?.target, students);
    assert.equal(loadOptions(config, 'ladder').scenarios?.students?.executor, 'ramping-vus');
    if (behavior) assert.deepEqual(config.mixed, behavior);
    behavior = config.mixed;
  }
});

test('ladder rejects invalid budgets and targets and reports an unvisited level separately from a failed level', () => {
  const config = {...parseConfig(raw, {}), students: 2, maxDuration: '8s',
    load: {levels: [1, 2], rampDuration: '1s', holdDuration: '3s', stopOnThreshold: true, abortAfter: '1s'}};
  const plan = ladderPlan(config);
  assert.deepEqual(ladderTags(plan, 500), {load_level: '1', load_phase: 'ramp'});
  assert.deepEqual(ladderTags(plan, 1500), {load_level: '1', load_phase: 'hold'});
  assert.deepEqual(ladderTags(plan, 4500), {load_level: '2', load_phase: 'ramp'});
  assert.deepEqual(ladderTags(plan, 8500), {load_level: '2', load_phase: 'grace'});
  assert.throws(()=>ladderPlan({...config,maxDuration:'9s'}));
  assert.throws(()=>ladderPlan({...config,load:{...config.load,levels:[2,1]}}));
  assert.throws(()=>loadOptions({...config,load:{...config.load,abortAfter:'3s'}},'ladder'));
  const result = ladderSummary(config, {
    'http_reqs{load_level:1,load_phase:hold}': {values:{count: 2}},
    'http_req_duration{load_level:1,load_phase:hold}': {values:{'p(95)':3000},thresholds:{'p(95)<2000':{ok:false}}},
  },3000);
  assert.equal(result.firstFailedLevel, 1);
  assert.equal(result.lastPassedLevel, null);
  assert.equal(result.levels[1]?.status, 'NOT EXECUTED');
  assert.equal(ladderSummary(config, {'http_reqs{load_level:1,load_phase:hold}': {values: {count: 2}}}, 8000)
    .levels[0]?.status, 'INCONCLUSIVE');
});

test('stepped profiles stop on a student failure rate, not on the first failed student', () => {
  const base = parseConfig(raw, {});
  const ladder = {...base, students: 2, maxDuration: '8s',
    load: {levels: [1, 2], rampDuration: '1s', holdDuration: '3s', stopOnThreshold: true, abortAfter: '1s', maxFailureRate: 0.05}};
  const t = loadOptions(ladder, 'ladder').thresholds!;
  assert.deepEqual(t.students_failed, ['count>=0']);
  assert.deepEqual(t.checks, [{threshold: 'rate>=0.95', abortOnFail: true, delayAbortEval: '1000ms'}]);
  assert.deepEqual(t.student_failure_rate, [{threshold: 'rate<=0.05', abortOnFail: true, delayAbortEval: '1000ms'}]);
  assert.deepEqual(t['student_failure_rate{load_level:2,load_phase:hold}'],
    [{threshold: 'rate<=0.05', abortOnFail: true, delayAbortEval: '6000ms'}]);
  // Non-stepped profiles keep the strict rule.
  const baseline = loadOptions({...base, load: {stopOnThreshold: true, abortAfter: '1s'}}, 'baseline').thresholds!;
  assert.deepEqual(baseline.students_failed, [{threshold: 'count==0', abortOnFail: true, delayAbortEval: '1000ms'}]);
  assert.equal(baseline.student_failure_rate, undefined);
  // A level that failed only on the student failure rate is reported as the failed level.
  const result = ladderSummary(ladder, {
    'http_reqs{load_level:1,load_phase:hold}': {values: {count: 5}},
    'http_req_duration{load_level:1,load_phase:hold}': {values: {'p(95)': 10}, thresholds: {'p(95)<2000': {ok: true}}},
    'api_technical_failed{load_level:1,load_phase:hold}': {values: {rate: 0}, thresholds: {'rate<=0.05': {ok: true}}},
    'student_failure_rate{load_level:1,load_phase:hold}': {values: {rate: 0.5}, thresholds: {'rate<=0.05': {ok: false}}},
  }, 3000);
  assert.equal(result.firstFailedLevel, 1);
  assert.equal(result.levels[0]?.studentFailureRate, 0.5);
});

test('breakpoint ramps journeys per minute on an arrival-rate executor capped at the account pool', () => {
  const config = {...parseConfig(raw, {}), students: 3, maxDuration: '8s',
    load: {levels: [60, 600], rampDuration: '1s', holdDuration: '3s', stopOnThreshold: true, abortAfter: '1s'}};
  // Rates are not bounded by students, and the last level need not equal students.
  assert.deepEqual(ladderPlan(config, 'breakpoint').map((step) => step.target), [60, 600]);
  assert.throws(() => ladderPlan(config, 'ladder'));
  assert.throws(() => ladderPlan({...config, load: {...config.load, levels: [600, 60]}}, 'breakpoint'));
  const options = loadOptions(config, 'breakpoint');
  const scenario = options.scenarios?.students as unknown as Record<string, unknown>;
  assert.equal(scenario.executor, 'ramping-arrival-rate');
  assert.equal(scenario.timeUnit, '1m');
  assert.equal(scenario.maxVUs, 3);
  assert.equal(scenario.preAllocatedVUs, 3);
  assert.deepEqual(scenario.stages, [{duration: '1000ms', target: 60}, {duration: '3000ms', target: 60},
    {duration: '1000ms', target: 600}, {duration: '3000ms', target: 600}]);
  const t = options.thresholds!;
  assert.ok(t.dropped_iterations && t.student_failure_rate && t.api_technical_failed);
  assert.equal(t.students_ready, undefined);
  const summary = ladderSummary(config, {
    'http_reqs{load_level:60,load_phase:hold}': {values: {count: 4}},
    'http_req_duration{load_level:60,load_phase:hold}': {values: {'p(95)': 10}, thresholds: {'p(95)<2000': {ok: true}}},
    'api_technical_failed{load_level:60,load_phase:hold}': {values: {rate: 0}, thresholds: {'rate<=0.01': {ok: true}}},
    dropped_iterations: {values: {count: 2}},
  }, 4500, 'breakpoint');
  assert.equal(summary.unit, 'journeys per minute');
  assert.equal(summary.lastPassedLevel, 60);
  assert.equal(summary.levels[0] && 'targetJourneysPerMinute' in summary.levels[0], true);
  assert.equal(summary.levels[1]?.status, 'NOT EXECUTED');
  assert.equal(summary.vuPoolExhausted, true);
});

test('performance summary preserves per-operation percentiles and separates failures from business outcomes', () => {
  assert.equal(failureClass('http', 401), 'auth');
  assert.equal(failureClass('http', 429), 'rate_limit');
  assert.equal(failureClass('http', 503), 'server');
  assert.equal(failureClass('http', 409), 'conflict');
  assert.equal(failureClass('timeout', 0), 'timeout');
  assert.equal(failureClass('contract', 200), 'contract');
  const summary = performanceSummary({ api_requests_parking_create: {values: {count: 3}},
    api_latency_parking_create: {values: {med: 10, 'p(95)': 40, 'p(99)': 50}},
    api_failure_conflict: {values: {count: 1}} });
  assert.deepEqual(summary.operations['parking.create'], {requests: 3, latencyMs: {med: 10, 'p(95)': 40, 'p(99)': 50}});
  assert.equal(summary.apiFailureClasses.conflict, 1);
  assert.equal(summary.operations['auth.login'], undefined);
  assert.deepEqual(journeySummary({parking: {completed: 1, cancelled: 1}, state: {skipped_busy: 2}}),
    {attempts: 2, outcomes: {completed: 1, cancelled: 1}, completionRate: 0.5});
});

test('all bundled load configs compile to bounded native k6 workloads', async () => {
  for (const profile of profiles) {
    const input = JSON.parse(await readFile(new URL('../config/load-' + profile + '.json', import.meta.url), 'utf8'));
    const config = parseConfig(input, {});
    const scenario = loadOptions(config, profile).scenarios?.students;
    assert.ok(scenario);
    if (scenario.executor === 'ramping-vus') {
      assert.ok(scenario.stages.every((stage) => stage.target <= config.students));
    }
    if (scenario.executor === 'ramping-arrival-rate') assert.ok((scenario.maxVUs ?? 0) <= config.students);
  }
});
