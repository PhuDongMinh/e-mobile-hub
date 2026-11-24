import { useEffect, useMemo } from 'react';
import { AttributionControl, CircleMarker, MapContainer, Marker, Polyline, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const ROLE = { send: '#d93025', receive: '#1f9d3a', move: '#2f5fd0' };
const RING = { ink: '#10241a', amber: '#a35a0b', track: '#e2e6df', red: '#bf3434' };

// SO-01 legend: ring = share of shared vehicles available, amber under 15 %,
// P badge = parking ≥ 85 %, plug badge = charging offline (amber when under half online), red = open incidents.
function ringHtml(hub, selected) {
  const byParking = hub.parkingView === true;
  const ratio = byParking ? (hub.parkingTotal ? Math.min(1, hub.parkingUsed / hub.parkingTotal) : 0) : hub.fleet ? Math.min(1, hub.vehiclesAvailable / hub.fleet) : 0;
  const short = byParking ? ratio >= 0.9 : ratio < 0.15;
  const closed = hub.open === false;
  const r = 17;
  const c = 2 * Math.PI * r;
  const stroke = closed ? '#9aa39b' : short ? RING.amber : RING.ink;
  const halo = short && !closed ? `<circle cx="24" cy="24" r="23" fill="${RING.amber}" opacity="0.14"/>` : '';
  const roleColor = ROLE[hub.role];
  const roleHalo = roleColor ? `<circle cx="24" cy="24" r="23" fill="${roleColor}" fill-opacity="0.22" stroke="${roleColor}" stroke-width="3"/>` : '';
  const badges = [];
  if (hub.parkingTotal && hub.parkingUsed / hub.parkingTotal >= 0.85) badges.push(['P', RING.amber]);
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
  const label = `<span style="position:absolute;left:${badges.length ? 56 : 50}px;top:14px;white-space:nowrap;background:#fff;border:${roleColor ? `2px solid ${roleColor}` : '1px solid #dde3da'};border-radius:4px;padding:1px 6px;font:500 12px/18px Inter,sans-serif;color:#000">${escapeHtml(
    hub.name,
  )} <span style="color:#737373">${escapeHtml(hub.code ?? '')}</span></span>`;
  return `<div style="position:relative;width:48px;height:48px;opacity:${closed ? 0.55 : 1}">
    <svg width="48" height="48" viewBox="0 0 48 48" style="display:block">
      ${halo}${roleHalo}
      <circle cx="24" cy="24" r="${r}" fill="#fff" stroke="${RING.track}" stroke-width="5"/>
      <circle cx="24" cy="24" r="${r}" fill="none" stroke="${stroke}" stroke-width="5" stroke-dasharray="${c * ratio} ${c}" transform="rotate(-90 24 24)" stroke-linecap="butt"/>
      ${selected ? `<circle cx="24" cy="24" r="23" fill="none" stroke="${RING.ink}" stroke-width="1.5"/>` : ''}
      <text x="24" y="28.5" text-anchor="middle" font-family="Inter,sans-serif" font-size="13" font-weight="600" fill="#000">${closed ? '–' : byParking ? hub.parkingUsed : hub.vehiclesAvailable}</text>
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
 * ({ from, to, kind }); `movers` are vehicles in transit ({ id, from, to, progress }).
 */
export default function NetworkMap({ hubs, flows = [], movers = [], selectedId, onSelect, children }) {
  const byId = useMemo(() => Object.fromEntries(hubs.map((h) => [h.id, h])), [hubs]);
  const at = (a, b, p) => [a.lat + (b.lat - a.lat) * p, a.lng + (b.lng - a.lng) * p];

  return (
    // isolate: keeps Leaflet's internal z-indexes below the cards overlaid on the map.
    <MapContainer center={[10.85, 106.77]} zoom={12} zoomControl={false} attributionControl={false} className="isolate size-full bg-hub-map">
      <AttributionControl position="bottomright" prefix={false} />
      {/* CHANGED: Switch from CARTO (which shows API KEY REQUIRED watermark) to OpenStreetMap tiles like HubMap.jsx */}
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <FitBounds hubs={hubs} />
      {flows.map((flow, i) => {
        const a = byId[flow.from];
        const b = byId[flow.to];
        if (!a || !b) return null;
        return <Polyline key={`${flow.from}-${flow.to}-${flow.kind}-${i}`} positions={[[a.lat, a.lng], [b.lat, b.lng]]} pathOptions={flow.color ? { ...FLOW_STYLE[flow.kind], color: flow.color, weight: 3 } : FLOW_STYLE[flow.kind]} />;
      })}
      {flows.filter((flow) => flow.color).map((flow, i) => {
        const a = byId[flow.from];
        const b = byId[flow.to];
        if (!a || !b) return null;
        return <CircleMarker key={`end-${flow.from}-${flow.to}-${i}`} center={at(a, b, 0.88)} radius={5} pathOptions={{ color: '#fff', weight: 1.5, fillColor: flow.color, fillOpacity: 1 }} interactive={false} />;
      })}
      {movers.map((m) => {
        const a = byId[m.from];
        const b = byId[m.to];
        if (!a || !b) return null;
        return (
          <CircleMarker
            key={m.id}
            center={at(a, b, m.progress)}
            radius={3.5}
            pathOptions={{ color: '#fff', weight: 1, fillColor: m.color ?? '#057a0e', fillOpacity: 1 }}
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
