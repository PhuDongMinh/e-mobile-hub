// UI-08 Private Parking service wired to PostgreSQL endpoints (/api/v1/parking/* + Use Case B handoff).
import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import { APP_ROUTES } from '../app/routes.js';
import apiClient, { ApiError } from './apiClient.js';
import { AUTH_SESSION_EVENT, getSession } from './authService.js';
// ADDED: Push live student notifications on parking booking / cancel / checkout
import { pushNotification } from './studentStore.js';
import { HOUR, MINUTE, dayOffset, toIsoOffsetVn } from '../utils/time.js';

export const ARRIVE_GRACE = 15 * MINUTE; // held 15 min after start
export const END_GRACE = 15 * MINUTE; // leave within 15 min after end
export const EARLY_CHECK_IN = 15 * MINUTE; // check-in allowed up to 15 min before start
export const FREE_CANCEL_BEFORE = HOUR;
export const MIN_WINDOW = 30 * MINUTE;
export const MAX_WINDOW = 4 * HOUR;
export const MAX_EXTENSION = 2 * HOUR;
export const NO_SHOW_LIMIT = 3;

export const PARKING_SUMMARY_EVENT = 'emh:parking-summary';

const ALLOCATION = { PRIVATE_ONLY: 'Standard', FLEXIBLE: 'Flexible' };

export class SlotTakenError extends Error {
  constructor(message = 'Space just taken') {
    super(message);
    this.name = 'SlotTakenError';
  }
}

export function gateOf(slot) {
  const match = /gate\s+([a-z0-9]+)/i.exec(slot?.description ?? '');
  return match ? `Gate ${match[1].toUpperCase()}` : null;
}

export function slotTitle(slot, { recommended = false } = {}) {
  const gate = gateOf(slot);
  const label = `${slot.slotNumber} · ${ALLOCATION[slot.allocationType] ?? 'Standard'}${gate ? ` · Near ${gate}` : ''}`;
  return recommended ? `${label} (Recommended)` : label;
}

export const slotKind = (slot) => ALLOCATION[slot?.allocationType] ?? slot?.slotKind ?? 'Standard';

export const eligibleSlots = (slots) =>
  (slots ?? []).filter((s) => s.allocationType !== 'SHARED_ONLY' && s.status !== 'MAINTENANCE');

function parseMs(value) {
  if (!value) return null;
  const ts = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ts) ? ts : null;
}

export function normalizeParkingBooking(dto) {
  if (!dto) return null;
  const start = parseMs(dto.startTime);
  const end = parseMs(dto.endTime);
  const arriveBy = parseMs(dto.arriveBy) ?? (start != null ? start + ARRIVE_GRACE : null);
  const freeCancellationUntil =
    parseMs(dto.freeCancellationUntil) ?? (start != null ? start - FREE_CANCEL_BEFORE : null);

  return {
    ...dto,
    code: dto.bookingCode ?? dto.code ?? dto.id,
    // CHANGED: map raw allocationType (PRIVATE_ONLY / FLEXIBLE) to human-readable label
    slotKind: ALLOCATION[dto.slotKind] ?? dto.slotKind ?? 'Standard',
    gate: null,
    start,
    end,
    arriveBy,
    freeCancellationUntil,
    checkedInAt: parseMs(dto.checkInAt),
    endedAt: parseMs(dto.checkOutAt),
    cancelledAt:
      dto.status === 'CANCELLED' || dto.displayStatus === 'CANCELLED'
        ? parseMs(dto.cancelledAt ?? dto.updatedAt) ?? Date.now()
        : null,
    createdAt: parseMs(dto.createdAt) ?? Date.now(),
  };
}

export function bookingStatus(b, now = Date.now()) {
  if (!b) return 'EXPIRED';
  // CHANGED: respect backend displayStatus alongside status so cancelled/completed states never appear stale as HELD
  if (b.status === 'CANCELLED' || b.displayStatus === 'CANCELLED' || b.cancelledAt) return 'CANCELLED';
  if (b.status === 'COMPLETED' || b.displayStatus === 'COMPLETED' || b.endedAt) return 'COMPLETED';
  if (b.status === 'EXPIRED' || b.displayStatus === 'EXPIRED') return 'EXPIRED';
  if (b.status === 'CHECKED_IN' || b.displayStatus === 'PARKED' || b.checkedInAt) return 'PARKED';
  if (now < b.start) return 'BOOKED';
  if (now < (b.arriveBy ?? b.start + ARRIVE_GRACE)) return 'HELD';
  return 'EXPIRED';
}

export const isActiveBooking = (b, now = Date.now()) => ['BOOKED', 'HELD', 'PARKED'].includes(bookingStatus(b, now));
export const canCheckIn = (b, now = Date.now()) => bookingStatus(b, now) === 'HELD' && now >= b.start;
export const freeCancellation = (b, now = Date.now()) => {
  if (typeof b?.isFreeCancellation === 'boolean') return b.isFreeCancellation;
  return now < (b?.freeCancellationUntil ?? b.start - FREE_CANCEL_BEFORE);
};

// Immediate client-side bounds check (30m min, maxWindow cap, today/tomorrow, not in the past).
export function validateParkingWindowClient(start, end, { maxWindow = MAX_WINDOW, now = Date.now() } = {}) {
  if (!start || !end) return { ok: false, kind: 'noWindow', message: 'Select a start and an end time.' };
  if (end <= start) return { ok: false, kind: 'invalid', message: 'The end must be after the start.' };
  if (end - start < MIN_WINDOW) return { ok: false, kind: 'invalid', message: 'Book at least 30 minutes.' };
  if (end - start > maxWindow) {
    const maxHours = Math.round((maxWindow / HOUR) * 10) / 10;
    return { ok: false, kind: 'invalid', message: `Book at most ${maxHours} hours.` };
  }
  const offset = dayOffset(start, now);
  if (offset < 0 || offset > 1) return { ok: false, kind: 'invalid', message: 'You can book up to 1 day ahead.' };
  if (start < now - MINUTE) return { ok: false, kind: 'invalid', message: 'This start time has already passed.' };
  return { ok: true, kind: 'valid', message: '' };
}

// ---------------------------------------------------------------------------
// Lightweight reactive summary cache (replaces 1s localStorage polling)
// ---------------------------------------------------------------------------
let cachedBookings = [];
let cacheTimestamp = 0;
let inFlightSummary = null;

function emitSummaryUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PARKING_SUMMARY_EVENT));
  }
}

function upsertCachedBooking(normalized) {
  if (!normalized?.code) return;
  const exists = cachedBookings.some((item) => item.code === normalized.code);
  cachedBookings = exists
    ? cachedBookings.map((item) => (item.code === normalized.code ? { ...item, ...normalized } : item))
    : [normalized, ...cachedBookings];
  emitSummaryUpdate();
}

export function clearParkingSummaryCache() {
  cachedBookings = [];
  cacheTimestamp = 0;
  inFlightSummary = null;
  emitSummaryUpdate();
}

if (typeof window !== 'undefined') {
  window.addEventListener(AUTH_SESSION_EVENT, (event) => {
    if (!event?.detail?.session?.token) {
      clearParkingSummaryCache();
    } else {
      cacheTimestamp = 0;
    }
  });
}

export function subscribeParkingSummary(listener) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(PARKING_SUMMARY_EVENT, listener);
  return () => window.removeEventListener(PARKING_SUMMARY_EVENT, listener);
}

export const listBookings = () => cachedBookings;

export function currentBooking(now = Date.now()) {
  const order = { PARKED: 0, HELD: 1, BOOKED: 2 };
  return (
    cachedBookings
      .filter((b) => isActiveBooking(b, now))
      .sort((a, b) => order[bookingStatus(a, now)] - order[bookingStatus(b, now)] || a.start - b.start)[0] ?? null
  );
}

export async function refreshActiveParkingSummary({ force = false } = {}) {
  if (!getSession()?.token) {
    clearParkingSummaryCache();
    return [];
  }
  if (!force && cacheTimestamp > 0 && Date.now() - cacheTimestamp < 15_000) {
    return cachedBookings;
  }
  if (inFlightSummary) return inFlightSummary;

  inFlightSummary = (async () => {
    try {
      const { items } = await listBookingsPaginated({ page: 1, limit: 20 });
      cachedBookings = items;
      cacheTimestamp = Date.now();
      emitSummaryUpdate();
      return items;
    } catch {
      return cachedBookings;
    } finally {
      inFlightSummary = null;
    }
  })();

  return inFlightSummary;
}

// ---------------------------------------------------------------------------
// Live PostgreSQL API wrappers (/api/v1/parking/* + Use Case B)
// ---------------------------------------------------------------------------
export async function fetchParkingSlots(hubId, { includeCharging = false, signal } = {}) {
  const params = new URLSearchParams({
    hubId,
    includeCharging: String(Boolean(includeCharging)),
  });
  const res = await apiClient(`${API_V1_ROUTES.PARKING_API.SLOTS}?${params}`, { signal });
  return res.data ?? [];
}

export async function checkParkingAvailability(
  { hubId, slotId, start, end, excludeBookingCode },
  { signal } = {}
) {
  const params = new URLSearchParams({
    hubId,
    startTime: toIsoOffsetVn(start),
    endTime: toIsoOffsetVn(end),
  });
  if (slotId) params.set('slotId', slotId);
  if (excludeBookingCode) params.set('excludeBookingCode', excludeBookingCode);
  const res = await apiClient(`${API_V1_ROUTES.PARKING_API.AVAILABILITY}?${params}`, { signal });
  return res.data;
}

export async function prepareChargingBooking({ hubId, slotId, start, end }, { signal } = {}) {
  const params = new URLSearchParams({
    hubId,
    startTime: toIsoOffsetVn(start),
    endTime: toIsoOffsetVn(end),
  });
  if (slotId) params.set('slotId', slotId);
  const res = await apiClient(`${API_V1_ROUTES.PARKING_API.PREPARE_CHARGING}?${params}`, { signal });
  return res.data;
}

export async function listBookingsPaginated({ page = 1, limit = 20, status, hubId } = {}) {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (status) params.set('status', status);
  if (hubId) params.set('hubId', hubId);

  const res = await apiClient(`${API_V1_ROUTES.PARKING_API.RESERVATIONS}?${params}`);
  const payload = res.data;
  const rawItems = Array.isArray(payload) ? payload : payload?.items ?? [];
  const items = rawItems.map(normalizeParkingBooking);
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

export async function fetchBookingDetail(code) {
  const res = await apiClient(API_V1_ROUTES.PARKING_API.RESERVATION_DETAIL(code));
  const detail = normalizeParkingBooking(res.data);
  upsertCachedBooking(detail);
  return detail;
}

export async function fetchExtendOptions(code) {
  const res = await apiClient(API_V1_ROUTES.PARKING_API.EXTEND_OPTIONS(code));
  const options = (res.data?.options ?? []).map((opt) => ({
    ...opt,
    newEnd: parseMs(opt.newEndTime),
  }));
  const allowed = options.filter((opt) => opt.ok);
  return {
    bookingCode: res.data?.bookingCode ?? code,
    options,
    possibleUntil: allowed.length ? allowed[allowed.length - 1].newEnd : null,
  };
}

export async function createBooking({ hubId, slotId, start, end, vehicleCategory = 'E_MOTORCYCLE' }) {
  try {
    const res = await apiClient(API_V1_ROUTES.PARKING_API.RESERVATIONS, {
      method: 'POST',
      body: JSON.stringify({
        hubId,
        ...(slotId ? { slotId } : {}),
        startTime: toIsoOffsetVn(start),
        endTime: toIsoOffsetVn(end),
        vehicleCategory,
      }),
    });
    const booking = normalizeParkingBooking(res.data);
    upsertCachedBooking(booking);
    refreshActiveParkingSummary({ force: true }).catch(() => {});
    // ADDED: Notify student when parking booking is confirmed
    pushNotification({
      title: `Parking booked · ${booking.slotNumber ?? booking.code}`,
      body: `${booking.hubName ?? 'Hub'} · Booking ${booking.code}`,
      to: `${APP_ROUTES.PARKING}/${encodeURIComponent(booking.code)}`,
      dedupeKey: `park:${booking.code}:BOOKED`,
    });
    return booking;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409 && error.code !== 'PARKING_ADVANCE_QUOTA_EXCEEDED') {
      throw new SlotTakenError(error.message);
    }
    throw error;
  }
}

export async function createBundledParkingCharging({
  hubId,
  slotId,
  chargerId,
  parkingStart,
  parkingEnd,
  chargingStart,
  chargingEnd,
  vehicleCategory = 'E_MOTORCYCLE',
  vehicleLabel,
}) {
  try {
    const res = await apiClient(API_V1_ROUTES.CHARGING_API.RESERVATIONS, {
      method: 'POST',
      body: JSON.stringify({
        hubId,
        startTime: toIsoOffsetVn(chargingStart),
        endTime: toIsoOffsetVn(chargingEnd),
        parkingStartTime: toIsoOffsetVn(parkingStart),
        parkingEndTime: toIsoOffsetVn(parkingEnd),
        fromParkingFlow: true,
        ...(slotId ? { slotId } : {}),
        ...(chargerId ? { chargerId } : {}),
        vehicleCategory,
        ...(vehicleLabel?.trim() ? { vehicleLabel: vehicleLabel.trim() } : {}),
        timezoneOffset: '+07:00',
      }),
    });
    cacheTimestamp = 0;
    refreshActiveParkingSummary({ force: true }).catch(() => {});
    return res.data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      throw new SlotTakenError(error.message);
    }
    throw error;
  }
}

export async function checkInBooking(code) {
  const res = await apiClient(API_V1_ROUTES.PARKING_API.CHECK_IN(code), { method: 'POST' });
  const updated = normalizeParkingBooking(res.data);
  upsertCachedBooking(updated);
  refreshActiveParkingSummary({ force: true }).catch(() => {});
  return updated;
}

export async function cancelBooking(code) {
  const res = await apiClient(API_V1_ROUTES.PARKING_API.CANCEL(code), { method: 'POST' });
  cacheTimestamp = 0;
  refreshActiveParkingSummary({ force: true }).catch(() => {});
  // ADDED: Notify student when parking booking is cancelled
  pushNotification({
    title: `Parking cancelled · ${code}`,
    body: 'Your reserved parking space has been released.',
    to: APP_ROUTES.MY_RESERVATIONS,
    dedupeKey: `park:${code}:CANCELLED`,
  });
  return res.data;
}

export async function endParking(code) {
  const res = await apiClient(API_V1_ROUTES.PARKING_API.END(code), { method: 'POST' });
  const updated = normalizeParkingBooking(res.data);
  upsertCachedBooking(updated);
  refreshActiveParkingSummary({ force: true }).catch(() => {});
  // ADDED: Notify student when parking checkout completes
  pushNotification({
    title: `Parking ended · ${updated.slotNumber ?? code}`,
    body: 'Check-out confirmed. Thank you for using Smart E-Mobility Hub.',
    to: `${APP_ROUTES.PARKING}/${encodeURIComponent(code)}`,
    dedupeKey: `park:${code}:COMPLETED`,
  });
  return updated;
}

export async function extendBooking(code, extensionMinutes) {
  const res = await apiClient(API_V1_ROUTES.PARKING_API.EXTEND(code), {
    method: 'POST',
    body: JSON.stringify({ extensionMinutes }),
  });
  cacheTimestamp = 0;
  refreshActiveParkingSummary({ force: true }).catch(() => {});
  return res.data;
}

export async function changeBookingTime(
  code,
  { start, end, chargingStart, chargingEnd, chargerId }
) {
  const res = await apiClient(API_V1_ROUTES.PARKING_API.CHANGE_TIME(code), {
    method: 'POST',
    body: JSON.stringify({
      startTime: toIsoOffsetVn(start),
      endTime: toIsoOffsetVn(end),
      ...(chargingStart != null ? { chargingStartTime: toIsoOffsetVn(chargingStart) } : {}),
      ...(chargingEnd != null ? { chargingEndTime: toIsoOffsetVn(chargingEnd) } : {}),
      ...(chargerId ? { chargerId } : {}),
    }),
  });
  const updated = normalizeParkingBooking(res.data);
  upsertCachedBooking(updated);
  refreshActiveParkingSummary({ force: true }).catch(() => {});
  return updated;
}
