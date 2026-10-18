import { useEffect } from 'react';
import { AttributionControl, MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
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
  ride: { default: pinRide, selected: pinRideSelected },
  park: { default: pinPark, selected: pinParkSelected },
  charge: { default: pinCharge, selected: pinChargeSelected },
};

// Campus Core Hub (HCMUT) — used until the first hubs arrive.
const DEFAULT_CENTER = [10.7721, 106.6578];

// Keeps pins clear of the time/charging chip at the top and the hub list sheet at the bottom.
const FIT_PADDING = { paddingTopLeft: [32, 72], paddingBottomRight: [32, 340], maxZoom: 16 };

// With a destination, frame only hubs within this radius so one far hub
// (e.g. District 10 vs the Thu Duc campus) does not zoom the map out to the whole city.
const NEARBY_METERS = 5000;

function pinIcon(src, selected) {
  const [w, h] = selected ? [34, 40.8] : [26, 31.2];
  return L.divIcon({
    className: '',
    html: `<img src="${src}" alt="" width="${w}" height="${h}" style="display:block" />`,
    iconSize: [w, h],
    iconAnchor: [w / 2, h], // pin tip sits on the hub's coordinate
  });
}

function destinationIcon(label) {
  const safe = String(label ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return L.divIcon({
    className: '',
    html: `<div class="flex w-max items-center gap-1.5 rounded-2xl bg-[#121212] py-1.5 pr-3 pl-2.5 text-xs font-medium whitespace-nowrap text-white"><span class="size-2.5 rounded-full bg-white"></span>${safe}</div>`,
    iconSize: null,
    iconAnchor: [12, 14],
  });
}

// Refits only when the set of points changes, not when a pin is selected.
function FitToPoints({ points }) {
  const map = useMap();
  const key = points.map((p) => `${p.lat},${p.lng}`).join('|');

  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) map.setView([points[0].lat, points[0].lng], 16);
    else map.fitBounds(points.map((p) => [p.lat, p.lng]), FIT_PADDING);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);

  return null;
}

// Hubs within NEARBY_METERS of the destination, or the closest one when none are that near.
function nearbyHubs(hubs, destination) {
  const withDistance = hubs.map((h) => ({
    hub: h,
    meters: h.distanceM ?? distanceMeters(destination, { lat: h.latitude, lng: h.longitude }),
  }));
  const near = withDistance.filter((d) => d.meters <= NEARBY_METERS);
  const chosen = near.length ? near : withDistance.sort((a, b) => a.meters - b.meters).slice(0, 1);
  return chosen.map((d) => d.hub);
}

export default function HubMap({ mode, hubs, selectedHubId, onSelectHub, destination, children }) {
  const located = hubs.filter((h) => Number.isFinite(h.latitude) && Number.isFinite(h.longitude));
  const framed = destination ? nearbyHubs(located, destination) : located;
  const points = framed.map((h) => ({ lat: h.latitude, lng: h.longitude }));
  if (destination) points.push({ lat: destination.lat, lng: destination.lng });

  return (
    // isolate: keeps Leaflet's internal z-indexes (400–1000) below the hub list sheet drawn after the map.
    <div className="absolute inset-0 isolate overflow-hidden bg-hub-map" aria-label="Hub map">
      {/* OSM requires visible attribution; bottom-right would sit under the hub list sheet. */}
      <MapContainer center={DEFAULT_CENTER} zoom={15} zoomControl={false} attributionControl={false} className="size-full">
        <AttributionControl position="topright" prefix={false} />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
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

        {destination && (
          <Marker
            position={[destination.lat, destination.lng]}
            icon={destinationIcon(destination.shortLabel)}
            interactive={false}
            zIndexOffset={-100}
          />
        )}
      </MapContainer>

      {/* Overlays from the page (time window / charging chip) sit above the map panes. */}
      <div className="pointer-events-none absolute inset-0 z-[1000] *:pointer-events-auto">{children}</div>
    </div>
  );
}
