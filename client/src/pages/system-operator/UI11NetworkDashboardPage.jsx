import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { APP_ROUTES } from '../../app/routes.js';
import NetworkMap from '../../components/operator/NetworkMap.jsx';
import { Button, Card, KpiStrip, MapLegend } from '../../components/operator/NetworkParts.jsx';
import { fetchNetworkSnapshot, isParkingTight, isShort } from '../../services/networkService.js';

const REFRESH_MS = 30_000;

const hubPath = (id) => APP_ROUTES.HUB_DETAIL.replace(':id', encodeURIComponent(id));

/** Issues ranked by time to impact, as in SO-01 "Needs a decision". */
function decisions(hubs) {
  const items = [];
  hubs.forEach((hub) => {
    if (hub.portsTotal && hub.portsOnline === 0) {
      items.push({ hub, rank: 0, when: 'now', text: 'all charging ports offline', action: 'Triage incident', to: APP_ROUTES.INCIDENT_MANAGEMENT });
    } else if (isShort(hub)) {
      items.push({ hub, rank: 1, when: 'soon', text: `${hub.vehiclesAvailable} of ${hub.fleet} vehicles left`, action: 'Review rebalance', to: APP_ROUTES.DISPATCH });
    } else if (isParkingTight(hub)) {
      items.push({ hub, rank: 2, when: 'watch', text: `parking ${hub.parkingUsed} of ${hub.parkingTotal}`, action: 'Open hub', to: hubPath(hub.id) });
    }
  });
  return items.sort((a, b) => a.rank - b.rank);
}

/** Pairs the most-short hub with the hub holding the largest surplus share. */
function suggestRebalance(hubs) {
  const short = hubs.filter(isShort).sort((a, b) => a.vehiclesAvailable / a.fleet - b.vehiclesAvailable / b.fleet)[0];
  if (!short) return null;
  const donor = hubs
    .filter((h) => h.id !== short.id && h.fleet && h.vehiclesAvailable / h.fleet > 0.5)
    .sort((a, b) => b.vehiclesAvailable / b.fleet - a.vehiclesAvailable / a.fleet)[0];
  if (!donor) return null;
  const count = Math.max(1, Math.min(donor.vehiclesAvailable - Math.ceil(donor.fleet * 0.4), Math.ceil(short.fleet * 0.5) - short.vehiclesAvailable));
  const pct = (n) => Math.round((n / short.fleet) * 100);
  return { from: donor, to: short, count, before: pct(short.vehiclesAvailable), after: pct(short.vehiclesAvailable + count) };
}

export default function UI11NetworkDashboardPage() {
  const navigate = useNavigate();
  const [snapshot, setSnapshot] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchNetworkSnapshot().then((data) => {
        if (!alive) return;
        setSnapshot(data);
        setUpdatedAt(new Date());
      });
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const hubs = useMemo(() => (snapshot?.hubs ?? []).map((h, i) => ({ ...h, code: `HUB-${String(i + 1).padStart(2, '0')}` })), [snapshot]);
  const issues = useMemo(() => decisions(hubs), [hubs]);
  const suggestion = useMemo(() => (dismissed ? null : suggestRebalance(hubs)), [hubs, dismissed]);

  if (!snapshot) return <p className="text-sm text-hub-ink-muted">Loading network…</p>;

  const { totals } = snapshot;
  const atRisk = hubs.filter((h) => isShort(h) || isParkingTight(h) || (h.portsTotal && h.portsOnline === 0));
  const tight = hubs.filter(isParkingTight).length;
  const parkingPct = totals.parkingTotal ? Math.round((totals.parkingUsed / totals.parkingTotal) * 100) : 0;
  const availablePct = totals.fleet ? Math.round((totals.available / totals.fleet) * 100) : 0;

  return (
    <div className="flex h-full min-h-[760px] flex-col gap-4">
      <div className="flex items-baseline gap-3">
        <h2 className="font-display text-[26px] font-semibold">Network overview</h2>
        <p className="text-[13px] text-hub-ink-muted">
          {updatedAt?.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · {totals.hubs} hubs, {totals.fleet} shared vehicles
        </p>
        {snapshot.source === 'demo' && <span className="rounded bg-hub-reserved/10 px-2 py-0.5 text-xs text-hub-reserved">Demo data · API unreachable</span>}
      </div>

      <KpiStrip
        items={[
          { value: atRisk.length, of: `of ${totals.hubs}`, label: 'Hubs at risk', hint: atRisk.map((h) => h.code).join(' · ') || 'none' },
          { value: totals.available, of: `/ ${totals.fleet}`, label: 'Vehicles available', hint: `${availablePct}% of the fleet` },
          { value: `${parkingPct}%`, label: 'Parking occupancy', hint: tight ? `${tight} hubs at 85% or more` : 'all hubs below 85%', tone: tight ? 'warn' : undefined },
          { value: totals.openIncidents, label: 'Open incidents', hint: totals.openIncidents ? 'see Incidents' : 'none open', tone: totals.openIncidents ? 'alert' : undefined },
        ]}
      />

      <div className="grid min-h-0 flex-1 grid-cols-[1fr_340px] gap-4">
        <Card className="relative min-h-[480px] overflow-hidden">
          <NetworkMap
            hubs={hubs}
            selectedId={selectedId}
            onSelect={setSelectedId}
            flows={suggestion ? [{ from: suggestion.from.id, to: suggestion.to.id, kind: 'suggested' }] : []}
          />
          {issues.length > 0 && (
            <div className="absolute top-4 left-4 z-[500] w-[370px] rounded-xl border border-hub-border bg-white shadow-hub-card">
              <div className="flex items-center justify-between border-b border-hub-divider px-4 py-2.5">
                <p className="text-[11px] font-semibold tracking-wider uppercase">
                  Needs a decision <span className="ml-1 rounded-full bg-so-sidebar px-1.5 text-white">{issues.length}</span>
                </p>
                <span className="text-xs text-hub-ink-muted">by time to impact</span>
              </div>
              {issues.slice(0, 3).map(({ hub, when, text, action, to }) => (
                <div key={hub.id} className="flex items-center gap-3 border-b border-hub-divider px-4 py-2.5 last:border-0">
                  <span className={`h-9 w-[3px] rounded ${when === 'now' ? 'bg-hub-unavailable' : 'bg-hub-reserved'}`} />
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="truncate font-medium">{hub.name}</p>
                    <p className="truncate text-xs text-hub-ink-muted">
                      <span className={when === 'now' ? 'text-hub-unavailable' : 'text-hub-reserved'}>{when}</span> · {text}
                    </p>
                  </div>
                  <Button onClick={() => navigate(to)}>{action}</Button>
                </div>
              ))}
            </div>
          )}
          {selectedId && (
            <div className="absolute right-4 bottom-4 z-[500] rounded-xl border border-hub-border bg-white px-4 py-3 text-[13px] shadow-hub-card">
              {(() => {
                const hub = hubs.find((h) => h.id === selectedId);
                return (
                  <>
                    <p className="font-medium">
                      {hub.name} <span className="text-hub-ink-muted">{hub.code}</span>
                    </p>
                    <p className="text-hub-ink-muted">
                      {hub.vehiclesAvailable}/{hub.fleet} vehicles · parking {hub.parkingUsed}/{hub.parkingTotal} · ports {hub.portsOnline}/{hub.portsTotal}
                    </p>
                    <Link to={hubPath(hub.id)} className="mt-1 inline-block font-medium text-so-primary">
                      Open hub detail →
                    </Link>
                  </>
                );
              })()}
            </div>
          )}
        </Card>

        <div className="flex min-h-0 flex-col gap-4 overflow-auto">
          <Card className="px-4 py-4">
            <div className="mb-3 flex items-baseline gap-2">
              <h3 className="font-display text-[17px] font-semibold">Suggested rebalance</h3>
              <span className="text-xs text-hub-ink-muted">from current state</span>
            </div>
            {suggestion ? (
              <>
                <div className="rounded-lg bg-so-canvas px-3 py-2.5 text-[13px]">
                  <p className="font-medium">
                    {suggestion.from.code} {suggestion.from.name} → {suggestion.to.code} {suggestion.to.name}
                  </p>
                  <p className="text-xs text-hub-ink-muted">{suggestion.count} vehicles · dotted line on the map</p>
                </div>
                <div className="my-3 flex justify-between text-[13px]">
                  <span className="text-hub-ink-muted">{suggestion.to.code} availability</span>
                  <span className="font-semibold">
                    {suggestion.before}% → {suggestion.after}%
                  </span>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="primary"
                    className="flex-1"
                    onClick={() => navigate(`${APP_ROUTES.DISPATCH}?from=${encodeURIComponent(suggestion.from.id)}&to=${encodeURIComponent(suggestion.to.id)}&count=${suggestion.count}`)}
                  >
                    Create order from this
                  </Button>
                  <Button variant="ghost" onClick={() => setDismissed(true)}>
                    Dismiss
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-[13px] text-hub-ink-muted">{dismissed ? 'Suggestion dismissed.' : 'Network is balanced — no move needed.'}</p>
            )}
          </Card>

          <Card className="px-4 py-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-[17px] font-semibold">Orders in flight</h3>
              <Link to={APP_ROUTES.DISPATCH} className="text-[13px] font-medium">
                All orders →
              </Link>
            </div>
            <p className="mt-2 text-[13px] text-hub-ink-muted">No dispatch orders in flight.</p>
          </Card>

          <MapLegend
            lines={[
              ['', 'Order in transit'],
              ['6 4', 'Order accepted, not dispatched'],
              ['2 3', 'Suggested move (not an order yet)'],
            ]}
          />
        </div>
      </div>
    </div>
  );
}
