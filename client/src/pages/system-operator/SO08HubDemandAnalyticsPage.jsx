import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BackLink,
  Button,
  Card,
  KpiStrip,
  PageHeader,
  Segmented,
  Tabs,
  Tag,
  Toast,
  inputClass,
} from '../../components/operator/NetworkParts.jsx';
import { apiClient } from '../../services/apiClient.js';

const RANGE_OPTIONS = [
  { id: '24h', label: '24 hours' },
  { id: '7d', label: '7 days' },
  { id: '14d', label: '14 days' },
  { id: '30d', label: '30 days' },
];

const BUCKET_OPTIONS = [
  { id: 'hour', label: 'Hourly' },
  { id: 'day', label: 'Daily' },
  { id: 'week', label: 'Weekly' },
];

const SERVICE_OPTIONS = [
  { id: 'ALL', label: 'All services' },
  { id: 'SHARED_VEHICLE', label: 'Shared ride' },
  { id: 'PRIVATE_PARKING', label: 'Parking' },
  { id: 'PRIVATE_CHARGING', label: 'Charging' },
];

const CATEGORY_OPTIONS = [
  { id: 'ALL', label: 'All types' },
  { id: 'E_BIKE', label: 'E-bike' },
  { id: 'E_MOPED', label: 'E-moped' },
  { id: 'E_MOTORCYCLE', label: 'E-motorcycle' },
];

const RANK_METRICS = [
  { id: 'totalRequests', label: 'Total requests' },
  { id: 'rejectedRequests', label: 'Rejected count' },
  { id: 'rejectionRatePct', label: 'Rejection rate %' },
];

const CATEGORY_LABEL = {
  E_BIKE: 'E-bike',
  E_MOPED: 'E-moped',
  E_MOTORCYCLE: 'E-motorcycle',
};

function heatColor(avg, maxAvg) {
  if (!avg || !maxAvg) return '#f3f5f2';
  const ratio = Math.min(1, avg / maxAvg);
  if (ratio < 0.2) return '#e3efe6';
  if (ratio < 0.4) return '#b9dcc2';
  if (ratio < 0.6) return '#7fc091';
  if (ratio < 0.8) return '#3a9b58';
  return '#0f6a2d';
}

function heatTextColor(avg, maxAvg) {
  if (!avg || !maxAvg) return '#8d9790';
  return avg / maxAvg >= 0.55 ? '#ffffff' : '#10241a';
}

export default function SO08HubDemandAnalyticsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialHubId = searchParams.get('hubId') || 'ALL';

  const [range, setRange] = useState('14d');
  const [bucket, setBucket] = useState('day');
  const [service, setService] = useState('ALL');
  const [category, setCategory] = useState('ALL');
  const [hubId, setHubId] = useState(initialHubId);
  const [comparePrev, setComparePrev] = useState(true);
  const [rankBy, setRankBy] = useState('totalRequests');
  const [detailServiceTab, setDetailServiceTab] = useState('SHARED_VEHICLE');

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const selectHub = useCallback(
    (nextHubId) => {
      setHubId(nextHubId);
      const next = new URLSearchParams(searchParams);
      if (!nextHubId || nextHubId === 'ALL') next.delete('hubId');
      else next.set('hubId', nextHubId);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const handleRangeChange = (nextRange) => {
    setRange(nextRange);
    if (nextRange === '24h') setBucket('hour');
    else if (nextRange === '30d') setBucket('day');
    else setBucket('day');
  };

  const handleServiceChange = (nextService) => {
    setService(nextService);
    if (nextService !== 'ALL') {
      setDetailServiceTab(nextService);
    }
  };

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        range,
        bucket,
        service,
        category,
        hubId,
      });
      const res = await apiClient(`/api/v1/analytics/hub-demand?${qs.toString()}`);
      setData(res?.data ?? null);
    } catch (err) {
      showToast(err?.message || 'Failed to load hub demand analytics');
    } finally {
      setLoading(false);
    }
  }, [range, bucket, service, category, hubId]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const selectedHubObj = useMemo(
    () => (data?.hubs ?? []).find((h) => h.id === hubId) ?? null,
    [data?.hubs, hubId],
  );

  const sortedHubs = useMemo(() => {
    const list = [...(data?.hubComparison ?? [])];
    return list.sort((a, b) => (b[rankBy] ?? 0) - (a[rankBy] ?? 0));
  }, [data?.hubComparison, rankBy]);

  if (!data && loading) {
    return <p className="text-sm text-so-text-muted">Loading hub demand analytics…</p>;
  }
  if (!data) {
    return (
      <Card className="p-6">
        <p className="text-sm text-so-danger">Unable to load analytics data.</p>
        <Button className="mt-3" onClick={loadAnalytics}>
          Retry
        </Button>
      </Card>
    );
  }

  const { kpis, trendSeries, heatmap, demandVsOccupancy, serviceDetails } = data;
  const maxTrendVal = Math.max(
    1,
    ...trendSeries.map((b) => Math.max(b.total, comparePrev ? b.prevTotal : 0)),
  );
  const maxRankVal = Math.max(1, ...sortedHubs.map((h) => h[rankBy] || 0));
  const maxNewReqHour = Math.max(1, ...demandVsOccupancy.map((h) => h.newTotal));
  const maxOccupiedHour = Math.max(
    1,
    ...demandVsOccupancy.map((h) => Math.max(h.totalOccupied, h.capacity)),
  );

  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <PageHeader
        title={selectedHubObj ? `${selectedHubObj.name} (${selectedHubObj.code})` : 'Hub demand analytics'}
        back={
          selectedHubObj ? (
            <BackLink onClick={() => selectHub('ALL')}>All hubs demand overview</BackLink>
          ) : undefined
        }
        meta={
          selectedHubObj
            ? 'Hub-level demand heatmap, actual resource occupation, and service breakdown · filters preserved'
            : 'System-wide student demand trends, resource shortage rejections, peak heatmap, and hub comparison'
        }
        actions={
          <Button variant="secondary" disabled={loading} onClick={loadAnalytics}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        }
      >
        <Tag tone={selectedHubObj ? 'info' : 'available'}>
          {selectedHubObj ? 'Hub drill-down' : 'Network overview (8 hubs)'}
        </Tag>
      </PageHeader>

      {/* Persistent Filter Bar shared across Network Overview and Hub Detail */}
      <Card className="flex min-w-0 flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-so-text-secondary">Scope</span>
            <select
              value={hubId}
              onChange={(e) => selectHub(e.target.value)}
              className={`${inputClass()} !h-8 !w-56 !py-0 text-xs font-medium`}
            >
              <option value="ALL">All 8 hubs (System overview)</option>
              {(data.hubs ?? []).map((h) => (
                <option key={h.id} value={h.id}>
                  {h.code} · {h.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-so-text-secondary">Window</span>
            <div className="max-w-full overflow-x-auto">
              <Segmented value={range} onChange={handleRangeChange} options={RANGE_OPTIONS} />
            </div>
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-so-text-secondary">Service</span>
            <div className="max-w-full overflow-x-auto">
              <Segmented value={service} onChange={handleServiceChange} options={SERVICE_OPTIONS} />
            </div>
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-so-text-secondary">Vehicle</span>
            <div className="max-w-full overflow-x-auto">
              <Segmented value={category} onChange={setCategory} options={CATEGORY_OPTIONS} />
            </div>
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-so-text-secondary">
          <input
            type="checkbox"
            checked={comparePrev}
            onChange={(e) => setComparePrev(e.target.checked)}
            className="rounded border-so-border accent-so-primary"
          />
          <span>Compare with previous period</span>
        </label>
      </Card>

      {/* Top KPI Strip: Total, Accepted, Rejected (Shortage), Technical Errors (separated) */}
      <KpiStrip
        items={[
          {
            value: kpis.totalRequests.toLocaleString(),
            label: 'Total service requests',
            hint: comparePrev
              ? `${kpis.totalDeltaPct >= 0 ? '+' : ''}${kpis.totalDeltaPct}% vs previous ${range} (${kpis.prevTotalRequests.toLocaleString()})`
              : `Accepted + resource rejections in ${range}`,
            tone: kpis.totalDeltaPct >= 0 ? 'ok' : undefined,
          },
          {
            value: kpis.acceptedRequests.toLocaleString(),
            of: `(${kpis.acceptanceRatePct}%)`,
            label: 'Accepted requests',
            hint: comparePrev
              ? `Previous period: ${kpis.prevAcceptedRequests.toLocaleString()}`
              : 'Fulfilled by available vehicles, bays & chargers',
            tone: 'ok',
          },
          {
            value: kpis.rejectedResourceRequests.toLocaleString(),
            of: `(${kpis.rejectionRatePct}%)`,
            label: 'Rejected (resource shortage)',
            hint: comparePrev
              ? `Rate ${kpis.rejectionRateDeltaPct >= 0 ? '+' : ''}${kpis.rejectionRateDeltaPct}% vs prev (${kpis.prevRejectionRatePct}%)`
              : 'Turned away due to no vehicle, full bay, or busy port',
            tone: kpis.rejectionRatePct >= 15 ? 'alert' : kpis.rejectionRatePct >= 8 ? 'warn' : 'ok',
          },
          {
            value: kpis.technicalErrorCount.toLocaleString(),
            label: 'Technical errors (logged separately)',
            hint: `Excluded from shortage rate · prev: ${kpis.prevTechnicalErrorCount}`,
            tone: kpis.technicalErrorCount > 0 ? 'warn' : undefined,
          },
        ]}
      />

      {/* Quick Hub Selector Pills for instant jump between System Overview & any of the 8 Hubs */}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => selectHub('ALL')}
          className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
            hubId === 'ALL'
              ? 'border-so-inverse bg-so-inverse text-white'
              : 'border-so-border bg-white text-so-text-secondary hover:bg-so-subtle'
          }`}
        >
          All Hubs Overview
        </button>
        {(data.hubs ?? []).map((h) => (
          <button
            key={h.id}
            type="button"
            onClick={() => selectHub(h.id)}
            className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              hubId === h.id
                ? 'border-so-primary bg-so-primary text-white'
                : 'border-so-border bg-white text-so-text-secondary hover:bg-so-subtle'
            }`}
          >
            {h.code} · {h.name}
          </button>
        ))}
      </div>

      {/* =================================================================== */}
      {/* CHART 1 & CHART 3: Trend Over Time + Hub Demand Comparison          */}
      {/* =================================================================== */}
      <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        {/* 1. Service Demand Trend Over Time (Stacked Bar Chart) */}
        <Card className="flex min-w-0 flex-col gap-4 overflow-hidden p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold">1. Service demand trend over time</h3>
              <p className="text-xs text-so-text-secondary">
                Stacked columns show accepted requests vs requests rejected due to resource shortages
              </p>
            </div>
            <Segmented value={bucket} onChange={setBucket} options={BUCKET_OPTIONS} />
          </div>

          {/* Per-service mini summary pills */}
          <div className="grid min-w-0 grid-cols-1 gap-2.5 text-xs sm:grid-cols-3">
            {[
              { id: 'SHARED_VEHICLE', label: 'Shared ride', s: kpis.byService.SHARED_VEHICLE },
              { id: 'PRIVATE_PARKING', label: 'Parking bays', s: kpis.byService.PRIVATE_PARKING },
              { id: 'PRIVATE_CHARGING', label: 'Charging ports', s: kpis.byService.PRIVATE_CHARGING },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleServiceChange(service === item.id ? 'ALL' : item.id)}
                className={`flex min-w-0 flex-col gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors ${
                  service === item.id
                    ? 'border-so-primary bg-so-available-bg/50'
                    : 'border-so-border bg-so-base/50 hover:bg-so-base'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate font-medium text-so-text">{item.label}</span>
                  <span className="shrink-0 text-[11px] font-semibold text-so-danger">{item.s.rejectionRatePct}% rej</span>
                </div>
                <span className="truncate font-display text-sm font-bold tabular-nums">
                  {item.s.totalDemand.toLocaleString()} reqs{' '}
                  <span className="font-body text-[11px] font-normal text-so-text-muted">
                    ({item.s.accepted} ok · {item.s.rejectedResource} short)
                  </span>
                </span>
              </button>
            ))}
          </div>

          {/* Stacked Column Chart */}
          {(() => {
            const dense = trendSeries.length > 16;
            const labelStep = trendSeries.length > 21 ? 4 : trendSeries.length > 14 ? 2 : 1;
            return (
              <div className={`flex h-[250px] w-full min-w-0 items-end border-b border-so-border px-1 pt-6 pb-2 ${dense ? 'gap-0.5' : 'gap-1.5'}`}>
                {trendSeries.map((b) => {
                  const acceptedH = Math.round((b.accepted / maxTrendVal) * 185);
                  const rejectedH = Math.round((b.rejected / maxTrendVal) * 185);
                  const prevH = Math.round((b.prevTotal / maxTrendVal) * 185);
                  const showLabel = b.index % labelStep === 0 || b.index === trendSeries.length - 1;
                  const shortLabel = dense ? b.label.replace(/^[A-Za-z]+\s+/, '') : b.label;
                  const tooltipAlign =
                    b.index <= 2
                      ? 'left-0 translate-x-0'
                      : b.index >= trendSeries.length - 3
                        ? 'right-0 left-auto translate-x-0'
                        : 'left-1/2 -translate-x-1/2';

                  return (
                    <div key={b.index} className="group relative flex min-w-0 flex-1 flex-col items-center">
                      {/* Hover Tooltip */}
                      <div
                        className={`pointer-events-none absolute -top-2 z-20 hidden w-48 -translate-y-full rounded-lg border border-so-border bg-so-inverse p-2.5 text-[11px] text-white shadow-lg group-hover:block ${tooltipAlign}`}
                      >
                        <p className="font-semibold">{b.label}</p>
                        <p className="mt-1 text-emerald-300">Accepted: {b.accepted}</p>
                        <p className="text-rose-300">
                          Rejected (shortage): {b.rejected} ({b.rejectionRatePct}%)
                        </p>
                        {b.technicalErrors > 0 && <p className="text-amber-300">Technical errors: {b.technicalErrors}</p>}
                        {comparePrev && <p className="mt-1 border-t border-white/15 pt-1 text-white/75">Prev period total: {b.prevTotal}</p>}
                      </div>

                      <div className="flex w-full min-w-0 items-end justify-center gap-0.5">
                        {comparePrev && (
                          <div
                            style={{ height: `${Math.max(2, prevH)}px` }}
                            className={`${dense ? 'w-1' : 'w-1.5'} shrink-0 rounded-t-sm bg-so-border-strong/65`}
                            title={`Previous period: ${b.prevTotal}`}
                          />
                        )}
                        <div className={`flex w-full ${dense ? 'max-w-[16px]' : 'max-w-[26px]'} flex-col justify-end overflow-hidden rounded-t-sm`}>
                          {b.rejected > 0 && (
                            <div
                              style={{ height: `${Math.max(3, rejectedH)}px` }}
                              className="w-full bg-so-danger transition-all"
                            />
                          )}
                          <div
                            style={{ height: `${Math.max(3, acceptedH)}px` }}
                            className="w-full bg-so-primary transition-all"
                          />
                        </div>
                      </div>
                      <span className="mt-1.5 h-3.5 text-center text-[10px] whitespace-nowrap text-so-text-muted tabular-nums">
                        {showLabel ? shortLabel : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-so-text-secondary">
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-xs bg-so-primary" /> Accepted requests
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-xs bg-so-danger" /> Rejected (resource shortage)
              </span>
              {comparePrev && (
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-xs bg-so-border-strong" /> Previous {range} total
                </span>
              )}
            </div>
            <span className="text-[11px] text-so-text-muted">Hover any bar for exact breakdown</span>
          </div>
        </Card>

        {/* 3. Hub Demand Comparison (Horizontal Bar Chart Ranking) */}
        <Card className="flex min-w-0 flex-col gap-3.5 overflow-hidden p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold">3. Hub demand comparison</h3>
              <p className="text-xs text-so-text-secondary">
                Click any hub to inspect its peak heatmap &amp; service breakdown
              </p>
            </div>
            <div className="max-w-full overflow-x-auto">
              <Segmented value={rankBy} onChange={setRankBy} options={RANK_METRICS} />
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            {sortedHubs.map((h) => {
              const isSelected = hubId === h.hubId;
              const barPct = Math.max(4, Math.round(((h[rankBy] || 0) / maxRankVal) * 100));
              const rejectShare = h.totalRequests ? Math.round((h.rejectedRequests / h.totalRequests) * 100) : 0;

              return (
                <button
                  key={h.hubId}
                  type="button"
                  onClick={() => selectHub(isSelected ? 'ALL' : h.hubId)}
                  className={`group flex min-w-0 flex-col gap-1.5 rounded-lg border px-3 py-2 text-left transition-all ${
                    isSelected
                      ? 'border-so-primary bg-so-available-bg/40 ring-1 ring-so-primary'
                      : 'border-so-border bg-white hover:bg-so-base'
                  }`}
                >
                  <div className="flex min-w-0 items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span className="shrink-0 rounded bg-so-subtle px-1.5 py-0.5 text-[11px] font-semibold text-so-text">
                        {h.hubCode}
                      </span>
                      <span className="truncate font-medium text-so-text">{h.hubName}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap tabular-nums">
                      <span className="font-semibold text-so-text">{h.totalRequests.toLocaleString()} req</span>
                      <span className="text-so-danger">
                        {h.rejectedRequests} short ({h.rejectionRatePct}%)
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-so-text-muted">
                    <span className="truncate">{h.primaryBottleneck}</span>
                    <span className="shrink-0 whitespace-nowrap tabular-nums">Peak {h.peakHourLabel}</span>
                  </div>

                  {/* Stacked horizontal bar showing both volume and rejection ratio */}
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-so-subtle">
                    <div style={{ width: `${barPct}%` }} className="flex h-full overflow-hidden rounded-full">
                      <div
                        style={{ width: `${100 - rejectShare}%` }}
                        className="h-full bg-so-primary transition-all"
                      />
                      <div style={{ width: `${rejectShare}%` }} className="h-full bg-so-danger transition-all" />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-so-text-muted">
            Shows both request volume and rejection rate (%): the busiest hub is not always the most resource-starved hub.
          </p>
        </Card>
      </div>

      {/* =================================================================== */}
      {/* CHART 2: Peak Hours Heatmap (Weekday x Hour of Day)                 */}
      {/* =================================================================== */}
      <Card className="flex min-w-0 flex-col gap-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold">
              2. Peak hours heatmap ({selectedHubObj ? `${selectedHubObj.name}` : 'All campus hubs'})
            </h3>
            <p className="text-xs text-so-text-secondary">
              Day of week × Hour of day · values show average requests per occurrence of each slot for fair multi-week comparison
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-so-text-secondary">
            <span>Low</span>
            {['#f3f5f2', '#e3efe6', '#b9dcc2', '#7fc091', '#3a9b58', '#0f6a2d'].map((c) => (
              <span key={c} className="size-3.5 rounded-xs border border-black/5" style={{ background: c }} />
            ))}
            <span>Peak ({heatmap.maxAvg} avg/hr)</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[780px]">
            {/* Hour headers */}
            <div className="ml-14 grid grid-cols-24 gap-1 text-center text-[11px] text-so-text-muted tabular-nums">
              {heatmap.hours.map((h) => (
                <span key={h}>{String(h).padStart(2, '0')}h</span>
              ))}
            </div>

            {/* 7 Weekday rows */}
            <div className="mt-1 flex flex-col gap-1">
              {heatmap.grid.map((row, dIdx) => (
                <div key={heatmap.days[dIdx]} className="flex items-center gap-2">
                  <span className="w-12 shrink-0 text-xs font-medium text-so-text-secondary">
                    {heatmap.days[dIdx]}
                  </span>
                  <div className="grid flex-1 grid-cols-24 gap-1">
                    {row.map((cell) => (
                      <div
                        key={cell.hour}
                        title={`${cell.dayLabel} ${String(cell.hour).padStart(2, '0')}:00 — Avg ${cell.avgRequests} req/occurrence (${cell.totalRequests} total, ${cell.rejected} rejected across ${cell.occurrences} day(s))`}
                        style={{
                          background: heatColor(cell.avgRequests, heatmap.maxAvg),
                          color: heatTextColor(cell.avgRequests, heatmap.maxAvg),
                        }}
                        className="flex h-7 items-center justify-center rounded-[4px] text-[10px] font-medium tabular-nums transition-transform hover:scale-110"
                      >
                        {cell.avgRequests > 0 ? cell.avgRequests : ''}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Auto-detected operational rules / insights */}
        <div className="grid grid-cols-1 gap-2.5 rounded-lg border border-so-border bg-so-base/60 p-3 text-xs md:grid-cols-3">
          {heatmap.insights.map((text, idx) => (
            <div key={idx} className="flex items-start gap-2">
              <span className="mt-1 size-1.5 shrink-0 rounded-full bg-so-primary" />
              <span className="text-so-text-secondary">{text}</span>
            </div>
          ))}
        </div>
      </Card>

      {/* =================================================================== */}
      {/* CHART 4: New Demand Bookings vs Actual Concurrent Occupancy         */}
      {/* =================================================================== */}
      <Card className="flex min-w-0 flex-col gap-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold">
              4. New booking demand vs actual concurrent resource occupancy
            </h3>
            <p className="text-xs text-so-text-secondary">
              Aligned hourly axis: 10 bookings lasting 3 hours create very different resource pressure than 10 bookings lasting 10 minutes
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-so-primary" /> In-use (active)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-[#2f5fd0]" /> Reserved / held
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-so-warning" /> Fault / maintenance
            </span>
          </div>
        </div>

        {/* Top Chart: New requests starting per hour */}
        <div className="rounded-lg border border-so-border p-3.5">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-semibold text-so-text">A. New requests starting in each hour (avg/day)</span>
            <span className="text-so-text-muted">Green = accepted · Red = rejected</span>
          </div>
          <div className="grid h-[120px] grid-cols-24 items-end gap-1 pt-4">
            {demandVsOccupancy.map((slot) => {
              const accH = Math.round((slot.newAccepted / maxNewReqHour) * 92);
              const rejH = Math.round((slot.newRejected / maxNewReqHour) * 92);
              return (
                <div
                  key={slot.hour}
                  title={`${slot.label} — Avg new requests: ${slot.newTotal}/day (${slot.newAccepted} accepted, ${slot.newRejected} rejected)`}
                  className="flex flex-col items-center"
                >
                  <div className="flex w-full max-w-[20px] flex-col justify-end overflow-hidden rounded-t-xs">
                    {slot.newRejected > 0 && (
                      <div style={{ height: `${Math.max(2, rejH)}px` }} className="w-full bg-so-danger" />
                    )}
                    <div style={{ height: `${Math.max(2, accH)}px` }} className="w-full bg-so-primary" />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-1 grid grid-cols-24 gap-1 text-center text-[10px] text-so-text-muted tabular-nums">
            {demandVsOccupancy.map((slot) => (
              <span key={slot.hour}>{String(slot.hour).padStart(2, '0')}</span>
            ))}
          </div>
        </div>

        {/* Bottom Chart: Actual concurrent resources occupied in that hour */}
        <div className="rounded-lg border border-so-border p-3.5">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-semibold text-so-text">
              B. Actual concurrent resources occupied per hour (Reserved vs In-use vs Fault/Maintenance)
            </span>
            <span className="text-so-text-muted">
              Scoped capacity: {demandVsOccupancy[0]?.capacity?.toLocaleString() ?? 0} units
            </span>
          </div>
          <div className="grid h-[140px] grid-cols-24 items-end gap-1 pt-4">
            {demandVsOccupancy.map((slot) => {
              const inUseH = Math.round((slot.inUseCount / maxOccupiedHour) * 110);
              const resH = Math.round((slot.reservedCount / maxOccupiedHour) * 110);
              const unavailH = Math.round((slot.unavailableCount / maxOccupiedHour) * 110);
              return (
                <div
                  key={slot.hour}
                  title={`${slot.label} — Occupied: ${slot.totalOccupied}/${slot.capacity} (${slot.occupancyPct}%) · In-use: ${slot.inUseCount} · Reserved: ${slot.reservedCount} · Fault/Maint: ${slot.unavailableCount}`}
                  className="flex flex-col items-center"
                >
                  <div className="flex w-full max-w-[20px] flex-col justify-end overflow-hidden rounded-t-xs">
                    {slot.unavailableCount > 0 && (
                      <div style={{ height: `${Math.max(2, unavailH)}px` }} className="w-full bg-so-warning" />
                    )}
                    {slot.reservedCount > 0 && (
                      <div style={{ height: `${Math.max(2, resH)}px` }} className="w-full bg-[#2f5fd0]" />
                    )}
                    <div style={{ height: `${Math.max(2, inUseH)}px` }} className="w-full bg-so-primary" />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-1 grid grid-cols-24 gap-1 text-center text-[10px] text-so-text-muted tabular-nums">
            {demandVsOccupancy.map((slot) => (
              <span key={slot.hour}>{String(slot.hour).padStart(2, '0')}</span>
            ))}
          </div>
        </div>
      </Card>

      {/* =================================================================== */}
      {/* SECTION 5: Service-Specific Deep Analytics (Ride / Parking / Charge)*/}
      {/* =================================================================== */}
      <Card className="min-w-0 overflow-hidden">
        <Tabs
          value={detailServiceTab}
          onChange={setDetailServiceTab}
          tabs={[
            {
              id: 'SHARED_VEHICLE',
              label: 'Shared ride analytics',
              count: serviceDetails.ride.totalRequests,
            },
            {
              id: 'PRIVATE_PARKING',
              label: 'Parking space analytics',
              count: serviceDetails.parking.bookedCount + serviceDetails.parking.rejectedCount,
            },
            {
              id: 'PRIVATE_CHARGING',
              label: 'Charging port analytics',
              count: serviceDetails.charging.bookedCount + serviceDetails.charging.rejectedCount,
            },
          ]}
        />

        {detailServiceTab === 'SHARED_VEHICLE' && (
          <div className="flex flex-col gap-5 p-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-lg bg-so-base px-3.5 py-2.5">
                <p className="text-xs text-so-text-secondary">Ride requests</p>
                <p className="font-display text-xl font-bold tabular-nums">{serviceDetails.ride.totalRequests}</p>
                <p className="text-xs text-so-text-muted">{serviceDetails.ride.acceptedRequests} completed pickups</p>
              </div>
              <div className="rounded-lg bg-so-base px-3.5 py-2.5">
                <p className="text-xs text-so-text-secondary">Vehicle shortage rejections</p>
                <p className="font-display text-xl font-bold text-so-danger tabular-nums">
                  {serviceDetails.ride.rejectedRequests} ({serviceDetails.ride.rejectionRatePct}%)
                </p>
                <p className="text-xs text-so-text-muted">No matching vehicle category at pickup</p>
              </div>
              <div className="rounded-lg bg-so-base px-3.5 py-2.5">
                <p className="text-xs text-so-text-secondary">Average trip duration</p>
                <p className="font-display text-xl font-bold tabular-nums">
                  {serviceDetails.ride.avgTripDurationMinutes} min
                </p>
                <p className="text-xs text-so-text-muted">Pickup to destination bay return</p>
              </div>
              <div className="rounded-lg bg-so-base px-3.5 py-2.5">
                <p className="text-xs text-so-text-secondary">Depleted / stockout hours</p>
                <p className="font-display text-xl font-bold text-so-warning tabular-nums">
                  {serviceDetails.ride.stockoutHours} h
                </p>
                <p className="text-xs text-so-text-muted">Hours with at least 1 unserved vehicle type</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* Demand by Vehicle Category */}
              <div className="rounded-lg border border-so-border p-4">
                <h4 className="text-xs font-semibold tracking-wider text-so-text-secondary uppercase">
                  Demand by vehicle type
                </h4>
                <div className="mt-3 flex flex-col gap-3">
                  {serviceDetails.ride.byCategory.map((c) => (
                    <div key={c.category} className="flex flex-col gap-1 text-xs">
                      <div className="flex justify-between font-medium">
                        <span>
                          {CATEGORY_LABEL[c.category] ?? c.category} ({c.sharePct}%)
                        </span>
                        <span className="tabular-nums">
                          {c.accepted} ok · <span className="text-so-danger">{c.rejected} short ({c.rejectionRatePct}%)</span>
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-so-subtle">
                        <div style={{ width: `${Math.max(4, c.sharePct)}%` }} className="h-full bg-so-primary" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Hourly Pickups vs Returns (shows which hours drain vs accumulate vehicles) */}
              <div className="rounded-lg border border-so-border p-4 lg:col-span-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold tracking-wider text-so-text-secondary uppercase">
                    Hourly pickups vs returns (identifies net vehicle drain vs accumulation)
                  </h4>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="flex items-center gap-1">
                      <span className="size-2 rounded-xs bg-so-primary" /> Pickups (outflow)
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="size-2 rounded-xs bg-[#2f5fd0]" /> Returns (inflow)
                    </span>
                  </div>
                </div>
                {(() => {
                  const maxPR = Math.max(
                    1,
                    ...serviceDetails.ride.hourlyPickupReturn.map((h) => Math.max(h.pickups, h.returns)),
                  );
                  return (
                    <>
                      <div className="mt-3 grid h-[110px] grid-cols-24 items-end gap-1 pt-2">
                        {serviceDetails.ride.hourlyPickupReturn.map((h) => (
                          <div
                            key={h.hour}
                            title={`${h.label} — Pickups: ${h.pickups} · Returns: ${h.returns} (Net: ${h.netBalance >= 0 ? '+' : ''}${h.netBalance})`}
                            className="flex h-full items-end justify-center gap-0.5"
                          >
                            <div
                              style={{ height: `${Math.max(2, Math.round((h.pickups / maxPR) * 90))}px` }}
                              className="w-1.5 rounded-t-xs bg-so-primary"
                            />
                            <div
                              style={{ height: `${Math.max(2, Math.round((h.returns / maxPR) * 90))}px` }}
                              className="w-1.5 rounded-t-xs bg-[#2f5fd0]"
                            />
                          </div>
                        ))}
                      </div>
                      <div className="mt-1 grid grid-cols-24 gap-1 text-center text-[10px] text-so-text-muted tabular-nums">
                        {serviceDetails.ride.hourlyPickupReturn.map((h) => (
                          <span key={h.hour}>{String(h.hour).padStart(2, '0')}</span>
                        ))}
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>

            {/* Origin -> Destination Hub Flows */}
            <div className="rounded-lg border border-so-border p-4">
              <h4 className="mb-2.5 text-xs font-semibold tracking-wider text-so-text-secondary uppercase">
                Top origin hub → destination hub flows
              </h4>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {serviceDetails.ride.odFlows.map((f) => (
                  <div
                    key={`${f.fromHubId}-${f.toHubId}`}
                    className="flex flex-col gap-1 rounded-lg border border-so-border bg-so-base/50 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold text-so-text">
                      <span>
                        {f.fromHubCode} → {f.toHubCode}
                      </span>
                      <span className="text-so-primary tabular-nums">{f.trips} trips</span>
                    </div>
                    <p className="truncate text-[11px] text-so-text-secondary">
                      {f.fromHubName} → {f.toHubName}
                    </p>
                    <p className="text-[11px] text-so-text-muted">Avg duration: {f.avgDurationMinutes} min</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {detailServiceTab === 'PRIVATE_PARKING' && (
          <div className="flex flex-col gap-5 p-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-lg bg-so-base px-3.5 py-2.5">
                <p className="text-xs text-so-text-secondary">Booked vs actual check-in</p>
                <p className="font-display text-xl font-bold tabular-nums">
                  {serviceDetails.parking.checkedInCount} / {serviceDetails.parking.bookedCount}
                </p>
                <p className="text-xs text-so-text-muted">
                  {serviceDetails.parking.checkInRatePct}% check-in · {serviceDetails.parking.noShowOrCancelledCount} no-show/cancel
                </p>
              </div>
              <div className="rounded-lg bg-so-base px-3.5 py-2.5">
                <p className="text-xs text-so-text-secondary">Average parking duration</p>
                <p className="font-display text-xl font-bold tabular-nums">
                  {serviceDetails.parking.avgDurationMinutes} min
                </p>
                <p className="text-xs text-so-text-muted">Actual check-in to check-out dwell time</p>
              </div>
              <div className="rounded-lg bg-so-base px-3.5 py-2.5">
                <p className="text-xs text-so-text-secondary">Current bay occupancy</p>
                <p className="font-display text-xl font-bold tabular-nums">
                  {serviceDetails.parking.occupancyRatePct}%
                </p>
                <p className="text-xs text-so-text-muted">Occupied + reserved across scoped bays</p>
              </div>
              <div className="rounded-lg bg-so-base px-3.5 py-2.5">
                <p className="text-xs text-so-text-secondary">Full capacity / rejections</p>
                <p className="font-display text-xl font-bold text-so-danger tabular-nums">
                  {serviceDetails.parking.rejectedCount} rej ({serviceDetails.parking.fullCapacityHours} h full)
                </p>
                <p className="text-xs text-so-text-muted">Hours where compatible bays were saturated</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Allocation Type Breakdown: SHARED_ONLY vs PRIVATE_ONLY vs FLEXIBLE */}
              <div className="rounded-lg border border-so-border p-4">
                <h4 className="text-xs font-semibold tracking-wider text-so-text-secondary uppercase">
                  Parking bays by allocation type (Shared vs Private vs Flexible)
                </h4>
                <div className="mt-3 flex flex-col gap-3">
                  {serviceDetails.parking.byAllocationType.map((a) => (
                    <div key={a.allocationType} className="rounded-lg border border-so-border bg-so-base/40 p-3 text-xs">
                      <div className="flex items-center justify-between font-semibold">
                        <span>{a.label}</span>
                        <span className="tabular-nums">
                          {a.occupiedBays + a.reservedBays}/{a.totalBays} bays ({a.occupancyPct}%)
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-3 text-[11px] text-so-text-secondary tabular-nums">
                        <span>Occupied: {a.occupiedBays}</span>
                        <span>Reserved: {a.reservedBays}</span>
                        <span>Available: {a.availableBays}</span>
                        <span>Maint: {a.maintenanceBays}</span>
                        <span className="ml-auto font-medium text-so-danger">
                          Rejected: {a.rejectedRequests} of {a.demandRequests} reqs
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Parking Demand by Vehicle Category */}
              <div className="rounded-lg border border-so-border p-4">
                <h4 className="text-xs font-semibold tracking-wider text-so-text-secondary uppercase">
                  Parking demand by vehicle category
                </h4>
                <div className="mt-3 flex flex-col gap-3">
                  {serviceDetails.parking.byCategory.map((c) => (
                    <div key={c.category} className="rounded-lg border border-so-border bg-so-base/40 p-3 text-xs">
                      <div className="flex items-center justify-between font-semibold">
                        <span>{CATEGORY_LABEL[c.category] ?? c.category}</span>
                        <span className="tabular-nums">{c.total} total requests</span>
                      </div>
                      <div className="mt-1 flex justify-between text-[11px] text-so-text-secondary tabular-nums">
                        <span className="text-so-available">Accepted: {c.accepted}</span>
                        <span className="text-so-danger">
                          Rejected (no compatible bay): {c.rejected} ({c.rejectionRatePct}%)
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {detailServiceTab === 'PRIVATE_CHARGING' && (
          <div className="flex flex-col gap-5 p-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-lg bg-so-base px-3.5 py-2.5">
                <p className="text-xs text-so-text-secondary">Booked vs charging started</p>
                <p className="font-display text-xl font-bold tabular-nums">
                  {serviceDetails.charging.startedCount} / {serviceDetails.charging.bookedCount}
                </p>
                <p className="text-xs text-so-text-muted">{serviceDetails.charging.startRatePct}% plug-in completion rate</p>
              </div>
              <div className="rounded-lg bg-so-base px-3.5 py-2.5">
                <p className="text-xs text-so-text-secondary">Active charge vs bay occupation</p>
                <p className="font-display text-xl font-bold tabular-nums">
                  {serviceDetails.charging.avgActiveChargeMinutes}m / {serviceDetails.charging.avgBayOccupationMinutes}m
                </p>
                <p className="text-xs text-so-warning">
                  Avg {serviceDetails.charging.idleHoggingMinutes}m idle bay occupation after full
                </p>
              </div>
              <div className="rounded-lg bg-so-base px-3.5 py-2.5">
                <p className="text-xs text-so-text-secondary">Charger ports status (Busy / Free / Fault)</p>
                <p className="font-display text-xl font-bold tabular-nums">
                  {serviceDetails.charging.portsByStatus.busy} / {serviceDetails.charging.portsByStatus.available} /{' '}
                  <span className="text-so-danger">{serviceDetails.charging.portsByStatus.faultedOrMaintenance}</span>
                </p>
                <p className="text-xs text-so-text-muted">
                  Out of {serviceDetails.charging.portsByStatus.total} total charging ports
                </p>
              </div>
              <div className="rounded-lg bg-so-base px-3.5 py-2.5">
                <p className="text-xs text-so-text-secondary">Rejected charging requests</p>
                <p className="font-display text-xl font-bold text-so-danger tabular-nums">
                  {serviceDetails.charging.rejectedCount} ({serviceDetails.charging.rejectionRatePct}%)
                </p>
                <p className="text-xs text-so-text-muted">All charger ports occupied or offline</p>
              </div>
            </div>

            {/* Shared Fleet Charging vs Private EV Charging */}
            <div className="rounded-lg border border-so-border p-4">
              <h4 className="text-xs font-semibold tracking-wider text-so-text-secondary uppercase">
                Shared fleet charging vs Private EV charging
              </h4>
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                {serviceDetails.charging.byChargingSource.map((src) => (
                  <div key={src.source} className="rounded-lg border border-so-border bg-so-base/40 p-3.5 text-xs">
                    <div className="flex items-center justify-between font-semibold">
                      <span>{src.label}</span>
                      <Tag tone={src.source === 'SHARED_FLEET' ? 'info' : 'available'}>{src.total} requests</Tag>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-so-text-secondary tabular-nums">
                      <div>
                        <p className="text-so-text-muted">Accepted</p>
                        <p className="font-semibold text-so-text">{src.accepted}</p>
                      </div>
                      <div>
                        <p className="text-so-text-muted">Rejected</p>
                        <p className="font-semibold text-so-danger">
                          {src.rejected} ({src.rejectionRatePct}%)
                        </p>
                      </div>
                      <div>
                        <p className="text-so-text-muted">Charge / Occupy</p>
                        <p className="font-semibold text-so-text">
                          {src.avgChargeMinutes}m / {src.avgOccupationMinutes}m
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Card>

      {toast && <Toast>{toast}</Toast>}
    </div>
  );
}
