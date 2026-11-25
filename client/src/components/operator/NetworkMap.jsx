import { useEffect, useMemo, useState } from 'react';
import { AttributionControl, CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const ROLE = { send: '#d93025', receive: '#1f9d3a', move: '#2f5fd0' };
const RING = { ink: '#10241a', amber: '#a35a0b', track: '#e2e6df', red: '#bf3434' };

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

const LABEL_POS_STYLE = {
  right: (padRight) => `left:${padRight}px;top:24px;transform:translateY(-50%);`,
  left: () => `right:52px;top:24px;transform:translateY(-50%);text-align:right;`,
  top: () => `left:24px;bottom:52px;transform:translateX(-50%);text-align:center;`,
  bottom: () => `left:24px;top:52px;transform:translateX(-50%);text-align:center;`,
  'top-right': (padRight) => `left:${padRight - 4}px;bottom:40px;`,
  'top-left': () => `right:48px;bottom:40px;text-align:right;`,
  'bottom-right': (padRight) => `left:${padRight - 4}px;top:40px;`,
  'bottom-left': () => `right:48px;top:40px;text-align:right;`,
};

function getBadges(hub) {
  const parkRatio = hub.parkingTotal ? hub.parkingUsed / hub.parkingTotal : 0;
  const full = parkRatio >= 0.95;
  const badges = [];
  if (hub.parkingTotal && parkRatio >= 0.85) badges.push(['P', full ? RING.red : RING.amber]);
  if (hub.portsTotal && hub.portsOnline < hub.portsTotal) {
    badges.push(['⚡', hub.portsOnline < hub.portsTotal / 2 ? RING.red : RING.amber]);
  }
  if (hub.openIncidents) badges.push([String(hub.openIncidents), RING.red]);
  return badges;
}

// SO-01 legend: ring = share of shared vehicles available, amber under 15 %,
// P badge = parking ≥ 85 %, plug badge = charging offline (amber when under half online), red = open incidents.
function ringHtml(hub, selected, placement = 'right') {
  const byParking = hub.parkingView === true;
  const ratio = byParking ? (hub.parkingTotal ? Math.min(1, hub.parkingUsed / hub.parkingTotal) : 0) : hub.fleet ? Math.min(1, hub.vehiclesAvailable / hub.fleet) : 0;
  const short = byParking ? ratio >= 0.9 : ratio < 0.15;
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
  const roleColor = ROLE[hub.role];
  const roleHalo = roleColor ? `<circle cx="24" cy="24" r="23" fill="${roleColor}" fill-opacity="0.22" stroke="${roleColor}" stroke-width="3"/>` : '';
  const badges = getBadges(hub);
  const badgeHtml = badges
    .map(
      ([text, color], i) =>
        `<span style="position:absolute;left:38px;top:${4 + i * 15}px;width:15px;height:15px;border-radius:50%;background:${color};color:#fff;font:600 9px/15px Inter,sans-serif;text-align:center;border:1.5px solid #fff">${text}</span>`,
    )
    .join('');

  const simTag = hub.simLabel
    ? `<div style="margin-top:2px;display:inline-block;border-radius:3px;padding:0 4px;background:${stressed ? '#fbeaea' : coordinated ? '#e6f4ec' : '#eef1ef'};font:600 10px/14px Inter,sans-serif;color:${stressed ? RING.red : coordinated ? '#057a0e' : '#4e5b54'}">${escapeHtml(hub.simLabel)}</div>`
    : '';

  const padRight = badges.length ? 56 : 50;
  const posCss = (LABEL_POS_STYLE[placement] ?? LABEL_POS_STYLE.right)(padRight);
  const label = `<div style="position:absolute;${posCss}pointer-events:auto;white-space:nowrap;background:rgba(255,255,255,0.96);border:${roleColor ? `2px solid ${roleColor}` : `1px solid ${stressed ? RING.red : coordinated ? '#1e7a45' : '#dde3da'}`};border-radius:5px;padding:2px 7px;font:500 11.5px/15px Inter,sans-serif;color:#000;box-shadow:0 2px 6px rgba(0,0,0,0.08)">
    <div>${escapeHtml(hub.name)} <span style="color:#737373">${escapeHtml(hub.code ?? '')}</span></div>${simTag}
  </div>`;

  const countText = closed ? '–' : byParking ? hub.parkingUsed : hub.vehiclesAvailable;
  const fontSize = String(countText).length >= 3 ? 11 : 13;
  return `<div style="position:relative;width:48px;height:48px;opacity:${closed ? 0.55 : 1}">
    <svg width="48" height="48" viewBox="0 0 48 48" style="display:block;overflow:visible">
      ${pulseRing}
      ${halo}${roleHalo}
      <circle cx="24" cy="24" r="${r}" fill="#fff" stroke="${RING.track}" stroke-width="5"/>
      <circle cx="24" cy="24" r="${r}" fill="none" stroke="${stroke}" stroke-width="5" stroke-dasharray="${c * ratio} ${c}" transform="rotate(-90 24 24)" stroke-linecap="butt"/>
      ${selected ? `<circle cx="24" cy="24" r="23" fill="none" stroke="${RING.ink}" stroke-width="1.5"/>` : ''}
      <text x="24" y="${fontSize === 11 ? 28 : 28.5}" text-anchor="middle" font-family="Inter,sans-serif" font-size="${fontSize}" font-weight="600" fill="#000">${countText}</text>
    </svg>${badgeHtml}${label}</div>`;
}

function HubMarker({ hub, selected, placement, onSelect }) {
  const html = ringHtml(hub, selected, placement);
  // Rebuilding the divIcon only when its HTML changes keeps playback at 60 fps from thrashing the DOM.
  const icon = useMemo(() => L.divIcon({ className: '', html, iconSize: [48, 48], iconAnchor: [24, 24] }), [html]);
  return (
    <Marker
      position={[hub.lat, hub.lng]}
      icon={icon}
      zIndexOffset={selected ? 400 : 0}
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

// ---------------------------------------------------------------------------
// Smart non-overlapping hub label placement
// ---------------------------------------------------------------------------

function rectsOverlapArea(a, b) {
  const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  return ix * iy;
}

function segmentIntersectsRect(x1, y1, x2, y2, r) {
  if (Math.max(x1, x2) < r.x1 || Math.min(x1, x2) > r.x2 || Math.max(y1, y2) < r.y1 || Math.min(y1, y2) > r.y2) {
    return false;
  }
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const checks = [
    [-dx, x1 - r.x1],
    [dx, r.x2 - x1],
    [-dy, y1 - r.y1],
    [dy, r.y2 - y1],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const ratio = q / p;
      if (p < 0) {
        if (ratio > t1) return false;
        if (ratio > t0) t0 = ratio;
      } else {
        if (ratio < t0) return false;
        if (ratio < t1) t1 = ratio;
      }
    }
  }
  return t0 <= t1;
}

function estimateLabelBox(hub) {
  const line1Len = (hub.name?.length ?? 0) + (hub.code ? hub.code.length + 1 : 0);
  const w1 = line1Len * 6.5 + 18;
  const w2 = hub.simLabel ? hub.simLabel.length * 5.8 + 14 : 0;
  return {
    w: Math.min(250, Math.max(90, w1, w2)),
    h: hub.simLabel ? 38 : 22,
  };
}

function candidateRect(px, py, w, h, hasBadges, dir) {
  const rPad = hasBadges ? 32 : 26;
  switch (dir) {
    case 'left':
      return { x1: px - 28 - w, y1: py - h / 2, x2: px - 28, y2: py + h / 2 };
    case 'top':
      return { x1: px - w / 2, y1: py - 28 - h, x2: px + w / 2, y2: py - 28 };
    case 'bottom':
      return { x1: px - w / 2, y1: py + 28, x2: px + w / 2, y2: py + 28 + h };
    case 'top-right':
      return { x1: px + rPad - 4, y1: py - 16 - h, x2: px + rPad - 4 + w, y2: py - 16 };
    case 'top-left':
      return { x1: px - 24 - w, y1: py - 16 - h, x2: px - 24, y2: py - 16 };
    case 'bottom-right':
      return { x1: px + rPad - 4, y1: py + 16, x2: px + rPad - 4 + w, y2: py + 16 + h };
    case 'bottom-left':
      return { x1: px - 24 - w, y1: py + 16, x2: px - 24, y2: py + 16 + h };
    case 'right':
    default:
      return { x1: px + rPad, y1: py - h / 2, x2: px + rPad + w, y2: py + h / 2 };
  }
}

const CANDIDATE_DIRS = ['right', 'left', 'top-right', 'top-left', 'bottom-right', 'bottom-left', 'top', 'bottom'];

function computeSmartPlacements(map, hubs, flows, byId, flowOffsets) {
  if (!hubs.length) return {};

  const size = map.getSize();
  const points = Object.fromEntries(
    hubs.map((h) => {
      const pt = map.latLngToContainerPoint([h.lat, h.lng]);
      return [h.id, { x: pt.x, y: pt.y }];
    }),
  );

  // Build projected flow segments so labels avoid crossing or covering any coordinate route
  const flowSegments = [];
  flows.forEach((f, idx) => {
    const a = byId[f.from];
    const b = byId[f.to];
    if (!a || !b) return;
    const offset = flowOffsets[idx] ?? 0;
    const steps = offset ? [0, 0.25, 0.5, 0.75, 1] : [0, 1];
    const pts = steps.map((p) => {
      const ll = pointAlong(a, b, p, offset);
      return map.latLngToContainerPoint(ll);
    });
    for (let k = 0; k < pts.length - 1; k += 1) {
      flowSegments.push({ x1: pts[k].x, y1: pts[k].y, x2: pts[k + 1].x, y2: pts[k + 1].y });
    }
  });

  // Hub circle obstacles
  const hubCircles = hubs.map((h) => ({
    id: h.id,
    rect: { x1: points[h.id].x - 24, y1: points[h.id].y - 24, x2: points[h.id].x + 24, y2: points[h.id].y + 24 },
  }));

  // Crowd density score: place cluster hubs & flow-connected hubs first so they claim clean outward slots
  const flowDegree = {};
  flows.forEach((f) => {
    flowDegree[f.from] = (flowDegree[f.from] ?? 0) + 1;
    flowDegree[f.to] = (flowDegree[f.to] ?? 0) + 1;
  });

  const order = [...hubs].sort((a, b) => {
    const pa = points[a.id];
    const pb = points[b.id];
    const crowdA = hubs.filter((o) => o.id !== a.id && Math.hypot(points[o.id].x - pa.x, points[o.id].y - pa.y) < 130).length;
    const crowdB = hubs.filter((o) => o.id !== b.id && Math.hypot(points[o.id].x - pb.x, points[o.id].y - pb.y) < 130).length;
    const scoreA = (flowDegree[a.id] ?? 0) * 3 + crowdA * 2;
    const scoreB = (flowDegree[b.id] ?? 0) * 3 + crowdB * 2;
    return scoreB - scoreA;
  });

  const placedRects = [];
  const placements = {};

  for (const hub of order) {
    const pt = points[hub.id];
    const { w, h } = estimateLabelBox(hub);
    const hasBadges = getBadges(hub).length > 0;

    // Local cluster centroid (within 260px) gives a natural outward left/right preference
    const nearby = hubs.filter((o) => o.id !== hub.id && Math.hypot(points[o.id].x - pt.x, points[o.id].y - pt.y) < 260);
    const localCx = nearby.length ? nearby.reduce((sum, o) => sum + points[o.id].x, pt.x) / (nearby.length + 1) : pt.x - 1;
    const preferLeft = pt.x <= localCx;

    let bestDir = preferLeft ? 'left' : 'right';
    let bestCost = Infinity;

    for (const dir of CANDIDATE_DIRS) {
      const r = candidateRect(pt.x, pt.y, w, h, hasBadges, dir);
      const inflated = { x1: r.x1 - 5, y1: r.y1 - 4, x2: r.x2 + 5, y2: r.y2 + 4 };
      let cost = 0;

      // 1. Penalize clipping viewport edges once the container is laid out
      if (size.x > 40 && size.y > 40 && (r.x1 < 10 || r.x2 > size.x - 10 || r.y1 < 10 || r.y2 > size.y - 10)) {
        cost += 25000;
      }

      // 2. Penalize floating controls (top-left Segmented control) & bottom-right selected card
      if (r.x1 < 280 && r.y1 < 64) cost += 6000;
      if (size.x > 300 && r.x2 > size.x - 280 && r.y2 > size.y - 120) cost += 2500;

      // 3. Penalize overlapping any other placed label
      for (const prev of placedRects) {
        const area = rectsOverlapArea(inflated, prev);
        if (area > 0) cost += 16000 + area * 8;
      }

      // 4. Penalize overlapping any other hub ring
      for (const hc of hubCircles) {
        if (hc.id === hub.id) continue;
        const area = rectsOverlapArea(inflated, hc.rect);
        if (area > 0) cost += 12000 + area * 6;
      }

      // 5. Penalize crossing any route/flow polyline
      for (const seg of flowSegments) {
        if (segmentIntersectsRect(seg.x1, seg.y1, seg.x2, seg.y2, inflated)) {
          cost += 9000;
        }
      }

      // 6. Subtle readability preference (horizontal sides beat diagonals, outward side beats inward side)
      const isDiag = dir.includes('-');
      const isVert = dir === 'top' || dir === 'bottom';
      if (isDiag) cost += 65;
      if (isVert) cost += 95;
      if (preferLeft && dir.includes('right')) cost += 30;
      if (!preferLeft && dir.includes('left')) cost += 30;

      if (cost < bestCost) {
        bestCost = cost;
        bestDir = dir;
      }
    }

    placements[hub.id] = bestDir;
    placedRects.push(candidateRect(pt.x, pt.y, w, h, hasBadges, bestDir));
  }

  return placements;
}

function FitBounds({ hubs, onFitted }) {
  const map = useMap();
  const key = hubs.map((h) => h.id).join();
  useEffect(() => {
    if (!hubs.length) return;
    map.fitBounds(
      hubs.map((h) => [h.lat, h.lng]),
      { padding: [60, 60], maxZoom: 15, animate: false },
    );
    onFitted?.();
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

function MapScene({ hubs, flows, movers, tracks, flowOffsets, byId, selectedId, onSelect }) {
  const map = useMap();
  const [layoutTick, setLayoutTick] = useState(0);

  useMapEvents({
    zoomend: () => setLayoutTick((t) => t + 1),
    moveend: () => setLayoutTick((t) => t + 1),
    resize: () => setLayoutTick((t) => t + 1),
  });

  const placements = useMemo(
    () => computeSmartPlacements(map, hubs, flows, byId, flowOffsets),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map, hubs, flows, byId, flowOffsets, layoutTick],
  );

  return (
    <>
      <FitBounds hubs={hubs} onFitted={() => setLayoutTick((t) => t + 1)} />
      {flows.map((flow, i) => {
        const a = byId[flow.from];
        const b = byId[flow.to];
        if (!a || !b) return null;
        const offset = flowOffsets[i] ?? 0;
        const positions = offset
          ? [0, 0.25, 0.5, 0.75, 1].map((p) => pointAlong(a, b, p, offset))
          : [[a.lat, a.lng], [b.lat, b.lng]];
        return (
          <Polyline key={`${flow.from}-${flow.to}-${flow.kind}-${i}`} positions={positions} pathOptions={flow.color ? { ...(FLOW_STYLE[flow.kind] ?? FLOW_STYLE.suggested), color: flow.color, weight: 3 } : FLOW_STYLE[flow.kind] ?? FLOW_STYLE.suggested}>
            {flow.label && (
              <Tooltip sticky direction="top" className="!border-so-border !bg-white/95 !px-2 !py-1 !text-[11px] !font-medium !text-so-text !shadow-sm">
                <span>{flow.label}</span>
                <span className="ml-1 text-so-text-muted">({a.code ?? a.name} → {b.code ?? b.name})</span>
              </Tooltip>
            )}
          </Polyline>
        );
      })}
      {flows.map((flow, i) => {
        if (!flow.color) return null;
        const a = byId[flow.from];
        const b = byId[flow.to];
        if (!a || !b) return null;
        return <CircleMarker key={`end-${flow.from}-${flow.to}-${i}`} center={pointAlong(a, b, 0.88, flowOffsets[i] ?? 0)} radius={5} pathOptions={{ color: '#fff', weight: 1.5, fillColor: flow.color, fillOpacity: 1 }} interactive={false} />;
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
      {tracks.map((track) => (
        <TrackedVehicle key={track.tripId} track={track} from={byId[track.startHubId]} to={byId[track.endHubId]} />
      ))}
      {hubs.map((hub) => (
        <HubMarker key={hub.id} hub={hub} selected={hub.id === selectedId} placement={placements[hub.id]} onSelect={onSelect} />
      ))}
    </>
  );
}

/**
 * Shared map for UI-11 (live) and UI-16 (simulated). `flows` are hub-to-hub lines
 * ({ from, to, kind, label? }); `movers` are vehicles in transit ({ id, from, to, progress, kind?, color? });
 * `tracks` are vehicles on a real road route from the tracking API ({ tripId, position, path, progress, ... }).
 */
export default function NetworkMap({ hubs, flows = [], movers = [], tracks = [], selectedId, onSelect, maxBounds, minZoom, children }) {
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
      <MapScene hubs={hubs} flows={flows} movers={movers} tracks={tracks} flowOffsets={flowOffsets} byId={byId} selectedId={selectedId} onSelect={onSelect} />
      {children}
    </MapContainer>
  );
}
