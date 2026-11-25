import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import { APP_ROUTES } from '../app/routes.js';
import apiClient from './apiClient.js';
import { AUTH_SESSION_EVENT, getSession } from './authService.js';
// ADDED: Compare hold expiry against server-synced simulation clock
import { simNowMs } from './clockService.js';
// ADDED: Push real-time student notifications on reserve / cancel / pickup
import { pushNotification } from './studentStore.js';

export const HOLD_MINUTES = 15;
export const RESERVATION_SUMMARY_EVENT = 'emh:reservation-summary';

const DESTINATION_KEY = 'emh.destination';
const START_KEY = 'emh.startPoint';
const DROPOFF_KEY = 'emh.dropoffHub';

function readStorage(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (value == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private mode); flow state falls back gracefully.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('emh:store'));
  }
}

export const getDestination = () => readStorage(DESTINATION_KEY);
export const saveDestination = (destination) => writeStorage(DESTINATION_KEY, destination);
export const getStartPoint = () => readStorage(START_KEY);
export const saveStartPoint = (start) => writeStorage(START_KEY, start);
export const getDropoffHub = () => readStorage(DROPOFF_KEY);
export const saveDropoffHub = (hub) => writeStorage(DROPOFF_KEY, hub);

export function normalizeVehicleReservation(dto) {
  if (!dto) return null;
  const reservationId = dto.reservationId ?? dto.id;
  const heldUntil = dto.heldUntil ?? dto.endTime ?? null;
  const parsedExpires = heldUntil ? Date.parse(heldUntil) : NaN;
  return {
    ...dto,
    id: reservationId,
    reservationId,
    reservation: dto,
    heldUntil,
    expiresAt: Number.isFinite(parsedExpires) ? parsedExpires : simNowMs() + HOLD_MINUTES * 60 * 1000,
  };
}

let cachedActiveHold = null;
let cacheTimestamp = 0;
let inFlightSummary = null;

function emitReservationUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(RESERVATION_SUMMARY_EVENT));
  }
}

export function clearActiveHoldCache() {
  cachedActiveHold = null;
  cacheTimestamp = 0;
  emitReservationUpdate();
}

if (typeof window !== 'undefined') {
  window.addEventListener(AUTH_SESSION_EVENT, () => {
    if (!getSession()?.token) {
      clearActiveHoldCache();
    }
  });
}

export function subscribeReservationSummary(listener) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(RESERVATION_SUMMARY_EVENT, listener);
  return () => window.removeEventListener(RESERVATION_SUMMARY_EVENT, listener);
}

export function getActiveHold() {
  if (!cachedActiveHold) return null;
  if (cachedActiveHold.status !== 'CONFIRMED') return null;
  if (cachedActiveHold.expiresAt && cachedActiveHold.expiresAt <= simNowMs()) return null;
  return cachedActiveHold;
}

export async function refreshActiveHoldSummary({ force = false } = {}) {
  if (!getSession()?.token) {
    clearActiveHoldCache();
    return null;
  }
  if (!force && cacheTimestamp > 0 && Date.now() - cacheTimestamp < 15_000) {
    return getActiveHold();
  }
  if (inFlightSummary) return inFlightSummary;

  inFlightSummary = (async () => {
    try {
      const { items } = await listVehicleReservationsPaginated({ status: 'active', page: 1, limit: 5 });
      const active = items.find((item) => item.status === 'CONFIRMED' && item.expiresAt > Date.now()) ?? null;
      cachedActiveHold = active;
      cacheTimestamp = Date.now();
      emitReservationUpdate();
      return active;
    } catch {
      return getActiveHold();
    } finally {
      inFlightSummary = null;
    }
  })();

  return inFlightSummary;
}

export async function fetchActiveHold() {
  return refreshActiveHoldSummary({ force: true });
}

export async function listVehicleReservationsPaginated({ page = 1, limit = 20, status = 'all' } = {}) {
  const params = new URLSearchParams({
    status,
    page: String(page),
    limit: String(limit),
  });
  const res = await apiClient(`${API_V1_ROUTES.VEHICLES_API.RESERVATIONS}?${params}`);
  const payload = res.data;
  const rawItems = Array.isArray(payload) ? payload : payload?.items ?? [];
  const items = rawItems.map(normalizeVehicleReservation);
  const pagination = Array.isArray(payload)
    ? {
        page,
        limit,
        totalItems: items.length,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: page > 1,
      }
    : payload?.pagination;

  return { items, pagination };
}

export async function fetchReservationDetail(reservationId) {
  const res = await apiClient(API_V1_ROUTES.VEHICLES_API.RESERVATION_DETAIL(reservationId));
  return normalizeVehicleReservation(res.data);
}

export async function reserveVehicle({ vehicleId, pickupHubId, destinationHubId, vehicle, pickupHub, destinationHub }) {
  const res = await apiClient(API_V1_ROUTES.VEHICLES_API.RESERVATIONS, {
    method: 'POST',
    body: JSON.stringify({
      vehicleId: vehicleId ?? vehicle?.id,
      pickupHubId: pickupHubId ?? pickupHub?.id,
      destinationHubId: destinationHubId ?? destinationHub?.id,
    }),
  });

  const hold = normalizeVehicleReservation(res.data);
  cachedActiveHold = hold;
  cacheTimestamp = Date.now();
  emitReservationUpdate();
  // ADDED: Notify student when vehicle reservation hold is created
  pushNotification({
    title: `Vehicle ${hold.vehicle?.code ?? vehicle?.code ?? ''} reserved`.trim(),
    body: `Held for ${HOLD_MINUTES} min at ${pickupHub?.name ?? hold.pickupHub?.name ?? 'Hub'}.`,
    to: APP_ROUTES.RESERVATION_ACTIVE,
    dedupeKey: `hold:${hold.id}:CONFIRMED`,
  });
  return hold;
}

export async function cancelReservation(reservationId) {
  const id = reservationId ?? getActiveHold()?.id;
  if (!id) return null;
  const res = await apiClient(API_V1_ROUTES.VEHICLES_API.CANCEL_RESERVATION(id), {
    method: 'PATCH',
  });
  clearActiveHoldCache();
  // ADDED: Notify student when reservation is cancelled
  pushNotification({
    title: 'Vehicle reservation cancelled',
    body: 'Your hold has been released.',
    to: APP_ROUTES.MY_RESERVATIONS,
    dedupeKey: `hold:${id}:CANCELLED`,
  });
  return res.data;
}

export async function pickupVehicle({ vehicleCode, reservationId = null, destinationHubId = null }) {
  const body = { vehicleCode };
  if (reservationId) body.reservationId = reservationId;
  if (destinationHubId) body.destinationHubId = destinationHubId;

  const res = await apiClient(API_V1_ROUTES.VEHICLES_API.PICKUP, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  clearActiveHoldCache();
  // ADDED: Notify student when trip starts
  pushNotification({
    title: `Trip started · ${vehicleCode}`,
    body: 'Ride safely and return the vehicle to any active hub.',
    to: APP_ROUTES.ACTIVE_TRIP,
    dedupeKey: `trip:${res.data?.tripId ?? res.data?.id ?? vehicleCode}:IN_PROGRESS`,
  });
  return res.data;
}

export function clearFlowState() {
  [DESTINATION_KEY, START_KEY, DROPOFF_KEY].forEach((key) => writeStorage(key, null));
  clearActiveHoldCache();
}
