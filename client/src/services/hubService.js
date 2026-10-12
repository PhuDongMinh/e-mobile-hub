import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import apiClient from './apiClient.js';

// The server only exposes vehicleTypeId; these labels follow the seeded demo types.
export const VEHICLE_TYPES = {
  'type-1': { label: 'E-bike', plural: 'e-bikes' },
  'type-2': { label: 'E-scooter', plural: 'e-scooters' },
  'type-3': { label: 'Bike', plural: 'bikes' },
};

export function vehicleType(vehicle) {
  return VEHICLE_TYPES[vehicle.vehicleTypeId] ?? { label: 'Vehicle', plural: 'vehicles' };
}

const getData = async (endpoint) => (await apiClient(endpoint)).data ?? [];

export const fetchHubs = () => getData(API_V1_ROUTES.HUBS);
export const fetchVehicles = () => getData(API_V1_ROUTES.VEHICLES);
export const fetchParking = () => getData(API_V1_ROUTES.PARKING);
export const fetchCharging = () => getData(API_V1_ROUTES.CHARGING);

export async function fetchHubResources() {
  const [hubs, vehicles, parking, charging] = await Promise.all([fetchHubs(), fetchVehicles(), fetchParking(), fetchCharging()]);
  return { hubs, vehicles, parking, charging };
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
