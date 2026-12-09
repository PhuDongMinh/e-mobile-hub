import { classifyDb, dbChecks, group, inspectDb, instant, num, overlaps, record, records, resourceLeaks, str, validSnapshot,
  type Finding, type Row, type Rule, type Verdict } from './invariants.ts';

const terminal = new Set(['completed', 'cancelled', 'no_show', 'reported']);
const bookingStatus: Record<string, string> = { completed: 'COMPLETED', cancelled: 'CANCELLED', no_show: 'EXPIRED' };
const shortage = new Set(['uncertain', 'unfinished', 'blocked_return']);
const activeKey = (item: Row): string => str(item.type) + ':' + str(item.id);
const operationKey = (row: Row): string => str(row.accountId) + ':' + row.id;
const stepKey = (row: Row): string => str(row.accountId) + ':' + row.step + ':' + str(row.action);

function ref(row: Row): Row {
  const booking = record(row.booking);
  return {
    accountId: row.accountId, step: row.step, action: row.action, stage: row.stage, reason: row.reason,
    reservationId: row.reservationId ?? booking.id, bookingCode: row.bookingCode ?? booking.code,
    parkingReservationId: row.parkingReservationId ?? booking.parkingId,
    tripId: row.tripId, vehicleId: row.vehicleId, slotId: row.slotId ?? booking.slotId,
    chargerId: row.chargerId ?? booking.chargerId, incidentId: row.incidentId,
    hubId: row.hubId ?? booking.hubId, targetId: row.targetId, at: row.at,
  };
}

function rule(id: string, basis: string, findings: Finding[], observed: boolean, partial = false): Rule {
  const status = findings.length ? 'FAIL' : partial ? 'INCONCLUSIVE' : observed ? 'PASS' : 'NOT EXECUTED';
  return { id, status, basis, findings };
}

export interface AuditInput {
  events: Row[];
  malformedLines: number;
  metrics: Row;
  beforeDb?: unknown;
  afterDb?: unknown;
}

function widths(row: Row): Row[] {
  if (row.action === 'ride') {
    return [{ id: row.tripId, resource: 'vehicle:' + str(row.vehicleId), start: row.startedAt, end: row.endedAt }];
  }
  const booking = record(row.booking);
  const rows = [{ id: booking.parkingId, resource: 'slot:' + str(booking.slotId),
    start: booking.activeFrom, end: booking.activeUntil }];
  if (row.action === 'charging') rows.push({ id: booking.id, resource: 'charger:' + str(booking.chargerId),
    start: booking.activeFrom, end: booking.activeUntil });
  return rows;
}

export function buildReport(runId: string, input: AuditInput) {
  const events = input.events.filter((row) => row.runId === runId);
  const start = events.find((row) => row.event === 'run.started');
  const metrics = input.metrics.runId === runId ? input.metrics : {};
  const started = new Set(events.filter((row) => row.event === 'audit.student_started').map((row) => str(row.accountId)));
  const finished = new Set(events.filter((row) => row.event === 'audit.student_finished').map((row) => str(row.accountId)));
  const snapshots = events.filter((row) => row.event === 'audit.snapshot' && Array.isArray(row.active));
  const byAccount = group(snapshots, (row) => str(row.accountId));
  const checks = events.filter((row) => row.event === 'journey.finished');
  const completed = checks.filter((row) => terminal.has(str(row.outcome)));
  const planned = num(metrics.planned ?? start?.students);
  const hasRun = Boolean(start || started.size || Object.keys(metrics).length || events.length);
  const gaps: string[] = [];
  if (!start) gaps.push('Missing run.started event.');
  if (events.filter((row) => row.event === 'run.started').length > 1) gaps.push('Duplicate run.started event.');
  if (!Object.keys(metrics).length) gaps.push('Missing or mismatched k6 metrics file.');
  if (events.length !== input.events.length || input.malformedLines) gaps.push('Event file contains malformed lines or other runs.');
  const loadProfile = Boolean(record(metrics.config).profile);
  if ((!loadProfile && Number.isFinite(planned) && started.size !== planned) ||
    started.size !== finished.size || Number(metrics.incomplete) > 0 || Number(metrics.droppedIterations) > 0) {
    gaps.push('One or more VUs or iterations did not complete the configured work.');
  }
  const incompleteAccounts = [...started].filter((id) => !finished.has(id)).sort();

  const differences = [...started].sort().map((accountId) => {
    const rows = byAccount.get(accountId) ?? [];
    const before = rows.find((row) => row.side === 'before');
    const after = rows.findLast((row) => row.side === 'after');
    const baseline = records(before?.active);
    const final = records(after?.active);
    const beforeKeys = new Set(baseline.map(activeKey));
    const afterKeys = new Set(final.map(activeKey));
    return { accountId, beforeAt: before?.at ?? null, afterAt: after?.at ?? null,
      before: before ? baseline : null, after: after ? final : null,
      added: before && after ? final.filter((item) => !beforeKeys.has(activeKey(item))) : null,
      removed: before && after ? baseline.filter((item) => !afterKeys.has(activeKey(item))) : null };
  });
  const finalByAccount = new Map(differences.map((row) => [row.accountId, row.after]));
  const newActive = differences.flatMap(({ accountId, added }) => (added ?? [])
    .map((item) => ({ accountId, ...item, id: str(item.id) })));
  const missingSnapshots = differences.filter((row) => !row.before || !row.after).map((row) => row.accountId);
  if (missingSnapshots.length) gaps.push('Missing one or more per-student API snapshot pairs.');

  const ownership: Finding[] = [], bundles: Finding[] = [], releases: Finding[] = [];
  const seenOwners = new Map<string, string>();
  const bundleOwners = new Map<string, string>();
  function observeOwner(entity: string, id: unknown, owner: unknown): void {
    if (!str(id) || !str(owner)) return;
    const key = entity + ':' + id;
    const previous = seenOwners.get(key);
    if (previous && previous !== owner) ownership.push({ code: 'RESOURCE_ID_REPORTED_BY_TWO_ACCOUNTS',
      ids: [key, previous, str(owner)] });
    seenOwners.set(key, str(owner));
  }

  for (const row of snapshots) {
    for (const item of records(row.active)) observeOwner(str(item.type), item.id, row.accountId);
  }
  let releaseObserved = 0, bundleObserved = 0, receiptMissing = false;
  const intervals: Row[] = [];
  let incompleteIntervals = false;
  for (const row of checks) {
    if (row.action === 'ride') {
      observeOwner('hold', row.reservationId, row.accountId);
      observeOwner('trip', row.tripId, row.accountId);
    }
    const booking = record(row.booking);
    if (row.action === 'parking' || row.action === 'charging') observeOwner(str(row.action), booking.id, row.accountId);
    const lookup: [string, unknown][] = row.action === 'ride' ? [['hold', row.reservationId], ['trip', row.tripId]]
      : row.action === 'charging' ? [['charging', booking.id], ['parking', booking.parkingId]]
      : row.action === 'parking' ? [['parking', booking.id]] : [];
    if (!terminal.has(str(row.outcome)) || !lookup.length) continue;
    if (!str(lookup[0]?.[1]) || (row.action === 'charging' && !str(booking.parkingId)) ||
      (row.action === 'ride' && row.outcome === 'completed' && !str(row.tripId))) receiptMissing = true;
    if (row.action === 'charging' && str(booking.id) && str(booking.parkingId)) {
      bundleObserved += 1;
      const previous = bundleOwners.get(str(booking.parkingId));
      if (previous && previous !== booking.id) bundles.push({ code: 'BUNDLE_REUSED_BY_TWO_CHARGING_BOOKINGS',
        ids: [str(booking.parkingId), previous, str(booking.id), str(row.accountId)] });
      bundleOwners.set(str(booking.parkingId), str(booking.id));
      observeOwner('parking', booking.parkingId, row.accountId);
      if (booking.status !== bookingStatus[str(row.outcome)] || booking.status !== booking.parkingStatus ||
        booking.id === booking.parkingId ||
        (row.outcome === 'completed' && (!booking.checkedIn || !booking.checkedOut || !str(booking.sessionId))) ||
        (row.outcome !== 'completed' && (booking.checkedIn || booking.checkedOut || booking.sessionId))) {
        bundles.push({ code: 'CHARGING_BUNDLE_STATE_MISMATCH', ids: [str(booking.id), str(booking.parkingId), str(row.accountId)] });
      }
    }
    const final = finalByAccount.get(str(row.accountId));
    if (row.action === 'parking' && str(booking.id) && (booking.status !== bookingStatus[str(row.outcome)] ||
      (row.outcome === 'completed' && (!booking.checkedIn || !booking.checkedOut)) ||
      (row.outcome !== 'completed' && (booking.checkedIn || booking.checkedOut)))) {
      releases.push({ code: 'PARKING_TERMINAL_STATE_MISMATCH', ids: [str(booking.id), str(row.accountId)] });
    }
    if (final) {
      releaseObserved += 1;
      for (const [type, id] of lookup) {
        if (str(id) && final.some((item) => item.type === type && item.id === id)) {
          releases.push({ code: 'TERMINAL_SESSION_STILL_ACTIVE', ids: [str(id), str(row.accountId)] });
        }
      }
    }
    if (row.outcome === 'completed') {
      for (const interval of widths(row)) {
        if (!str(interval.id) || !Number.isFinite(instant(interval.start)) || !Number.isFinite(instant(interval.end)) ||
          instant(interval.end) < instant(interval.start)) incompleteIntervals = true;
        else intervals.push(interval);
      }
    }
  }

  const actions = group(checks, stepKey);
  function writeAction(op: Row): string {
    const operation = str(op.operation).split('.')[0];
    return operation === 'vehicles' || operation === 'trips' ? 'ride' : operation === 'incidents' ? 'issue' : operation ?? '';
  }
  const operations = events.filter((row) => row.event === 'audit.operation');
  const operationsById = group(operations, operationKey);
  const dispatchedSteps = new Set(operations.filter((row) => row.phase === 'dispatch')
    .map((row) => stepKey({ ...row, action: writeAction(row) })));
  if (completed.some((row) => !dispatchedSteps.has(stepKey(row)))) gaps.push('Missing write evidence for a terminal journey.');
  const operationResults: Record<string, number> = {};
  const unresolved: Row[] = [];
  const interruptedJourneys: Row[] = [];
  let reconciled = 0;
  for (const [id, rows] of operationsById) {
    const request = rows.find((row) => row.phase === 'dispatch');
    const response = rows.find((row) => row.phase === 'response');
    if (!request || rows.length > 2) gaps.push('Incomplete or duplicate evidence for write ' + id + '.');
    const outcome = str(response?.outcome) || 'no_response';
    operationResults[outcome] = (operationResults[outcome] ?? 0) + 1;
    if (!request || !response || outcome === 'unknown') {
      if (request && response && (actions.get(stepKey({ ...request, action: writeAction(request) })) ?? [])
        .some((row) => terminal.has(str(row.outcome)))) reconciled += 1;
      else unresolved.push({ operationId: id, accountId: request?.accountId ?? response?.accountId,
        step: request?.step ?? response?.step, operation: request?.operation ?? response?.operation,
        path: request?.path ?? response?.path, refs: request?.refs, at: request?.at ?? response?.at,
        kind: response?.kind, status: response?.status, code: response?.code, outcome });
    }
  }
  const progress = group(events.filter((row) => row.event === 'journey.progress' || row.event === 'ride.progress'),
    (row) => stepKey(row.event === 'ride.progress' ? { ...row, action: 'ride' } : row));
  const failures = checks.filter((row) => row.outcome === 'failed').map((row) =>
    ref(Object.assign({}, ...progress.get(stepKey(row)) ?? [], row)));
  for (const row of events.filter((event) => event.event === 'journey.started' || event.event === 'issue.reporting')) {
    const startRow = row.event === 'issue.reporting' ? { ...row, action: 'issue' } : row;
    const key = stepKey(startRow);
    if (!actions.has(key)) {
      const last = progress.get(key)?.at(-1);
      interruptedJourneys.push({ ...ref({ ...startRow, ...last }), action: startRow.action });
    }
  }
  const pending = checks.filter((row) => shortage.has(str(row.outcome))).map(ref);
  if (unresolved.length || interruptedJourneys.length || pending.length || newActive.length) {
    gaps.push('Interrupted or unproven operations and newly active records need follow-up.');
  }

  const temporal = overlaps(intervals, 'resource', 'OVERLAPPING_OBSERVED_SESSIONS');
  const requiredGap = Boolean(missingSnapshots.length || receiptMissing || interruptedJourneys.length);
  const rules: Rule[] = [
    rule('ownership', 'Scoped API reads and matching record IDs across the observed students.',
      ownership, seenOwners.size > 0, Boolean(missingSnapshots.length)),
    rule('bundle', 'Charging receipt and paired parking identity and terminal state.',
      bundles, bundleObserved > 0, Boolean(receiptMissing || interruptedJourneys.some((row) => row.action === 'charging'))),
    rule('release', 'Terminal booking and trip IDs must disappear from the student’s final active list.',
      releases, releaseObserved > 0, requiredGap),
    rule('observed_overlap', 'Completed API receipts with actual session times on the same slot, charger or vehicle.',
      temporal, intervals.length > 0, incompleteIntervals || interruptedJourneys.length > 0),
  ];
  let database = null;
  const lastEventAt = events.reduce((last, row) => Math.max(last, num(row.at) || 0), 0);
  if (validSnapshot(input.beforeDb) && validSnapshot(input.afterDb) &&
    input.beforeDb.database === input.afterDb.database && input.beforeDb.serverStartedAt === input.afterDb.serverStartedAt &&
    instant(input.beforeDb.capturedAt) <= num(start?.at) &&
    instant(input.afterDb.capturedAt) >= lastEventAt &&
    instant(input.beforeDb.capturedAt) <= instant(input.afterDb.capturedAt)) {
    rules.push(...classifyDb(input.beforeDb, input.afterDb));
    const released = completed.filter((row) => row.action !== 'issue');
    const leaks = resourceLeaks(input.afterDb, released);
    const beforeLeaks = new Set(resourceLeaks(input.beforeDb, released).map((item) => item.code + ':' + item.ids[0]));
    const introduced = leaks.filter((item) => !beforeLeaks.has(item.code + ':' + item.ids[0]));
    rules.push(rule('resource_release', 'Post-run database checks for stale resource flags on terminal receipts.',
      introduced, released.length > 0, leaks.length > introduced.length));
    database = {
      database: input.beforeDb.database,
      before: { at: input.beforeDb.capturedAt, ...inspectDb(input.beforeDb) },
      after: { at: input.afterDb.capturedAt, ...inspectDb(input.afterDb) },
    };
  } else {
    for (const [id, basis] of Object.entries(dbChecks)) {
      rules.push({ id, status: hasRun ? 'INCONCLUSIVE' : 'NOT EXECUTED', basis: basis + ' Missing valid bracketing snapshots.', findings: [] });
    }
    rules.push({ id: 'resource_release', status: hasRun ? 'INCONCLUSIVE' : 'NOT EXECUTED',
      basis: 'Missing valid bracketing snapshots for resource flags.', findings: [] });
  }

  const k6Metrics = record(metrics.metrics);
  const thresholds = Object.entries(k6Metrics).flatMap(([metric, value]) =>
    Object.entries(record(record(value).thresholds)).filter(([, threshold]) => typeof record(threshold).ok === 'boolean')
      .map(([expression, threshold]) => ({ metric, expression, passed: record(threshold).ok === true })));
  const expectedThresholds = loadProfile ? ['checks', 'students_failed', 'http_req_duration', 'http_req_failed',
    ...(record(metrics.config).profile === 'ladder' ? ['api_technical_failed', 'student_failure_rate', 'students_ready'] : []),
    ...(record(metrics.config).profile === 'breakpoint' ? ['api_technical_failed', 'student_failure_rate', 'dropped_iterations'] : []),
    ...(record(metrics.config).profile === 'arrival' ? ['dropped_iterations'] : [])] :
    ['checks', 'students_ready', 'students_finished', 'students_failed'];
  if (Object.keys(metrics).length && expectedThresholds
      .some((name) => !thresholds.some((threshold) => threshold.metric === name))) {
    gaps.push('Missing one or more expected k6 thresholds.');
  }
  const hardFailure = checks.some((row) => row.outcome === 'failed') || events.some((row) => row.event === 'student.failed') ||
    rules.some((value) => value.status === 'FAIL');
  const status: Verdict = !hasRun ? 'NOT EXECUTED' : hardFailure ? 'FAIL'
    : gaps.length || thresholds.some((threshold) => !threshold.passed) || rules.some((value) => value.status === 'INCONCLUSIVE')
      ? 'INCONCLUSIVE' : completed.length ? 'PASS' : 'NOT EXECUTED';
  const workflows = ['ride', 'parking', 'charging', 'issue'].map((action) => {
    const results = checks.filter((row) => row.action === action);
    const verified = results.filter((row) => terminal.has(str(row.outcome))).length;
    const interrupted = interruptedJourneys.filter((row) => row.action === action).length;
    const status: Verdict = results.some((row) => row.outcome === 'failed') ? 'FAIL'
      : interrupted || results.some((row) => shortage.has(str(row.outcome))) ? 'INCONCLUSIVE'
        : verified ? 'PASS' : 'NOT EXECUTED';
    return { action, status, verified, finished: results.length, interrupted };
  });

  return {
    version: 1, runId, status, generatedAt: new Date().toISOString(),
    scope: 'Per-student API evidence, observed completed-session intervals and optional atomic database samples. Transient unobserved states are outside coverage.',
    run: { startedAt: start?.at ?? null, planned: Number.isFinite(planned) ? planned : null,
      started: started.size, finished: finished.size, gitCommit: metrics.gitCommit ?? null,
      environment: metrics.environment ?? null, config: metrics.config ?? null },
    metrics: { durationMs: metrics.durationMs ?? null, httpRequests: metrics.httpRequests ?? null,
      httpRps: metrics.httpRps ?? null, observedVUs: metrics.observedVUs ?? null, allocatedVUs: metrics.allocatedVUs ?? null,
      iterationStarts: metrics.iterationStarts ?? null, iterationFinishes: metrics.iterationFinishes ?? null,
      nativeIterations: metrics.nativeIterations ?? null, interruptedIterations: metrics.interruptedIterations ?? null,
      incomplete: metrics.incomplete ?? null, droppedIterations: metrics.droppedIterations ?? null,
      operations: metrics.operations ?? null, apiFailureClasses: metrics.apiFailureClasses ?? null,
      scale: metrics.scale ?? null,
      technicalFailureRate: metrics.technicalFailureRate ?? null,
      performance: { status: !loadProfile ? 'NOT EXECUTED' :
        expectedThresholds.some((name) => !thresholds.some((threshold) => threshold.metric === name)) ? 'INCONCLUSIVE' :
        thresholds.some((threshold) => !threshold.passed) || Number(metrics.incomplete) > 0 ? 'FAIL' : 'PASS',
        workload: metrics.workload ?? null },
      httpLatencyMs: metrics.httpLatencyMs ?? null, business: metrics.results ?? null,
      journeys: metrics.journeys ?? null,
      byVehicleCategory: metrics.byVehicleCategory ?? null,
      checks: record(k6Metrics.checks).values ?? null,
      httpFailures: record(k6Metrics.http_req_failed).values ?? null, apiFailures: record(k6Metrics.api_failures).values ?? null,
      journeyDurationMs: record(k6Metrics.journey_duration).values ?? null, thresholds, writeResponses: operationResults },
    rules, workflows, database, differences,
    gaps: [...new Set(gaps)], missingSnapshots, incompleteAccounts, interruptedJourneys,
    unresolved, pending, newActive, failures, reconciled, terminalReceipts: completed.map(ref),
  };
}
