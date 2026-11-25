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
  const closed = hub.open === false;
  const r = 17;
  const c = 2 * Math.PI * r;
  const stroke = closed ? '#9aa39b' : short ? RING.amber : RING.ink;
  const halo = short && !closed ? `<circle cx="24" cy="24" r="23" fill="${RING.amber}" opacity="0.14"/>` : '';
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
  const label = `<span style="position:absolute;left:${badges.length ? 56 : 50}px;top:14px;white-space:nowrap;background:#fff;border:1px solid #dde3da;border-radius:4px;padding:1px 6px;font:500 12px/18px Inter,sans-serif;color:#000">${escapeHtml(
    hub.name,
  )} <span style="color:#737373">${escapeHtml(hub.code ?? '')}</span></span>`;
  return `<div style="position:relative;width:48px;height:48px;opacity:${closed ? 0.55 : 1}">
    <svg width="48" height="48" viewBox="0 0 48 48" style="display:block">
      ${halo}
      <circle cx="24" cy="24" r="${r}" fill="#fff" stroke="${RING.track}" stroke-width="5"/>
      <circle cx="24" cy="24" r="${r}" fill="none" stroke="${stroke}" stroke-width="5" stroke-dasharray="${c * ratio} ${c}" transform="rotate(-90 24 24)" stroke-linecap="butt"/>
      ${selected ? `<circle cx="24" cy="24" r="23" fill="none" stroke="${RING.ink}" stroke-width="1.5"/>` : ''}
      <text x="24" y="28.5" text-anchor="middle" font-family="Inter,sans-serif" font-size="13" font-weight="600" fill="#000">${closed ? '–' : hub.vehiclesAvailable}</text>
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

/** Màu tách biệt rõ trên nền OSM; mỗi chuyến lấy 1 màu cố định theo tripId. */
const TRACK_COLORS = ['#2563eb', '#dc2626', '#9333ea', '#ea580c', '#0891b2', '#db2777', '#65a30d', '#4f46e5', '#b45309', '#0d9488'];

function trackColor(tripId) {
  let hash = 0;
  for (const ch of String(tripId)) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return TRACK_COLORS[Math.abs(hash) % TRACK_COLORS.length];
}

const RAD = Math.PI / 180;

/** Hướng (độ, 0 = Bắc, theo chiều kim đồng hồ) từ a tới b, dạng [lat, lng]. Đủ chính xác ở phạm vi một thành phố. */
function bearing(a, b) {
  const dx = (b[1] - a[1]) * Math.cos(((a[0] + b[0]) / 2) * RAD);
  const dy = b[0] - a[0];
  return (Math.atan2(dx, dy) / RAD + 360) % 360;
}

/** Khoảng cách xấp xỉ (mét) giữa 2 điểm [lat, lng]. */
function distanceM(a, b) {
  const dx = (b[1] - a[1]) * Math.cos(((a[0] + b[0]) / 2) * RAD);
  return Math.hypot(b[0] - a[0], dx) * 111_320;
}

/** Ký hiệu xe: tam giác nhỏ màu của chuyến, viền trắng, mũi chỉ hướng đang chạy. Nhỏ gọn để vài trăm xe vẫn dễ nhìn. */
function vehicleIcon(color, deg) {
  return L.divIcon({
    className: '',
    html: `<svg width="18" height="18" viewBox="0 0 18 18" style="display:block;overflow:visible;transform:rotate(${deg}deg);filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.45))">
      <path d="M9 1.5 L15.5 16 L9 12.5 L2.5 16 Z" fill="${color}" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/>
    </svg>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}

/** Hướng hiện tại của xe: từ vị trí xe tới điểm kế tiếp trên tuyến (cuối tuyến thì lấy đoạn cuối). */
function headingOf(path, split, position) {
  const here = [position.lat, position.lng];
  const nextPoint = path.slice(split).find((p) => distanceM(here, p) > 1);
  if (nextPoint) return bearing(here, nextPoint);
  return path.length > 1 ? bearing(path[path.length - 2], path[path.length - 1]) : 0;
}

/** Một xe đang chạy: chỉ vẽ tam giác chỉ hướng ở vị trí hiện tại (không vẽ đường đi để bản đồ gọn khi có nhiều xe). */
function TrackedVehicle({ track, from, to }) {
  const { path = [], position, progress = 0 } = track;
  const color = trackColor(track.tripId);
  const deg = Math.round(headingOf(path, Math.max(1, track.splitIndex ?? 1), position) / 5) * 5;
  const icon = useMemo(() => vehicleIcon(color, deg), [color, deg]);

  return (
    // zIndexOffset: vẽ đè lên marker hub, kể cả lúc xe vừa rời hub.
    <Marker position={[position.lat, position.lng]} icon={icon} zIndexOffset={1000} keyboard={false}>
      <Tooltip direction="top" offset={[0, -10]}>
        <div className="text-xs">
          <p className="font-semibold" style={{ color }}>{track.vehicleId}</p>
          <p>
            {from?.name ?? track.startHubId} → {to?.name ?? track.endHubId}
          </p>
          <p>
            {Math.round(progress * 100)}% · {track.speedKmh} km/h · pin {Math.round(track.batterySoc)}%
          </p>
        </div>
      </Tooltip>
    </Marker>
  );
}

/**
 * Shared map for UI-11 (live) and UI-16 (simulated). `flows` are hub-to-hub lines
 * ({ from, to, kind }); `movers` are vehicles in transit ({ id, from, to, progress });
 * `tracks` are vehicles on a real road route from the tracking API ({ tripId, position, path, progress, ... }).
 */
export default function NetworkMap({ hubs, flows = [], movers = [], tracks = [], selectedId, onSelect, children }) {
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
        return <Polyline key={`${flow.from}-${flow.to}-${flow.kind}-${i}`} positions={[[a.lat, a.lng], [b.lat, b.lng]]} pathOptions={FLOW_STYLE[flow.kind]} />;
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
      {tracks.map((track) => (
        <TrackedVehicle key={track.tripId} track={track} from={byId[track.startHubId]} to={byId[track.endHubId]} />
      ))}
      {hubs.map((hub) => (
        <HubMarker key={hub.id} hub={hub} selected={hub.id === selectedId} onSelect={onSelect} />
      ))}
      {children}
    </MapContainer>
  );
}
