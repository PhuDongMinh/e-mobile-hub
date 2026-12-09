import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_PLAN, judge, levelConfig, nextOffset, parsePlan, peakCpu, recommend, type RunSummary } from '../scripts/capacity/judge.ts';

const finished = { exitCode: 0, stopped: false, message: null };
function summary(p95: number, errorRate: number, extra: Partial<RunSummary> = {}, connectFailed = 0): RunSummary {
  return { planned: 100, uniqueStudentsReady: 100, httpRps: 50, technicalFailureRate: errorRate, httpLatencyMs: { 'p(95)': p95 },
    apiFailureClasses: { timeout: 100 * errorRate }, journeys: { attempts: 200, outcomes: { completed: 180 } },
    metrics: { api_connect_failed: { values: { count: connectFailed } } }, ...extra };
}

test('capacity: verdict follows latency and error limits', () => {
  assert.equal(judge(finished, summary(300, 0)).verdict, 'good');
  assert.equal(judge(finished, summary(1500, 0)).verdict, 'near');
  assert.equal(judge(finished, summary(300, 0.03)).verdict, 'near');
  assert.equal(judge({ ...finished, exitCode: 99 }, summary(4000, 0)).verdict, 'overload');
  assert.equal(judge({ ...finished, exitCode: 99 }, summary(300, 0.4)).verdict, 'overload');
});

test('capacity: a degraded hold phase is not hidden by fast requests elsewhere', () => {
  const hold = summary(200, 0.02, { scale: { levels: [{ technicalFailureRate: 1, studentFailureRate: 1, httpLatencyMs: { 'p(95)': 27 } }] } });
  assert.equal(judge({ ...finished, exitCode: 99 }, hold).verdict, 'overload');
});

test('capacity: refused connections and other non-capacity failures are not called overload', () => {
  // Shape of the real 200 VU run: fast answers, but about half of the students could not open a connection.
  assert.equal(judge({ ...finished, exitCode: 99 }, summary(117, 0.2, {}, 18)).verdict, 'blocked');
  // Shape of the real 2,000 VU run: connected, then waited for the server until the timeout.
  assert.equal(judge({ ...finished, exitCode: 99 }, summary(5000, 0.69, {}, 2)).verdict, 'overload');
  assert.equal(judge({ ...finished, exitCode: 98 }, summary(300, 0)).verdict, 'k6_limit');
  assert.equal(judge({ ...finished, stopped: true }, summary(300, 0)).verdict, 'stopped');
  assert.equal(judge({ exitCode: 2, stopped: false, message: 'thiếu cấu hình' }, null).reason, 'thiếu cấu hình');
  const iot = judge({ ...finished, exitCode: 99 }, summary(300, 0, { journeys: { attempts: 200, outcomes: { blocked_return: 9 } } }));
  assert.equal(iot.verdict, 'review');
  assert.match(iot.reason, /máy IoT/);
});

test('capacity: warns when students did little work', () => {
  assert.match(judge(finished, summary(300, 0, { journeys: { attempts: 60, outcomes: { insufficient_time: 30 } } })).warning ?? '', /30 hành trình/);
});

test('capacity: recommendation stops at the first degraded level', () => {
  const level = (vus: number, verdict: Parameters<typeof recommend>[0][number]['verdict']) => ({ vus, verdict });
  assert.deepEqual(recommend([level(500, 'overload'), level(50, 'good'), level(200, 'good'), level(300, 'near')]),
    { suitable: 200, near: 300, overload: 500, inconclusive: [], inconsistent: false });
  assert.deepEqual(recommend([level(50, 'good'), level(200, 'blocked'), level(300, 'good')]),
    { suitable: 300, near: null, overload: null, inconclusive: [200], inconsistent: false });
  const noisy = recommend([level(50, 'good'), level(200, 'overload'), level(300, 'good')]);
  assert.equal(noisy.suitable, 50);
  assert.equal(noisy.inconsistent, true);
  assert.equal(recommend([level(50, 'overload')]).suitable, null);
});

test('capacity: plan validation, ramp pacing, account rotation and CPU peak', () => {
  assert.deepEqual(parsePlan({ levels: [200, 50, 50] }).levels, [50, 200]);
  assert.throws(() => parsePlan({ levels: [] }));
  assert.throws(() => parsePlan({ levels: [2500] }), /2000 tài khoản/);
  assert.throws(() => parsePlan({ levels: ['1; rm -rf /'] }));
  const config = levelConfig({ students: 50, load: { abortAfter: '30s' } }, 1000, DEFAULT_PLAN);
  assert.equal(config.maxDuration, '550s');
  assert.deepEqual({ ...(config.load as object) }, { abortAfter: '30s', p95Ms: 2000, maxFailureRate: 0.05, preAllocatedVUs: 5,
    levels: [1000], rampDuration: '250s', holdDuration: '300s' });
  assert.equal(nextOffset(null, 50, 2000), 0);
  assert.equal(nextOffset({ offset: 300, vus: 200 }, 1000, 2000), 500);
  assert.equal(nextOffset({ offset: 500, vus: 1000 }, 1200, 2000), 0);
  assert.equal(peakCpu('10:00:01,a,50.5%,1MiB / 2GiB\n10:00:01,b,100%,1MiB\n10:00:06,a,20%,1MiB\n'), 151);
  assert.equal(peakCpu(''), null);
});
