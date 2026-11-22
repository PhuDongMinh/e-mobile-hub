import { useEffect, useMemo, useState } from 'react';
import NetworkMap from '../../components/operator/NetworkMap.jsx';
import { Card } from '../../components/operator/NetworkParts.jsx';
import { fetchNetworkSnapshot } from '../../services/networkService.js';
import { previewParkingRedirect } from '../../services/parkingRedirect.js';

const pad = (n) => String(n).padStart(2, '0');

export default function UI16WhatIfSimulationPage() {
  const [snapshot, setSnapshot] = useState(null);
  const [sourceHubId, setSourceHubId] = useState('');
  const [returnCount, setReturnCount] = useState('1');

  useEffect(() => {
    fetchNetworkSnapshot().then((current) => {
      setSnapshot(current);
      setSourceHubId(current.hubs[0]?.id ?? '');
    });
  }, []);

  const hubs = snapshot?.hubs ?? [];
  const sourceHub = hubs.find((hub) => hub.id === sourceHubId);
  const count = Number(returnCount);
  const preview = useMemo(
    () => (snapshot && sourceHubId && Number.isInteger(count) && count > 0 ? previewParkingRedirect(hubs, sourceHubId, count) : null),
    [snapshot, sourceHubId, count],
  );
  const destinationId = preview?.redirected ? preview.toHubId : null;
  const flows = destinationId ? [{ from: sourceHubId, to: destinationId, kind: 'suggested' }] : [];
  const mapHubs = hubs.map((hub, index) => ({ ...hub, code: hub.code ?? `HUB-${pad(index + 1)}` }));

  if (!snapshot) return <p className="text-sm text-so-text-muted">Reading current network state…</p>;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-2xl leading-8 font-bold">What-if · parking overflow</h2>
        <p className="mt-1 text-[13px] text-so-text-muted">
          Uses the current network snapshot. If the selected hub cannot fit the returning vehicles, preview a redirect to the nearest active hub with enough free parking.
        </p>
      </div>

      <div className="grid grid-cols-[380px_1fr] gap-4">
        <Card className="p-5">
          <h3 className="font-display text-[17px] font-semibold">Current return situation</h3>
          <div className="mt-4 space-y-4 text-[13px]">
            <label className="block">
              <span className="mb-1 block font-medium">Hub the rider is returning to</span>
              <select value={sourceHubId} onChange={(e) => setSourceHubId(e.target.value)} className="w-full rounded-lg border border-so-border bg-white px-3 py-2">
                {hubs.map((hub) => (
                  <option key={hub.id} value={hub.id}>{hub.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block font-medium">Vehicles being returned now</span>
              <input
                type="number"
                min="1"
                step="1"
                value={returnCount}
                onChange={(e) => setReturnCount(e.target.value)}
                className="w-28 rounded-lg border border-so-border px-3 py-2 tabular-nums"
              />
            </label>

            {sourceHub && preview && (
              <div className={`rounded-lg border px-3 py-3 ${preview.redirected ? 'border-so-warning bg-so-warning-bg' : 'border-so-border bg-so-base'}`}>
                <p className="font-medium">{sourceHub.name}</p>
                <p className="mt-1 text-so-text-muted">
                  Current parking: {preview.sourceUsed}/{preview.sourceTotal} used · {preview.sourceFree} free
                </p>
                {preview.redirected ? (
                  preview.accepted ? (
                    <div className="mt-3 border-t border-so-border pt-3">
                      <p className="font-semibold">Redirect to {preview.toHub.name}</p>
                      <p className="mt-1 text-so-text-muted">Nearest active hub that can fit all {count} returning vehicle{count === 1 ? '' : 's'}.</p>
                      <p className="mt-1 text-so-text-muted">Destination parking after preview: {preview.toHubUsedAfter}/{preview.toHub.parkingTotal} used.</p>
                    </div>
                  ) : (
                    <p className="mt-3 border-t border-so-border pt-3 text-so-danger">No other active hub currently has enough free parking for all {count} vehicles.</p>
                  )
                ) : (
                  <p className="mt-3 border-t border-so-border pt-3 text-so-available">This hub has enough free parking. No redirect is needed.</p>
                )}
              </div>
            )}

            {!preview && <p className="text-so-danger">Enter a whole number of vehicles greater than zero.</p>}
            <p className="text-xs text-so-text-muted">Preview only. It reads the current snapshot and does not change live hub data or predict future demand.</p>
          </div>
        </Card>

        <Card className="relative h-[560px] overflow-hidden">
          <NetworkMap hubs={mapHubs} flows={flows} selectedId={sourceHubId} onSelect={setSourceHubId} />
          <div className="absolute top-4 left-4 z-[500] max-w-[330px] rounded-xl border border-so-border bg-white px-3.5 py-3 shadow-hub-card">
            <p className="text-xs font-semibold uppercase tracking-wider text-so-text-muted">Current network · {snapshot.totals.hubs} hubs</p>
            <p className="mt-1 text-[13px] text-so-text-secondary">Dashed line shows the suggested return route.</p>
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="border-b border-so-border px-4 py-3">
          <h3 className="font-display text-[17px] font-semibold">Parking capacity right now</h3>
          <p className="mt-1 text-xs text-so-text-muted">The table shows the live snapshot and the selected redirect preview, not a future timeline.</p>
        </div>
        <div className="overflow-auto">
          <table className="w-full text-left text-[13px] tabular-nums">
            <thead className="bg-so-base text-xs text-so-text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Hub</th>
                <th className="px-4 py-2 font-medium">State</th>
                <th className="px-4 py-2 font-medium">Parking used</th>
                <th className="px-4 py-2 font-medium">Free now</th>
                <th className="px-4 py-2 font-medium">After preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-so-border">
              {hubs.map((hub) => {
                const selectedDestination = preview?.accepted && preview.redirected && hub.id === preview.toHubId;
                const after = selectedDestination ? preview.toHubUsedAfter : hub.parkingUsed;
                const open = hub.status !== 'DEACTIVATED';
                return (
                  <tr key={hub.id} className={selectedDestination ? 'bg-[#e8eefb]' : ''}>
                    <td className="px-4 py-2.5 font-medium">{hub.name}</td>
                    <td className="px-4 py-2.5">{open ? 'Active' : 'Inactive'}</td>
                    <td className="px-4 py-2.5">{hub.parkingUsed}/{hub.parkingTotal}</td>
                    <td className="px-4 py-2.5">{Math.max(0, hub.parkingTotal - hub.parkingUsed)}</td>
                    <td className="px-4 py-2.5">{after}/{hub.parkingTotal}{selectedDestination ? ' · receives return' : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
