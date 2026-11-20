import { useEffect } from 'react';
import { MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { distanceMeters } from '../../services/hubService.js';
import pinChargeSelected from '../../assets/figma/map-pin-charge-selected.svg';
import pinCharge from '../../assets/figma/map-pin-charge.svg';
import pinParkSelected from '../../assets/figma/map-pin-park-selected.svg';
import pinPark from '../../assets/figma/map-pin-park.svg';
import pinRideSelected from '../../assets/figma/map-pin-ride-selected.svg';
import pinRide from '../../assets/figma/map-pin-ride.svg';

const PINS = {
  vehicle: { default: pinRide, selected: pinRideSelected },
  ride: { default: pinRide, selected: pinRideSelected },
  park: { default: pinPark, selected: pinParkSelected },
  charge: { default: pinCharge, selected: pinChargeSelected },
};

const DEFAULT_CENTER = [10.7721, 106.6578];

// Keeps pins clear of the time/charging chip at the top, the hub list sheet at the bottom,
// and leaves room on the right for the start/destination labels drawn to the right of their point.
const FIT_PADDING = { paddingTopLeft: [32, 72], paddingBottomRight: [130, 340], maxZoom: 16 };

const NEARBY_METERS = 5000;

function pinIcon(src, selected) {
  const [w, h] = selected ? [34, 40.8] : [26, 31.2];
  return L.divIcon({
    className: '',
    html: `<img src="${src}" alt="" width="${w}" height="${h}" style="display:block" />`,
    iconSize: [w, h],
    iconAnchor: [w / 2, h],
  });
}

function originIcon(label) {
  const safe = String(label ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return L.divIcon({
    className: '',
    html: `<div class="flex w-max max-w-[150px] items-center gap-1.5 rounded-2xl border border-hub-border bg-white py-1.5 pr-3 pl-2.5 text-xs font-medium whitespace-nowrap text-hub-ink"><span class="size-2.5 shrink-0 rounded-full border-[3px] border-hub-primary-deep bg-white"></span><span class="truncate">${safe}</span></div>`,
    iconSize: null,
    iconAnchor: [12, 14],
  });
}

function destinationIcon(label) {
  const safe = String(label ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return L.divIcon({
    className: '',
    html: `<div class="flex w-max max-w-[150px] items-center gap-1.5 rounded-2xl bg-[#121212] py-1.5 pr-3 pl-2.5 text-xs font-medium whitespace-nowrap text-white"><span class="size-2.5 shrink-0 rounded-full bg-white"></span><span class="truncate">${safe}</span></div>`,
    iconSize: null,
    iconAnchor: [12, 14],
  });
}

function FitToPoints({ points }) {
  const map = useMap();
  const key = points.map((p) => `${p.lat},${p.lng}`).join('|');

  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) map.setView([points[0].lat, points[0].lng], 16);
    else map.fitBounds(points.map((p) => [p.lat, p.lng]), FIT_PADDING);
  }, [key, map]);

  return null;
}

function nearbyHubs(hubs, destination) {
  const withDistance = hubs.map((h) => ({
    hub: h,
    meters: h.distanceM ?? distanceMeters(destination, { lat: h.latitude, lng: h.longitude }),
  }));
  const near = withDistance.filter((d) => d.meters <= NEARBY_METERS);
  const chosen = near.length ? near : withDistance.sort((a, b) => a.meters - b.meters).slice(0, 1);
  return chosen.map((d) => d.hub);
}

// focus: the point the hub list is sorted around (start point on the Pickup tab, destination otherwise).
export default function HubMap({ mode, hubs, selectedHubId, onSelectHub, destination, origin, focus, children }) {
  const located = hubs.filter((h) => Number.isFinite(h.latitude) && Number.isFinite(h.longitude));
  const anchor = focus ?? destination ?? origin;
  const framed = anchor ? nearbyHubs(located, anchor) : located;
  const points = framed.map((h) => ({ lat: h.latitude, lng: h.longitude }));
  if (anchor) points.push({ lat: anchor.lat, lng: anchor.lng });

  return (
    <div className="absolute inset-0 isolate overflow-hidden bg-hub-map" aria-label="Hub map">
      <MapContainer center={DEFAULT_CENTER} zoom={15} zoomControl={false} attributionControl={false} className="size-full">
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />
        <FitToPoints points={points} />

        {located.map((hub) => {
          const selected = hub.id === selectedHubId;
          return (
            <Marker
              key={hub.id}
              position={[hub.latitude, hub.longitude]}
              icon={pinIcon(selected ? PINS[mode].selected : PINS[mode].default, selected)}
              zIndexOffset={selected ? 1000 : 0}
              title={hub.name}
              eventHandlers={{ click: () => onSelectHub?.(hub.id) }}
            />
          );
        })}

        {origin && (
          <Marker
            position={[origin.lat, origin.lng]}
            icon={originIcon(origin.shortLabel)}
            interactive={false}
            zIndexOffset={-100}
          />
        )}

        {destination && (
          <Marker
            position={[destination.lat, destination.lng]}
            icon={destinationIcon(destination.shortLabel)}
            interactive={false}
            zIndexOffset={-100}
          />
        )}
      </MapContainer>

      <div className="pointer-events-none absolute inset-0 z-[1000] *:pointer-events-auto">{children}</div>
    </div>
  );
}
