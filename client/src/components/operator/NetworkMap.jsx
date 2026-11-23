import { useEffect, useMemo } from 'react';
import { AttributionControl, CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const RING = { ink: '#10241a', amber: '#a35a0b', track: '#e2e6df', red: '#bf3434' };

// SO-01 legend: ring = share of shared vehicles available, amber under 15 %,
// P badge = parking ≥ 85 %, plug badge = charging offline (amber when under half online), red = open incidents.
function ringHtml(hub, selected) {
  const ratio = hub.fleet ? Math.min(1, hub.vehiclesAvailable / hub.fleet) : 0;
  const short = ratio < 0.15;
  const parkRatio = hub.parkingTotal ? hub.parkingUsed / hub.parkingTotal : 0;
  const full = parkRatio >= 0.95;
  const closed = hub.open === false;
  const stressed = hub.simTone === 'stressed' || (!hub.simTone && (short || full));
  const coordinated = hub.simTone === 'coordinated';
  const r = 17;
  const c = 2 * Math.PI * r;
  const stroke = closed ? '#9aa39b' : stressed ? RING.red : short ? RING.amber : coordinated ? '#057a0e' : RING.ink;
  const haloColor = stressed ? RING.red : short ? RING.amber : coordinated ? '#057a0e' : null;
  const pulseRing =
    stressed && !closed
      ? `<circle cx="24" cy="24" r="22" fill="none" stroke="${RING.red}" stroke-width="2" class="sim-pulse-ring"/>`
      : coordinated && !closed
        ? `<circle cx="24" cy="24" r="22" fill="none" stroke="#057a0e" stroke-width="1.5" opacity="0.45"/>`
        : '';
  const halo =
    haloColor && !closed
      ? `<circle cx="24" cy="24" r="23" fill="${haloColor}" opacity="${stressed ? '0.2' : '0.12'}"/>`
      : '';
  const badges = [];
  if (hub.parkingTotal && parkRatio >= 0.85) badges.push(['P', full ? RING.red : RING.amber]);
  if (hub.portsTotal && hub.portsOnline < hub.portsTotal) {
    badges.push(['⚡', hub.portsOnline < hub.portsTotal / 2 ? RING.red : RING.amber]);
  }
  if (hub.openIncidents) badges.push([String(hub.openIncidents), RING.red]);
  const badgeHtml = badges
    .map(
      ([text, color], i) =>
        `<span style="position:absolute;left:38px;top:${4 + i * 15}px;width:15px;height:15px;border-radius:50%;background:${color};color:#fff;font:600 9px/15px Inter,sans-serif;text-align:center;border:1.5px solid #fff">${text}</span>`,
    )
    .join('');
  const simTag = hub.simLabel
    ? `<span style="display:inline-block;margin-left:5px;border-radius:3px;padding:0 4px;background:${stressed ? '#fbeaea' : coordinated ? '#e6f4ec' : '#eef1ef'};font:600 10px/15px Inter,sans-serif;color:${stressed ? RING.red : coordinated ? '#057a0e' : '#4e5b54'}">${escapeHtml(hub.simLabel)}</span>`
    : '';
  const label = `<span style="position:absolute;left:${badges.length ? 56 : 50}px;top:14px;white-space:nowrap;background:#fff;border:1px solid ${stressed ? RING.red : coordinated ? '#1e7a45' : '#dde3da'};border-radius:4px;padding:1px 6px;font:500 12px/18px Inter,sans-serif;color:#000;box-shadow:0 2px 6px rgba(0,0,0,0.06)">${escapeHtml(
    hub.name,
  )} <span style="color:#737373">${escapeHtml(hub.code ?? '')}</span>${simTag}</span>`;
  const countText = closed ? '–' : hub.vehiclesAvailable;
  const fontSize = String(countText).length >= 3 ? 11 : 13;
  return `<div style="position:relative;width:48px;height:48px;opacity:${closed ? 0.55 : 1}">
    <svg width="48" height="48" viewBox="0 0 48 48" style="display:block;overflow:visible">
      ${pulseRing}
      ${halo}
      <circle cx="24" cy="24" r="${r}" fill="#fff" stroke="${RING.track}" stroke-width="5"/>
      <circle cx="24" cy="24" r="${r}" fill="none" stroke="${stroke}" stroke-width="5" stroke-dasharray="${c * ratio} ${c}" transform="rotate(-90 24 24)" stroke-linecap="butt"/>
      ${selected ? `<circle cx="24" cy="24" r="23" fill="none" stroke="${RING.ink}" stroke-width="1.5"/>` : ''}
      <text x="24" y="${fontSize === 11 ? 28 : 28.5}" text-anchor="middle" font-family="Inter,sans-serif" font-size="${fontSize}" font-weight="600" fill="#000">${countText}</text>
    </svg>${badgeHtml}${label}</div>`;
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

function HubMarker({ hub, selected, onSelect }) {
  const html = ringHtml(hub, selected);
  // Rebuilding the divIcon only when its HTML changes keeps playback at 60 fps from thrashing the DOM.
  const icon = useMemo(() => L.divIcon({ className: '', html, iconSize: [48, 48], iconAnchor: [24, 24] }), [html]);
  return (
    <Marker
      position={[hub.lat, hub.lng]}
      icon={icon}
      eventHandlers={onSelect ? { click: () => onSelect(hub.id) } : undefined}
      keyboard={false}
    />
  );
}

const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

const FLOW_STYLE = {
  transit: { color: '#13281e', weight: 2 },
  accepted: { color: '#13281e', weight: 2, dashArray: '8 6' },
  suggested: { color: '#13281e', weight: 2, dashArray: '2 5' },
  trip: { color: '#057a0e', weight: 1.5, opacity: 0.35 },
  rebalance: { color: '#057a0e', weight: 2.5, dashArray: '7 6', className: 'sim-flow-dash' },
  redirect: { color: '#2f5fd0', weight: 2.5, dashArray: '7 6', className: 'sim-flow-dash' },
};

function FitBounds({ hubs }) {
  const map = useMap();
  const key = hubs.map((h) => h.id).join();
  useEffect(() => {
    if (!hubs.length) return;
    map.fitBounds(
      hubs.map((h) => [h.lat, h.lng]),
      { padding: [60, 60], maxZoom: 15 },
    );
    // Only refit when the set of hubs changes, not on every playback frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

/**
 * Shared map for UI-11 (live) and UI-16 (simulated). `flows` are hub-to-hub lines
 * ({ from, to, kind, label? }); `movers` are vehicles in transit ({ id, from, to, progress, kind?, color? }).
 */
export default function NetworkMap({ hubs, flows = [], movers = [], selectedId, onSelect, maxBounds, minZoom, children }) {
  const byId = useMemo(() => Object.fromEntries(hubs.map((h) => [h.id, h])), [hubs]);

  // Offset parallel flows between the same pair of hubs so green rebalance and blue redirect arrows stay distinct.
  const flowOffsets = useMemo(() => {
    const groups = new Map();
    flows.forEach((f, idx) => {
      const key = [f.from, f.to].sort().join('::');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(idx);
    });
    const offsets = new Array(flows.length).fill(0);
    groups.forEach((indices) => {
      if (indices.length <= 1) return;
      indices.forEach((idx, pos) => {
        offsets[idx] = (pos - (indices.length - 1) / 2) * 0.0022;
      });
    });
    return offsets;
  }, [flows]);

  const pointAlong = (a, b, p, offset = 0) => {
    const baseLat = a.lat + (b.lat - a.lat) * p;
    const baseLng = a.lng + (b.lng - a.lng) * p;
    if (!offset) return [baseLat, baseLng];
    const dLat = b.lat - a.lat;
    const dLng = b.lng - a.lng;
    const len = Math.hypot(dLat, dLng) || 1;
    const perpLat = -dLng / len;
    const perpLng = dLat / len;
    const arc = Math.sin(p * Math.PI) * offset;
    return [baseLat + perpLat * arc, baseLng + perpLng * arc];
  };

  return (
    // isolate: keeps Leaflet's internal z-indexes below the cards overlaid on the map.
    <MapContainer
      center={[10.875, 106.8]}
      zoom={14}
      minZoom={minZoom}
      maxBounds={maxBounds}
      maxBoundsViscosity={maxBounds ? 0.9 : undefined}
      zoomControl={false}
      attributionControl={false}
      className="isolate size-full bg-hub-map"
    >
      <AttributionControl position="bottomright" prefix={false} />
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url={TILE_URL}
        maxZoom={19}
      />
      <FitBounds hubs={hubs} />
      {flows.map((flow, i) => {
        const a = byId[flow.from];
        const b = byId[flow.to];
        if (!a || !b) return null;
        const offset = flowOffsets[i] ?? 0;
        const positions = offset
          ? [0, 0.25, 0.5, 0.75, 1].map((p) => pointAlong(a, b, p, offset))
          : [[a.lat, a.lng], [b.lat, b.lng]];
        return (
          <Polyline key={`${flow.from}-${flow.to}-${flow.kind}-${i}`} positions={positions} pathOptions={FLOW_STYLE[flow.kind] ?? FLOW_STYLE.suggested}>
            {flow.label && (
              <Tooltip permanent direction="center" className="!border-so-border !bg-white/95 !px-1.5 !py-0.5 !text-[11px] !font-medium !text-so-text !shadow-sm">
                {flow.label}
              </Tooltip>
            )}
          </Polyline>
        );
      })}
      {movers.map((m) => {
        const a = byId[m.from];
        const b = byId[m.to];
        if (!a || !b) return null;
        const matchIdx = m.kind ? flows.findIndex((f) => f.from === m.from && f.to === m.to && f.kind === m.kind) : -1;
        const offset = matchIdx >= 0 ? flowOffsets[matchIdx] ?? 0 : 0;
        const pos = pointAlong(a, b, m.progress, offset);
        const dotColor = m.color ?? '#057a0e';
        return (
          <CircleMarker
            key={m.id}
            center={pos}
            radius={m.kind ? 5.5 : 3.5}
            pathOptions={{ color: '#fff', weight: m.kind ? 2 : 1, fillColor: dotColor, fillOpacity: 1 }}
            interactive={false}
          />
        );
      })}
      {hubs.map((hub) => (
        <HubMarker key={hub.id} hub={hub} selected={hub.id === selectedId} onSelect={onSelect} />
      ))}
      {children}
    </MapContainer>
  );
}
