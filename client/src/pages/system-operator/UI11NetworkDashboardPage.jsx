import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { APP_ROUTES } from '../../app/routes.js';
import NetworkMap from '../../components/operator/NetworkMap.jsx';
import { Button, Card, KpiStrip, MapLegend, Tag } from '../../components/operator/NetworkParts.jsx';
// CHANGED: Import refreshNetwork so operator can also trigger immediate refresh
import { isParkingTight, isShort, refreshNetwork, useNetwork } from '../../services/networkService.js';
import { useSoStore } from '../../services/soStore.js';
import { useTrackedTrips } from '../../services/trackingService.js';

const IN_FLIGHT = { awaiting: ['neutral', 'Awaiting hub', 'suggested'], accepted: ['info', 'Accepted', 'accepted'], transit: ['progress', 'In transit', 'transit'], partial: ['warning', 'Partial', null] };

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
  const snapshot = useNetwork();
  const tracks = useTrackedTrips();
  const orders = useSoStore((s) => s.orders);
  const [selectedId, setSelectedId] = useState(null);
  const [dismissed, setDismissed] = useState(false);

  const hubs = useMemo(() => (snapshot?.hubs ?? []).filter((h) => h.status !== 'DEACTIVATED'), [snapshot]);
  const inFlight = orders.filter((o) => IN_FLIGHT[o.status]);
  const issues = useMemo(() => decisions(hubs), [hubs]);
  // CHANGED: Prefer live Backend suggestedPairs from /api/v1/dispatch-orders, fallback to local heuristic
  const suggestion = useMemo(() => {
    if (dismissed) return null;
    const apiPair = snapshot?.suggestedPairs?.[0];
    if (apiPair) {
      const from = hubs.find((h) => h.id === apiPair.fromHubId || h.code === apiPair.fromHubCode);
      const to = hubs.find((h) => h.id === apiPair.toHubId || h.code === apiPair.toHubCode);
      if (from && to && to.fleet > 0) {
        const count = Math.max(1, Number(apiPair.suggestedQty ?? apiPair.qty ?? 1));
        const pct = (n) => Math.min(100, Math.round((n / to.fleet) * 100));
        return { from, to, count, before: pct(to.vehiclesAvailable), after: pct(to.vehiclesAvailable + count) };
      }
    }
    return suggestRebalance(hubs);
  }, [hubs, snapshot?.suggestedPairs, dismissed]);

  if (!snapshot) return <p className="text-sm text-so-text-muted">Loading network…</p>;

  const { totals } = snapshot;
  const updatedAt = snapshot.updatedAt ?? new Date();
  const atRisk = hubs.filter((h) => isShort(h) || isParkingTight(h) || (h.portsTotal && h.portsOnline === 0));
  const tight = hubs.filter(isParkingTight).length;
  const parkingPct = totals.parkingTotal ? Math.round((totals.parkingUsed / totals.parkingTotal) * 100) : 0;
  const availablePct = totals.fleet ? Math.round((totals.available / totals.fleet) * 100) : 0;

  return (
    // CHANGED: remove rigid min-h-[760px] to prevent double scrollbars on 1366x768 screens
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-display text-[26px] font-semibold">Network overview</h2>
        <p className="text-[13px] text-so-text-muted">
          {updatedAt.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })} · {totals.hubs} hubs, {totals.fleet} shared vehicles ({totals.atHubs ?? totals.fleet} at hubs · {totals.inUse ?? 0} in use)
        </p>
        {snapshot.loading && <span className="rounded bg-so-subtle px-2 py-0.5 text-xs text-so-text-secondary">Syncing…</span>}
        {snapshot.source === 'demo' && <span className="rounded bg-so-warning/10 px-2 py-0.5 text-xs text-so-warning">Demo data · API unreachable</span>}
        <Button variant="ghost" className="ml-auto !h-7 px-2.5 text-xs" disabled={snapshot.loading} onClick={() => refreshNetwork({ force: true })}>
          Refresh
        </Button>
      </div>

      <KpiStrip
        items={[
          { value: atRisk.length, of: `of ${totals.hubs}`, label: 'Hubs at risk', hint: atRisk.map((h) => h.code).join(' · ') || 'none' },
          { value: totals.available, of: `/ ${totals.fleet}`, label: 'Vehicles available', hint: `${availablePct}% · ${totals.inUse ?? 0} in use` },
          { value: `${parkingPct}%`, label: 'Parking occupancy', hint: tight ? `${tight} hubs at 85% or more` : 'all hubs below 85%', tone: tight ? 'warn' : undefined },
          // CHANGED: Make "Open incidents · see Incidents" KPI card navigate directly to Incidents page
          { value: totals.openIncidents, label: 'Open incidents', hint: totals.openIncidents ? 'see Incidents' : 'none open', tone: totals.openIncidents ? 'alert' : undefined, onClick: () => navigate(APP_ROUTES.INCIDENT_MANAGEMENT) },
        ]}
      />

      {/* CHANGED: responsive grid so side panel stacks cleanly on narrower viewports */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[1fr_320px] xl:grid-cols-[1fr_340px]">
        <Card className="relative min-h-[400px] overflow-hidden lg:min-h-0">
          <NetworkMap
            hubs={hubs}
            selectedId={selectedId}
            onSelect={setSelectedId}
            tracks={tracks}
            flows={[
              ...inFlight.filter((o) => IN_FLIGHT[o.status][2]).map((o) => ({ from: o.fromId, to: o.toId, kind: IN_FLIGHT[o.status][2] })),
              ...(suggestion ? [{ from: suggestion.from.id, to: suggestion.to.id, kind: 'suggested' }] : []),
            ]}
          />
          {issues.length > 0 && (
            // CHANGED: clamp floating card width inside map frame
            <div className="absolute top-4 left-4 z-[500] w-[min(370px,calc(100%-2rem))] rounded-xl border border-so-border bg-white shadow-hub-card">
              <div className="flex items-center justify-between border-b border-so-border px-4 py-2.5">
                <p className="text-[11px] font-semibold tracking-wider uppercase">
                  Needs a decision <span className="ml-1 rounded-full bg-so-inverse px-1.5 text-white">{issues.length}</span>
                </p>
                <span className="text-xs text-so-text-muted">by time to impact</span>
              </div>
              {issues.slice(0, 3).map(({ hub, when, text, action, to }) => (
                <div key={hub.id} className="flex items-center gap-3 border-b border-so-border px-4 py-2.5 last:border-0">
                  <span className={`h-9 w-[3px] rounded ${when === 'now' ? 'bg-so-danger' : 'bg-so-warning'}`} />
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="truncate font-medium">{hub.name}</p>
                    <p className="truncate text-xs text-so-text-muted">
                      <span className={when === 'now' ? 'text-so-danger' : 'text-so-warning'}>{when}</span> · {text}
                    </p>
                  </div>
                  <Button onClick={() => navigate(to)}>{action}</Button>
                </div>
              ))}
            </div>
          )}
          {selectedId && (
            <div className="absolute right-4 bottom-4 z-[500] rounded-xl border border-so-border bg-white px-4 py-3 text-[13px] shadow-hub-card">
              {(() => {
                const hub = hubs.find((h) => h.id === selectedId);
                return (
                  <>
                    <p className="font-medium">
                      {hub.name} <span className="text-so-text-muted">{hub.code}</span>
                    </p>
                    <p className="text-so-text-muted">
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
              <span className="text-xs text-so-text-muted">from current state</span>
            </div>
            {suggestion ? (
              <>
                <div className="rounded-lg bg-so-base px-3 py-2.5 text-[13px]">
                  <p className="font-medium">
                    {suggestion.from.code} {suggestion.from.name} → {suggestion.to.code} {suggestion.to.name}
                  </p>
                  <p className="text-xs text-so-text-muted">{suggestion.count} vehicles · dotted line on the map</p>
                </div>
                <div className="my-3 flex justify-between text-[13px]">
                  <span className="text-so-text-muted">{suggestion.to.code} availability</span>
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
              <p className="text-[13px] text-so-text-muted">{dismissed ? 'Suggestion dismissed.' : 'Network is balanced — no move needed.'}</p>
            )}
          </Card>

          <Card className="px-4 py-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-[17px] font-semibold">Orders in flight</h3>
              <Link to={APP_ROUTES.DISPATCH} className="text-[13px] font-medium">
                All orders →
              </Link>
            </div>
            {inFlight.length === 0 && <p className="mt-2 text-[13px] text-so-text-muted">No dispatch orders in flight.</p>}
            {inFlight.slice(0, 4).map((o) => {
              // CHANGED: Resolve hub name by id, code, or API-provided hub name so "—" never appears
              const from = snapshot.hubs.find((h) => h.id === o.fromId || h.code === o.fromId);
              const to = snapshot.hubs.find((h) => h.id === o.toId || h.code === o.toId);
              const fromLabel = from?.name?.split(' ')[0] ?? o.fromHubName?.split(' ')[0] ?? o.fromId;
              const toLabel = to?.name?.split(' ')[0] ?? o.toHubName?.split(' ')[0] ?? o.toId;
              const [tone, label] = IN_FLIGHT[o.status];
              return (
                <Link key={o.code} to={APP_ROUTES.DISPATCH} className="mt-2 flex items-center gap-2 border-t border-so-border pt-2 first-of-type:border-0">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px]">
                      {fromLabel} → {toLabel}
                    </span>
                    <span className="block text-xs text-so-text-muted">
                      {o.code} · {o.qty} vehicles
                    </span>
                  </span>
                  <Tag tone={tone} hollow={tone === 'neutral'}>
                    {label}
                  </Tag>
                </Link>
              );
            })}
          </Card>

          <MapLegend
            lines={[
              ['', 'Order in transit'],
              ['6 4', 'Order accepted, not dispatched'],
              ['2 3', 'Suggested move (not an order yet)'],
            ]}
            extra={[
              [<span key="trip" className="size-4 rounded-full border-2 border-white bg-[#1d4ed8] shadow" />, 'Vehicle on a trip · solid = travelled, faded = remaining route'],
            ]}
          />
        </div>
      </div>
    </div>
  );
}
