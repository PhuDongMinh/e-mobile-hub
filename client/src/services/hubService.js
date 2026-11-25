import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import { toIsoOffsetVn } from '../utils/time.js';
import apiClient from './apiClient.js';

export const VEHICLE_TYPES = {
  'type-1': { label: 'E-bike', plural: 'e-bikes' },
  'type-2': { label: 'E-motorcycle', plural: 'e-motorcycles' },
  'type-3': { label: 'E-moped', plural: 'e-mopeds' },
};

const CATEGORY_TYPES = {
  'E-BIKE': VEHICLE_TYPES['type-1'],
  'E-MOTORCYCLE': VEHICLE_TYPES['type-2'],
  'E-MOPED': VEHICLE_TYPES['type-3'],
};

export function vehicleType(vehicle) {
  const category = vehicle.type?.toUpperCase().replace(/_/g, '-');
  return CATEGORY_TYPES[category] ?? VEHICLE_TYPES[vehicle.vehicleTypeId] ?? { label: 'Vehicle', plural: 'vehicles' };
}

export function isHubOpen(hub) {
  return ['ACTIVE', 'OPEN'].includes(String(hub?.status ?? '').toUpperCase());
}

// CHANGED: Forward optional fetch options (e.g. AbortController signal) to apiClient
const getData = async (endpoint, options) => (await apiClient(endpoint, options)).data ?? [];

export const fetchHubs = async (options) => {
  const data = await getData(API_V1_ROUTES.HUBS, options);
  return Array.isArray(data) ? data : data.hubs ?? [];
};
export const fetchVehicles = (options) => getData(API_V1_ROUTES.VEHICLES, options);
export const fetchParking = (options) => getData(API_V1_ROUTES.PARKING, options);
export const fetchCharging = (options) => getData(API_V1_ROUTES.CHARGING, options);

export async function fetchHubResources(options) {
  const [hubs, vehicles, parking, charging] = await Promise.all([
    fetchHubs(options),
    fetchVehicles(options),
    fetchParking(options),
    fetchCharging(options),
  ]);
  return { hubs, vehicles, parking, charging };
}

const upper = (s) => String(s ?? '').toUpperCase();

export const UNIVERSITY_VILLAGE_BOUNDS = { minLat: 10.84, maxLat: 10.915, minLng: 106.75, maxLng: 106.84 };

export const isInUniversityVillage = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= UNIVERSITY_VILLAGE_BOUNDS.minLat &&
  lat <= UNIVERSITY_VILLAGE_BOUNDS.maxLat &&
  lng >= UNIVERSITY_VILLAGE_BOUNDS.minLng &&
  lng <= UNIVERSITY_VILLAGE_BOUNDS.maxLng;

export async function searchVehicleHubs() {
  const res = await apiClient(API_V1_ROUTES.HUBS_API.SEARCH_VEHICLE);
  return { hubs: res.data?.hubs ?? [] };
}

export async function searchParkingChargingHubs({ mode = 'park', window = null } = {}) {
  const params = new URLSearchParams({ service: mode === 'charge' ? 'charge' : 'park' });
  if (window?.start && window?.end) {
    params.set('startTime', toIsoOffsetVn(window.start));
    params.set('endTime', toIsoOffsetVn(window.end));
  }
  const res = await apiClient(`${API_V1_ROUTES.HUBS_API.SEARCH_PARKING_CHARGING}?${params}`);
  return {
    hubs: res.data?.hubs ?? [],
    timeWindow: res.data?.timeWindow ?? null,
  };
}

export async function fetchHubVehiclesDetail(hubId) {
  const res = await apiClient(API_V1_ROUTES.HUBS_API.VEHICLES(hubId));
  return {
    hub: res.data?.hub ?? null,
    vehicles: (res.data?.vehicles ?? []).map((v) => ({
      ...v,
      status: upper(v.status),
      type: v.type ?? v.category ?? v.vehicleTypeName,
    })),
  };
}

export async function fetchHubParkingChargingDetail(hubId, window = null) {
  const params = new URLSearchParams();
  if (window?.start && window?.end) {
    params.set('startTime', toIsoOffsetVn(window.start));
    params.set('endTime', toIsoOffsetVn(window.end));
  }
  const qs = params.toString();
  const url = `${API_V1_ROUTES.HUBS_API.PARKING_CHARGING(hubId)}${qs ? `?${qs}` : ''}`;
  const res = await apiClient(url);
  const data = res.data ?? {};
  return {
    hub: data.hub ?? null,
    timeWindow: data.timeWindow ?? null,
    parkingSummary: data.parkingSummary ?? null,
    parkingSpaces: (data.parkingSpaces ?? []).map((p) => ({ ...p, status: upper(p.status) })),
    chargingSummary: data.chargingSummary ?? null,
    chargers: (data.chargers ?? []).map((c) => ({ ...c, status: upper(c.status) })),
  };
}

export async function fetchVehicleDetail(vehicleId, destinationHubId = null) {
  const params = new URLSearchParams();
  if (destinationHubId) params.set('destinationHubId', destinationHubId);
  const qs = params.toString();
  const res = await apiClient(`${API_V1_ROUTES.VEHICLES_API.DETAIL(vehicleId)}${qs ? `?${qs}` : ''}`);
  const vehicle = res.data ?? null;
  if (!vehicle) return null;
  return {
    ...vehicle,
    status: upper(vehicle.status),
    type: vehicle.type ?? vehicle.category ?? vehicle.vehicleTypeName,
  };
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

export function countLabel(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}
