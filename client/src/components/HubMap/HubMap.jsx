import React, { useEffect } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import "./HubMap.css";

function AutoFitBounds({ hubs }) {
  const map = useMap();
  useEffect(() => {
    if (hubs && hubs.length > 0) {
      const bounds = hubs.map((h) => [h.location.lat, h.location.lng]);
      map.fitBounds(bounds, { padding: [40, 40] });
    }
  }, [hubs, map]);
  return null;
}

const createHubIcon = (hub) => {
  const lowStock = hub.availableVehicles / hub.totalSlots < 0.2;
  const statusClass = !hub.isOpen ? "status-closed" : lowStock ? "status-low" : "status-ok";
  const emoji = !hub.isOpen ? "🚫" : "🚲";
  return L.divIcon({
    className: "",
    html: `<div class="hub-pin ${statusClass}"><span>${emoji}</span></div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 34],
    popupAnchor: [0, -34],
  });
};

export default function HubMap({ hubs = [], onSelectHub, center = [10.875, 106.800], zoom = 15 }) {
  return (
    <MapContainer center={center} zoom={zoom} className="hub-map-container">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <AutoFitBounds hubs={hubs} />
      {hubs.map((hub) => (
        <Marker
          key={hub.id}
          position={[hub.location.lat, hub.location.lng]}
          icon={createHubIcon(hub)}
          eventHandlers={{ click: () => onSelectHub && onSelectHub(hub) }}
        >
          <Popup>
            <div className="hub-popup">
              <b>{hub.name} ({hub.id})</b>
              <div className="addr">{hub.address}</div>
              {!hub.isOpen && <div className="closed">⚠ Hub đang offline</div>}
              <div className="stat">🚲 Xe còn trống: {hub.availableVehicles} / {hub.totalSlots}</div>
              <div className="stat">🅿️ Bãi đỗ: {hub.parking.used} / {hub.parking.total}</div>
              <div className="stat">🔌 Trụ sạc online: {hub.chargingPoints.online} / {hub.chargingPoints.total}</div>
            </div>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
