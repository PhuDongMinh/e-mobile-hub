import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import { APP_ROUTES } from '../app/routes.js';
import apiClient from './apiClient.js';
import { AUTH_SESSION_EVENT, getSession } from './authService.js';
import { vehicleType } from './hubService.js';
import { clearActiveHoldCache } from './reservationService.js';
// ADDED: Push notification when student completes a trip
import { pushNotification } from './studentStore.js';
import { MINUTE } from '../utils/time.js';

export const TRIP_SUMMARY_EVENT = 'emh:trip-summary';

function parseMs(value) {
  if (!value) return null;
  const ts = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ts) ? ts : null;
}

export function normalizeActiveTrip(dto) {
  if (!dto) return null;
  const startedAtMs = parseMs(dto.startedAt ?? dto.startTime) ?? Date.now();
  const startBattery = dto.currentBattery ?? dto.vehicle?.currentBatteryPct ?? dto.vehicle?.currentBatterySoc ?? 100;
  return {
    ...dto,
    id: dto.tripId ?? dto.id,
    tripId: dto.tripId ?? dto.id,
    startedAtMs,
    startedAt: startedAtMs,
    startBattery,
  };
}

let cachedActiveTrip = null;
let cacheTimestamp = 0;
let inFlightSummary = null;

function emitTripUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TRIP_SUMMARY_EVENT));
  }
}

export function clearActiveTripCache() {
  cachedActiveTrip = null;
  cacheTimestamp = 0;
  emitTripUpdate();
}

if (typeof window !== 'undefined') {
  window.addEventListener(AUTH_SESSION_EVENT, () => {
    if (!getSession()?.token) {
      clearActiveTripCache();
    }
  });
}

export function subscribeTripSummary(listener) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(TRIP_SUMMARY_EVENT, listener);
  return () => window.removeEventListener(TRIP_SUMMARY_EVENT, listener);
}

export const getActiveTrip = () => cachedActiveTrip;

export function setActiveTripCache(tripDto) {
  cachedActiveTrip = normalizeActiveTrip(tripDto);
  cacheTimestamp = Date.now();
  emitTripUpdate();
  return cachedActiveTrip;
}

export async function refreshActiveTripSummary({ force = false } = {}) {
  if (!getSession()?.token) {
    clearActiveTripCache();
    return null;
  }
  if (!force && cacheTimestamp > 0 && Date.now() - cacheTimestamp < 15_000) {
    return cachedActiveTrip;
  }
  if (inFlightSummary) return inFlightSummary;

  inFlightSummary = (async () => {
    try {
      const res = await apiClient(API_V1_ROUTES.TRIPS.ACTIVE);
      cachedActiveTrip = normalizeActiveTrip(res.data);
      cacheTimestamp = Date.now();
      emitTripUpdate();
      return cachedActiveTrip;
    } catch {
      return cachedActiveTrip;
    } finally {
      inFlightSummary = null;
    }
  })();

  return inFlightSummary;
}

export async function fetchActiveTrip() {
  return refreshActiveTripSummary({ force: true });
}

export async function listTrips() {
  const res = await apiClient(API_V1_ROUTES.TRIPS.BASE);
  return res.data ?? [];
}

export async function fetchTripDetail(tripId) {
  const res = await apiClient(API_V1_ROUTES.TRIPS.DETAIL(tripId));
  return res.data ?? null;
}

export const elapsedMinutes = (trip, now = Date.now()) => {
  const start = parseMs(trip?.startedAtMs ?? trip?.startedAt ?? trip?.startTime) ?? now;
  return Math.max(0, Math.floor((now - start) / MINUTE));
};

export function tripBattery(trip, now = Date.now()) {
  if (Number.isFinite(trip?.currentBattery)) return trip.currentBattery;
  const start = parseMs(trip?.startedAtMs ?? trip?.startedAt ?? trip?.startTime) ?? now;
  return Math.max(5, Math.round((trip?.startBattery ?? 100) - (now - start) / (2 * MINUTE)));
}

export const vehicleLabel = (vehicle) => {
  if (!vehicle) return 'Vehicle';
  if (vehicle.label) return vehicle.label;
  return `${vehicleType(vehicle).label} ${vehicle.code ?? ''}`.trim();
};

export async function checkReturn(tripId, hubId) {
  const params = new URLSearchParams();
  if (hubId) params.set('hubId', hubId);
  const qs = params.toString();
  const res = await apiClient(`${API_V1_ROUTES.TRIPS.RETURN_CHECKS(tripId)}${qs ? `?${qs}` : ''}`);
  const d = res.data ?? {};
  const hubs = d.hubs ?? [];
  const hub = hubs.find((h) => h.id === d.returnHubId) ?? { id: d.returnHubId, name: d.returnHubName };
  return {
    hub,
    hubs,
    withinZone: Boolean(d.isWithinReturnZone),
    // false khi backend chưa nhận được vị trí nào của chuyến (IoT không gửi dữ liệu)
    positionAvailable: Boolean(d.isPositionAvailable),
    distanceToHubM: Number.isFinite(d.distanceToHubM) ? d.distanceToHubM : null,
    zoneRadiusM: Number.isFinite(d.returnZoneRadiusM) ? d.returnZoneRadiusM : null,
    locked: Boolean(d.isVehicleLocked),
    parkingAvailable: Boolean(d.isParkingSpaceAvailable),
    slot: d.assignedParkingSlot ?? null,
    parkingSpaceId: d.assignedParkingSpaceId ?? null,
    ready: Boolean(d.isReadyToReturn),
  };
}

export async function confirmReturn(tripId, { returnHubId, parkingSlot, parkingSpaceId, endBatterySoc }) {
  const res = await apiClient(API_V1_ROUTES.TRIPS.RETURN(tripId), {
    method: 'POST',
    body: JSON.stringify({
      returnHubId,
      ...(parkingSlot ? { parkingSlot } : {}),
      ...(parkingSpaceId ? { parkingSpaceId } : {}),
      ...(endBatterySoc !== undefined && endBatterySoc !== '' && Number.isFinite(Number(endBatterySoc))
        ? { endBatterySoc: Number(endBatterySoc) }
        : {}),
    }),
  });
  clearActiveTripCache();
  clearActiveHoldCache();
  // ADDED: Notify student when trip return is confirmed
  pushNotification({
    title: 'Trip completed',
    body: `Vehicle returned${parkingSlot ? ` at bay ${parkingSlot}` : ''}. Tap to view summary.`,
    to: `${APP_ROUTES.ACTIVE_TRIP}/${tripId}/summary`,
    dedupeKey: `trip:${tripId}:COMPLETED`,
  });
  return res.data;
}

export async function informHubOperator(tripId, hubId) {
  return apiClient(API_V1_ROUTES.TRIPS.NOTIFY_HUB_FULL(tripId), {
    method: 'POST',
    body: JSON.stringify({ hubId }),
  });
}
