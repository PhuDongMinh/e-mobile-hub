// Fixed operation names keep time series bounded; account/resource IDs stay in audit logs.
export const operations = [
  'auth.login', 'auth.me', 'hubs.list', 'hubs.vehicles', 'vehicles.detail',
  'vehicles.reservations', 'vehicles.reservation', 'vehicles.reserve', 'vehicles.pickup', 'vehicles.cancel',
  'trips.active', 'trips.detail', 'trips.return_checks', 'trips.return',
  'parking.slots', 'parking.reservations', 'parking.availability', 'parking.create', 'parking.detail',
  'parking.cancel', 'parking.check-in', 'parking.end', 'parking.time', 'parking.extend', 'parking.extend_options',
  'charging.points', 'charging.reservations', 'charging.availability', 'charging.create', 'charging.detail',
  'charging.cancel', 'charging.plug-in', 'charging.stop', 'charging.schedule',
  'incidents.report', 'incidents.mine',
] as const;
export const failureClasses = ['auth', 'rate_limit', 'server', 'conflict', 'other_http', 'network', 'timeout', 'contract', 'identity'] as const;
export function failureClass(kind: string, status: number | null): typeof failureClasses[number] {
  if (kind === 'network' || kind === 'timeout' || kind === 'contract' || kind === 'identity') return kind;
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate_limit';
  if (status !== null && status >= 500) return 'server';
  if (status === 409) return 'conflict';
  return 'other_http';
}
export function metricSuffix(operation: string): string { return operation.replaceAll(/[.-]/g, '_'); }
export function journeySummary(results: Record<string, Record<string, number>>) {
  const totals: Record<string, number> = {};
  for (const action of ['ride', 'parking', 'charging']) {
    for (const [outcome, count] of Object.entries(results[action] ?? {})) totals[outcome] = (totals[outcome] ?? 0) + count;
  }
  const attempts = Object.values(totals).reduce((sum, count) => sum + count, 0);
  return { attempts, outcomes: totals, completionRate: attempts ? (totals.completed ?? 0) / attempts : null };
}
export interface Metric { values: Record<string, number>; thresholds?: Record<string, { ok: boolean }> }
export function performanceSummary(metrics: Record<string, Metric>) {
  return {
    operations: Object.fromEntries(operations.flatMap((operation) => {
      const suffix = metricSuffix(operation);
      const count = metrics['api_requests_' + suffix]?.values.count ?? 0;
      return count ? [[operation, { requests: count, latencyMs: metrics['api_latency_' + suffix]?.values ?? {} }]] : [];
    })),
    apiFailureClasses: Object.fromEntries(failureClasses.map((name) => [name, metrics['api_failure_' + name]?.values.count ?? 0])),
    observedVUs: metrics.vus?.values ?? null,
    allocatedVUs: metrics.vus_max?.values ?? null,
    technicalFailureRate: metrics.api_technical_failed?.values.rate ?? null,
  };
}
