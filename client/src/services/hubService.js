import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import apiClient from './apiClient.js';

// Labels follow the seeded demo types in server/src/seed/demoData.ts:
// type-1 Trekk E-Bike, type-2 Dat Bike Weaver (e-motorcycle), type-3 VinFast Evo (e-moped).
export const VEHICLE_TYPES = {
  'type-1': { label: 'E-bike', plural: 'e-bikes' },
  'type-2': { label: 'E-motorcycle', plural: 'e-motorcycles' },
  'type-3': { label: 'E-moped', plural: 'e-mopeds' },
};

// Hub endpoints return a category string ("E-BIKE", "E-MOTORCYCLE", "E_MOPED");
// the raw /vehicles list only has vehicleTypeId.
const CATEGORY_TYPES = {
  'E-BIKE': VEHICLE_TYPES['type-1'],
  'E-MOTORCYCLE': VEHICLE_TYPES['type-2'],
  'E-MOPED': VEHICLE_TYPES['type-3'],
};

export function vehicleType(vehicle) {
  const category = vehicle.type?.toUpperCase().replace(/_/g, '-');
  return CATEGORY_TYPES[category] ?? VEHICLE_TYPES[vehicle.vehicleTypeId] ?? { label: 'Vehicle', plural: 'vehicles' };
}

// Hub status is "ACTIVE" in the raw state and "OPEN"/"open" on the UI-03 search endpoints.
export function isHubOpen(hub) {
  return ['ACTIVE', 'OPEN'].includes(String(hub?.status ?? '').toUpperCase());
}

const getData = async (endpoint) => (await apiClient(endpoint)).data ?? [];

// GET /hubs now answers in the docs/ui03-05.md shape { data: { hubs } } instead of a bare array.
export const fetchHubs = async () => {
  const data = await getData(API_V1_ROUTES.HUBS);
  return Array.isArray(data) ? data : data.hubs ?? [];
};
export const fetchVehicles = () => getData(API_V1_ROUTES.VEHICLES);
export const fetchParking = () => getData(API_V1_ROUTES.PARKING);
export const fetchCharging = () => getData(API_V1_ROUTES.CHARGING);

export async function fetchHubResources() {
  const [hubs, vehicles, parking, charging] = await Promise.all([fetchHubs(), fetchVehicles(), fetchParking(), fetchCharging()]);
  return { hubs, vehicles, parking, charging };
}

// ---------------------------------------------------------------------------
// UI-03 search and hub detail (docs/ui03-05.md, served by the hubs module)
// ---------------------------------------------------------------------------

const SERVICE_BY_MODE = { ride: 'ride', park: 'parking', charge: 'charging' };

const toLocalIso = (date) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
};

// Service area: the VNU-HCM University Village (Thu Duc - Di An). Keep in sync with
// UNIVERSITY_VILLAGE_BOUNDS in server/src/modules/hubs/hubs.service.ts, which drops hubs outside it.
export const UNIVERSITY_VILLAGE_BOUNDS = { minLat: 10.84, maxLat: 10.915, minLng: 106.75, maxLng: 106.84 };

export const isInUniversityVillage = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= UNIVERSITY_VILLAGE_BOUNDS.minLat &&
  lat <= UNIVERSITY_VILLAGE_BOUNDS.maxLat &&
  lng >= UNIVERSITY_VILLAGE_BOUNDS.minLng &&
  lng <= UNIVERSITY_VILLAGE_BOUNDS.maxLng;

/**
 * Hubs for one of the three search chips, in a single request.
 * Ride: lat/lng is the start point (-> `hubs`, the pickup list) and destLat/destLng the destination
 * (-> `dropoffHubs`, nearest to the destination). Park / Charge only have a destination (lat/lng).
 * The server sorts by distance and returns every resource block (vehicles, parking, charging)
 * on each hub regardless of the service asked for.
 */
export async function searchHubs({ mode, origin, destination, window }) {
  const params = new URLSearchParams({ service: SERVICE_BY_MODE[mode] });
  const near = mode === 'ride' ? origin : destination;
  if (near) {
    params.set('lat', near.lat);
    params.set('lng', near.lng);
  }
  if (mode === 'ride' && destination) {
    params.set('destLat', destination.lat);
    params.set('destLng', destination.lng);
  }
  if (mode === 'park' && window) {
    params.set('startTime', toLocalIso(window.start));
    params.set('endTime', toLocalIso(window.end));
  }
  const res = await apiClient(`${API_V1_ROUTES.HUBS}?${params}`);
  return { hubs: res.data?.hubs ?? [], dropoffHubs: res.data?.dropoffHubs ?? [] };
}

const upper = (s) => String(s ?? '').toUpperCase();

export async function fetchHubDetail(hubId) {
  const base = `${API_V1_ROUTES.HUBS}/${encodeURIComponent(hubId)}`;
  const [hub, vehicles, parking, charging] = await Promise.all([
    apiClient(base),
    apiClient(`${base}/vehicles`),
    apiClient(`${base}/parking`),
    apiClient(`${base}/charging`),
  ]);
  return {
    hub: hub.data,
    // Resource endpoints use lowercase statuses ("available"); the UI tone maps use uppercase.
    vehicles: (vehicles.data?.vehicles ?? []).map((v) => ({ ...v, status: upper(v.status) })),
    parking: (parking.data?.slots ?? []).map((p) => ({ ...p, status: upper(p.status) })),
    charging: (charging.data?.slots ?? []).map((c) => ({ ...c, status: upper(c.status) })),
  };
}

// Bookable state of one hub's bays (only free bays are listed by the server), statuses uppercased.
export async function fetchHubParking(hubId) {
  const res = await apiClient(API_V1_ROUTES.HUB_RESOURCES.PARKING(hubId));
  return (res.data?.slots ?? []).map((p) => ({ ...p, hubId, status: upper(p.status) }));
}

export function distanceMeters(from, to) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistance(meters) {
  return meters < 1000 ? `${Math.round(meters / 10) * 10}m` : `${(meters / 1000).toFixed(1)}km`;
}

export function formatUpdated(date) {
  const minutes = Math.floor((Date.now() - new Date(date).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes < 1) return 'Updated just now';
  if (minutes < 60) return `Updated ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `Updated ${hours}h ago` : `Updated ${Math.floor(hours / 24)}d ago`;
}

export function countLabel(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}
