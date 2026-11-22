import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {parseConfig} from '../src/config.ts';
import {ladderPlan, ladderSummary, ladderTags, loadOptions, profiles, scaleLevels} from '../src/load.ts';
import {failureClass, journeySummary, performanceSummary} from '../src/performance.ts';
const raw = JSON.parse(await readFile(new URL('../config/mixed.json',import.meta.url),'utf8'));
test('load profiles cap allocation at the account pool and reject invalid thresholds', () => {
  const config=parseConfig(raw,{});
  for(const profile of profiles.filter((name)=>name!=='ladder')) assert.ok(loadOptions(config,profile).scenarios?.students);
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
  }
});
