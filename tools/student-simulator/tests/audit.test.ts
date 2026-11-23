import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReport } from '../src/audit/report.ts';
import { inspectDb, overlaps, type Row } from '../src/audit/invariants.ts';

const runId = 'audit-test';
const a = 'student-a';
const b = 'student-b';
const booking = { id: 'charge-a', code: 'CHG-A', parkingId: 'park-a', slotId: 'slot1', chargerId: 'charger1',
  status: 'COMPLETED', parkingStatus: 'COMPLETED', checkedIn: true, checkedOut: true, sessionId: 'session-a',
  activeFrom: 125, activeUntil: 140 };
const db = (capturedAt: number) => ({
  version: 1, database: 'fixture', serverStartedAt: '2026-01-01T00:00:00Z', capturedAt,
  hubs: [{ id: 'h1', capacity: 1 }], spaces: [{ id: 'slot1', hubId: 'h1', status: 'AVAILABLE' }],
  chargers: [{ id: 'charger1', hubId: 'h1', slotId: 'slot1', status: 'AVAILABLE' }],
  vehicles: [{ id: 'v1', slotId: null, hubId: null, status: 'AVAILABLE' }],
  holds: [] as Row[], trips: [] as Row[], parking: [] as Row[], charging: [] as Row[],
});
const event = (name: string, at: number, fields: Row = {}) => ({ event: name, at, runId, ...fields });
const metrics = { runId, planned: 1, status: 'completed', httpRequests: 15, metrics: { checks: { values: { rate: 1 },
  thresholds: { 'rate==1': { ok: true } } },
  students_ready: { thresholds: { 'count==1': { ok: true } } },
  students_finished: { thresholds: { 'count==1': { ok: true } } },
  students_failed: { thresholds: { 'count==0': { ok: true } } },
} };
const good = () => [
  event('run.started', 100, { students: 1 }),
  event('audit.student_started', 101, { accountId: a }),
  event('audit.snapshot', 110, { accountId: a, side: 'before', active: [] }),
  event('journey.started', 111, { accountId: a, action: 'charging', step: 1 }),
  event('audit.operation', 112, { accountId: a, step: 1, phase: 'dispatch', id: 1, operation: 'charging.create' }),
  event('audit.operation', 113, { accountId: a, step: 1, phase: 'response', id: 1, operation: 'charging.create', outcome: 'acknowledged' }),
  event('journey.finished', 141, { accountId: a, action: 'charging', step: 1, outcome: 'completed', booking }),
  event('audit.snapshot', 142, { accountId: a, side: 'after', active: [] }),
  event('audit.student_finished', 144, { accountId: a }),
];

test('load audit treats planned VUs as a ceiling and keeps performance separate from missing DB evidence', () => {
  const loadMetrics = { ...metrics, planned: 20, config: {profile: 'normal'}, iterationStarts: 3, iterationFinishes: 3,
    incomplete: 0, droppedIterations: 0, httpRps: 12,
    metrics: { ...metrics.metrics,
      http_req_duration: {thresholds: {'p(95)<2000': {ok: true}}},
      http_req_failed: {thresholds: {'rate<=0.05': {ok: true}}},
    } };
  const report = buildReport(runId, {events: good(), metrics: loadMetrics, malformedLines: 0});
  assert.equal(report.metrics.performance.status, 'PASS');
  assert.equal(report.metrics.httpRps, 12);
  assert.equal(report.status, 'INCONCLUSIVE');
  assert.ok(!report.gaps.some((gap) => gap.includes('configured work')));
  const failed = buildReport(runId, {events: good(), malformedLines: 0, metrics: {...loadMetrics,
    metrics: {...loadMetrics.metrics, http_req_duration: {thresholds: {'p(95)<2000': {ok: false}}}}}});
  assert.equal(failed.metrics.performance.status, 'FAIL');
});

test('audit passes observed rules with complete, clean evidence and marks absent database evidence inconclusive', () => {
  const input = { events: good(), malformedLines: 0, metrics };
  assert.equal(buildReport(runId, input).status, 'INCONCLUSIVE');
  const report = buildReport(runId, { ...input, beforeDb: db(90), afterDb: db(150) });
  assert.equal(report.status, 'PASS');
  assert.ok(report.rules.every((row) => row.status === 'PASS'));
  assert.equal(report.metrics.thresholds[0]?.passed, true);
  assert.equal(buildReport(runId, { ...input, beforeDb: db(105), afterDb: db(150) }).database, null);
  assert.equal(buildReport(runId, { ...input, events: [], metrics: {} }).status, 'NOT EXECUTED');
});

test('audit detects duplicate claims, overlap, over-capacity and bad trip links with record IDs', () => {
  const sample = db(150);
  sample.holds.push({ id: 'hld1', accountId: a, vehicleId: 'v1' });
  sample.trips.push({ id: 'trip1', accountId: a, vehicleId: 'v1', reservationId: 'other-hold',
    reservationAccountId: b, reservationVehicleId: 'v1', reservationStatus: 'CHECKED_IN' });
  sample.parking.push({ id: 'p1', accountId: a, hubId: 'h1', slotId: 'slot1', status: 'CHECKED_IN', start: 100, end: 200 },
    { id: 'p2', accountId: b, hubId: 'h1', slotId: 'slot1', status: 'CHECKED_IN', start: 120, end: 210 });
  const report = buildReport(runId, { events: good(), malformedLines: 0, metrics, beforeDb: db(90), afterDb: sample });
  assert.equal(report.status, 'FAIL');
  for (const id of ['allocation', 'schedule', 'capacity', 'trip_link']) {
    const check = report.rules.find((rule) => rule.id === id);
    assert.equal(check?.status, 'FAIL');
    assert.ok(check?.findings[0]?.ids.length);
  }
  assert.deepEqual(inspectDb(sample).findings.schedule[0]?.ids, ['slot1', 'p1', 'p2']);
  const preexisting = buildReport(runId, { events: good(), malformedLines: 0, metrics,
    beforeDb: { ...sample, capturedAt: 90 }, afterDb: sample });
  assert.equal(preexisting.status, 'INCONCLUSIVE');
  assert.equal(preexisting.rules.find((rule) => rule.id === 'allocation')?.status, 'INCONCLUSIVE');
});

test('audit detects terminal bundle, ownership and release mismatch and treats adjacent windows as valid', () => {
  assert.deepEqual(overlaps([{ id: 'a', slot: 's', start: 1, end: 2 },
    { id: 'b', slot: 's', start: 2, end: 3 }], 'slot', 'OVERLAP'), []);
  const events = good();
  const end = events.find((row) => row.event === 'journey.finished')!;
  Object.assign(end, { booking: { ...booking, parkingStatus: 'CHECKED_IN' } });
  const after = events.find((row) => (row as Row).side === 'after')!;
  Object.assign(after, { active: [{ type: 'charging', id: 'charge-a', status: 'CHARGING' }] });
  events.push(event('audit.snapshot', 120, { side: 'before', accountId: b, active: [{ type: 'charging', id: 'charge-a' }] }));
  const report = buildReport(runId, { events, malformedLines: 0, metrics });
  for (const id of ['bundle', 'ownership', 'release']) {
    assert.equal(report.rules.find((rule) => rule.id === id)?.status, 'FAIL');
  }
  assert.equal(report.newActive[0]?.id, 'charge-a');
});

test('audit keeps operation and record IDs when a VU is interrupted or a write response is missing', () => {
  const events = good().slice(0, 5);
  events.push(event('journey.progress', 114, { accountId: a, action: 'charging', step: 1,
    stage: 'reserved', reservationId: 'charge-a', slotId: 'slot1' }));
  const report = buildReport(runId, { events, malformedLines: 0, metrics });
  assert.equal(report.status, 'INCONCLUSIVE');
  assert.deepEqual(report.incompleteAccounts, [a]);
  assert.equal(report.interruptedJourneys[0]?.reservationId, 'charge-a');
  assert.equal(report.unresolved[0]?.operationId, a + ':1');
  assert.equal(report.unresolved[0]?.outcome, 'no_response');
});

test('audit distinguishes a stuck occupied slot from a slot claimed by another student', () => {
  const after = db(150);
  after.spaces[0]!.status = 'OCCUPIED';
  const input = { events: good(), malformedLines: 0, metrics, beforeDb: db(90), afterDb: after };
  const failed = buildReport(runId, input);
  assert.equal(failed.rules.find((rule) => rule.id === 'resource_release')?.findings[0]?.code,
    'PARKING_STATUS_WITHOUT_ACTIVE_CLAIM');
  after.parking.push({ id: 'other', accountId: b, hubId: 'h1', slotId: 'slot1', status: 'CHECKED_IN',
    start: 143, end: 180 });
  assert.equal(buildReport(runId, input).rules.find((rule) => rule.id === 'resource_release')?.status, 'PASS');
});
