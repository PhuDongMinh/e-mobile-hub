import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {parseConfig} from '../src/config.ts';
import {loadOptions, profiles} from '../src/load.ts';
import {failureClass, journeySummary, performanceSummary} from '../src/performance.ts';
const raw = JSON.parse(await readFile(new URL('../config/mixed.json',import.meta.url),'utf8'));
test('load profiles cap allocation at the account pool and reject invalid thresholds', () => {
  const config=parseConfig(raw,{});
  for(const profile of profiles) assert.ok(loadOptions(config,profile).scenarios?.students);
  assert.throws(()=>loadOptions({...config,load:{preAllocatedVUs:6}},'arrival'));
  assert.throws(()=>loadOptions({...config,load:{maxFailureRate:2}},'baseline'));
  assert.throws(()=>loadOptions(config,'unknown'));
  assert.equal(loadOptions(config,'arrival').scenarios?.students?.executor,'constant-arrival-rate');
  assert.equal(loadOptions(config,'spike').scenarios?.students?.executor,'ramping-vus');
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
