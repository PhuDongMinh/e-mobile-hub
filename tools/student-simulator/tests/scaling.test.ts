import assert from 'node:assert/strict';
import test from 'node:test';
import { calibrate, compare, fitLine, forecast, holdWindow, idleLoopShare, measuredNeed, measureLevels, plannedVus, predictLocal, predictNeed,
  toSample, total, type Level, type Plan, type RawSample, type Sample } from '../scripts/scaling/model.ts';

const near = (actual: number, expected: number): void => assert.ok(Math.abs(actual - expected) < 1e-6, actual + ' ≠ ' + expected);
/** Máy giả: mỗi request tốn `cost` nhân-giây, mỗi VU tốn 1 MB. */
function level(vus: number, cost: number, base: { cpu: number; ram: number }, extra: Partial<Level> = {}): Level {
  const rps = vus * 2;
  const cpu = base.cpu + cost * rps;
  return { vus, rps, cpu, cpuBackend: cpu / 2, ram: base.ram + vus, hostOtherMb: 500, p95Ms: 100, errorRate: 0, complete: true, ...extra };
}
const vpsBase = { cpu: 0.1, ram: 1000 };
const localBase = { cpu: 0.05, ram: 800 };
const vps = [25, 50, 75, 100].map((vus) => level(vus, 0.01, vpsBase));
const law = () => { const result = forecast(vps, { cpu: 0.1, cpuBackend: 0.05 }); assert.ok(result.ok); return result.value; };
const local = (top: Partial<Level> = {}) => [...[50, 100].map((vus) => level(vus, 0.004, localBase)), level(1000, 0.004, localBase, top)];
const machine = (levels: Level[]) => { const result = calibrate(law(), levels, { cpu: 0.05, cpuBackend: 0.02 }); assert.ok(result.ok); return result.value; };

test('scaling: a machine that follows the law is predicted exactly, in local and VPS units', () => {
  const k = machine(local());
  near(k.k, 0.4);
  const [top] = compare(law(), k, local());
  assert.equal(top!.vus, 1000);
  near(top!.cpu.diff, 0);
  near(top!.ram.diff, 0);
  // 2.000 request/giây × 0,01 nhân + 0,1 nền = 20,1 nhân VPS, cả khi tính từ số đo local.
  near(predictNeed(law(), 1000).cpuUsed, 20.1);
  near(measuredNeed(law(), k, local()[2]!).cpuUsed, 20.1);
  assert.equal(predictNeed(law(), 1000).cores, 29);
  assert.equal(law().ramFlat, false);
});

test('scaling: the validation level never changes the prediction', () => {
  const normal = machine(local());
  const odd = machine(local({ cpu: 99, ram: 99_999, rps: 1 }));
  assert.deepEqual(odd, normal);
  const [top] = compare(law(), odd, local({ cpu: 99, ram: 99_999 }));
  assert.equal(top!.cpu.pass, false);
  assert.equal(top!.ram.pass, false);
});

test('scaling: separates a wrong load guess from a wrong CPU law', () => {
  const levels = local({ rps: 1000, cpu: localBase.cpu + 0.004 * 1000 });
  const [top] = compare(law(), machine(levels), levels);
  assert.equal(top!.cpu.pass, false);
  near(top!.cpuAtRealRps.diff, 0);
});

test('scaling: overloaded or unfinished levels are not used to learn the law', () => {
  const idle = { cpu: 0.1, cpuBackend: 0.05 };
  assert.equal(forecast(vps.slice(0, 2), idle).ok, false);
  assert.equal(forecast(vps.map((row) => ({ ...row, complete: row.vus < 75 })), idle).ok, false);
  const result = forecast([...vps.slice(0, 3), { ...vps[3]!, p95Ms: 4000, cpu: 4 }], idle);
  assert.ok(result.ok);
  assert.equal(result.value.maxVus, 75);
  near(result.value.cpu.b, 0.01);
  assert.equal(forecast(vps, null).ok, false);
  assert.equal(calibrate(law(), local().slice(1), { cpu: 0.05, cpuBackend: 0.02 }).ok, false);
});

test('scaling: CPU comes from counter differences and a restarted container is rejected', () => {
  const raw = (at: number, cpu: number, ram = 100): RawSample => ({ at, clockMs: at, hostUsedMb: 900, containers: [
    { name: 'e-mobile-hub-backend-1-1', cpuUsec: cpu, ramBytes: ram * 1048576 }, { name: 'pg-18-alpine', cpuUsec: cpu / 2, ramBytes: 200 * 1048576 }] });
  const sample = toSample(raw(10_000, 1_000_000), raw(15_000, 6_000_000), 10_000)!;
  near(sample.t, 5);
  near(sample.cpu.backend, 1);
  near(sample.cpu.postgres, 0.5);
  near(total(sample.ram), 300);
  near(sample.hostOtherMb, 600);
  assert.equal(toSample(raw(10_000, 6_000_000), raw(15_000, 1_000_000), 0), null);
  assert.equal(toSample(raw(10_000, 1), { ...raw(15_000, 2), containers: [] }, 0), null);
});

test('scaling: levels use only samples from their own hold period', () => {
  const plan: Plan = { levels: [10, 20], rampSeconds: 60, holdSeconds: 120 };
  assert.deepEqual(holdWindow(plan, 1), { start: 240, end: 360 });
  assert.equal(plannedVus(plan, 30), 5);
  assert.equal(plannedVus(plan, 100), 10);
  assert.equal(plannedVus(plan, 210), 15);
  assert.equal(plannedVus(plan, 999), 20);
  const samples = Array.from({ length: 72 }, (_, index): Sample => {
    const t = (index + 1) * 5;
    const cpu = t > 240 ? 2 : t > 180 ? 50 : t > 60 ? 1 : 50;
    return { t, cpu: { backend: cpu, postgres: 0, other: 0 }, ram: { backend: t, postgres: 0, other: 0 }, hostOtherMb: 1 };
  });
  const http = [10, 20].map((targetVUs) => ({ targetVUs, httpRequests: targetVUs * 120, httpLatencyMs: { 'p(95)': 50 }, technicalFailureRate: 0 }));
  const levels = measureLevels(plan, samples, http, 360);
  assert.deepEqual(levels.map((row) => [row.vus, row.rps, row.cpu, row.complete]), [[10, 10, 1, true], [20, 20, 2, true]]);
  assert.equal(measureLevels(plan, samples, http, 300)[1]!.complete, false);
});

test('scaling: a fixed CPU cost under load does not bend the slope, and flat RAM predicts a flat line', () => {
  // Có tải là thêm ngay 0,5 nhân trên VPS và 0,2 nhân trên local; phần tăng theo request vẫn giữ tỷ lệ 0,4.
  const result = forecast(vps.map((row) => ({ ...row, cpu: row.cpu + 0.5, ram: 1000 - row.vus })), { cpu: 0.1, cpuBackend: 0.05 });
  assert.ok(result.ok);
  near(result.value.cpu.b, 0.01);
  assert.equal(result.value.ramFlat, true);
  near(result.value.ram.a + result.value.ram.b * 1000, 1000 - 62.5);
  const levels = local().map((row) => ({ ...row, cpu: row.cpu + 0.2 }));
  const k = calibrate(result.value, levels, { cpu: 0.05, cpuBackend: 0.02 });
  assert.ok(k.ok);
  near(k.value.k, 0.4);
  near(compare(result.value, k.value, levels)[0]!.cpu.diff, 0);
});

test('scaling: line fit and idle loop share', () => {
  const line = fitLine([[1, 3], [2, 5], [3, 7]]);
  near(line.a, 1);
  near(line.b, 2);
  near(idleLoopShare({ ride: { completed: 1 }, state: { skipped_busy: 3 } }), 0.75);
  assert.equal(idleLoopShare({}), 0);
  near(predictLocal(law(), machine(local()), 100).rps, 200);
});
