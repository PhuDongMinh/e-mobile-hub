// UI-09 Private EV Charging service wired to PostgreSQL endpoints (/api/v1/charging/*).
import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import { APP_ROUTES } from '../app/routes.js';
import apiClient, { ApiError } from './apiClient.js';
import { AUTH_SESSION_EVENT, getSession } from './authService.js';
import { refreshActiveParkingSummary } from './parkingService.js';
// ADDED: Push live student notifications on charging book / stop / cancel
import { pushNotification } from './studentStore.js';
import { MINUTE, toIsoOffsetVn } from '../utils/time.js';

export const PORT_HOLD_MINUTES = 15;
export const PORT_HOLD = PORT_HOLD_MINUTES * MINUTE;
export const CHARGING_SUMMARY_EVENT = 'emh:charging-summary';

export class PortTakenError extends Error {
  constructor(message = 'Charging port unavailable') {
    super(message);
    this.name = 'PortTakenError';
  }
}

function parseMs(value) {
  if (!value) return null;
  const ts = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ts) ? ts : null;
}

export function normalizeChargingItem(dto) {
  if (!dto) return null;
  const start = parseMs(dto.startTime);
  const end = parseMs(dto.endTime);
  return {
    ...dto,
    id: dto.id,
    start,
    end,
    holdUntil: start != null ? start + PORT_HOLD : null,
    startedAt: parseMs(dto.startedAt),
    endedAt: parseMs(dto.endedAt),
    cancelledAt: parseMs(dto.cancelledAt),
  };
}

export function normalizeChargingDetail(dto) {
  if (!dto) return null;
  const schedule = dto.schedule ?? {};
  const start = parseMs(schedule.startTime);
  const end = parseMs(schedule.endTime);
  return {
    ...dto,
    start,
    end,
    holdUntil: parseMs(schedule.holdUntil) ?? (start != null ? start + PORT_HOLD : null),
    startedAt: parseMs(schedule.startedAt),
    endedAt: parseMs(schedule.endedAt),
    parkingStart: parseMs(schedule.parkingStartTime),
    parkingEnd: parseMs(schedule.parkingEndTime),
  };
}

export function effectiveChargingStatus(session, now = Date.now()) {
  if (!session) return 'EXPIRED';
  if (
    session.status === 'CONFIRMED' &&
    session.source !== 'HUB_VEHICLE' &&
    now > (session.holdUntil ?? session.start + PORT_HOLD)
  ) {
    return 'EXPIRED';
  }
  return session.status;
}

export function isActiveChargingSession(session, now = Date.now()) {
  return ['CONFIRMED', 'CHARGING'].includes(effectiveChargingStatus(session, now));
}

export function canPlugInCharging(session, now = Date.now()) {
  if (!session || effectiveChargingStatus(session, now) !== 'CONFIRMED') return false;
  return now >= session.start - MINUTE && now <= (session.holdUntil ?? session.start + PORT_HOLD);
}

// ---------------------------------------------------------------------------
// Lightweight reactive summary cache (replaces 1s localStorage simulator)
// ---------------------------------------------------------------------------
let cachedSessions = [];
let cacheTimestamp = 0;
let inFlightSummary = null;

function emitSummaryUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(CHARGING_SUMMARY_EVENT));
  }
}

function upsertCachedSession(item) {
  if (!item?.id) return;
  const exists = cachedSessions.some((s) => s.id === item.id);
  cachedSessions = exists
    ? cachedSessions.map((s) => (s.id === item.id ? { ...s, ...item } : s))
    : [item, ...cachedSessions];
  emitSummaryUpdate();
}

export function clearChargingSummaryCache() {
  cachedSessions = [];
  cacheTimestamp = 0;
  inFlightSummary = null;
  emitSummaryUpdate();
}

if (typeof window !== 'undefined') {
  window.addEventListener(AUTH_SESSION_EVENT, (event) => {
    if (!event?.detail?.session?.token) {
      clearChargingSummaryCache();
    } else {
      cacheTimestamp = 0;
    }
  });
}

export function subscribeChargingSummary(listener) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(CHARGING_SUMMARY_EVENT, listener);
  return () => window.removeEventListener(CHARGING_SUMMARY_EVENT, listener);
}

export function currentChargingSession(now = Date.now()) {
  const rank = { CHARGING: 0, CONFIRMED: 1 };
  return (
    cachedSessions
      .filter((s) => isActiveChargingSession(s, now))
      .sort(
        (a, b) =>
          (rank[effectiveChargingStatus(a, now)] ?? 9) -
            (rank[effectiveChargingStatus(b, now)] ?? 9) || a.start - b.start
      )[0] ?? null
  );
}

export async function refreshActiveChargingSummary({ force = false } = {}) {
  if (!getSession()?.token) {
    clearChargingSummaryCache();
    return [];
  }
  if (!force && cacheTimestamp > 0 && Date.now() - cacheTimestamp < 15_000) {
    return cachedSessions;
  }
  if (inFlightSummary) return inFlightSummary;

  inFlightSummary = (async () => {
    try {
      const { items } = await listSessionsPaginated({ page: 1, limit: 20 });
      cachedSessions = items;
      cacheTimestamp = Date.now();
      emitSummaryUpdate();
      return items;
    } catch {
      return cachedSessions;
    } finally {
      inFlightSummary = null;
    }
  })();

  return inFlightSummary;
}

function syncBothCachesAfterMutation() {
  cacheTimestamp = 0;
  refreshActiveChargingSummary({ force: true }).catch(() => {});
  refreshActiveParkingSummary({ force: true }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Live PostgreSQL API wrappers (/api/v1/charging/*)
// ---------------------------------------------------------------------------
export async function checkChargingAvailability(
  { hubId, start, end, chargerId, excludeBookingCode },
  { signal } = {}
) {
  const params = new URLSearchParams({
    hubId,
    startTime: toIsoOffsetVn(start),
    endTime: toIsoOffsetVn(end),
  });
  if (chargerId) params.set('chargerId', chargerId);
  if (excludeBookingCode) params.set('excludeBookingCode', excludeBookingCode);

  const res = await apiClient(`${API_V1_ROUTES.CHARGING_API.AVAILABILITY}?${params}`, { signal });
  return res.data;
}

export async function submitCharging({
  hubId,
  start,
  end,
  chargerId,
  vehicleCategory = 'E_MOTORCYCLE',
  vehicleLabel,
}) {
  try {
    const res = await apiClient(API_V1_ROUTES.CHARGING_API.RESERVATIONS, {
      method: 'POST',
      body: JSON.stringify({
        hubId,
        startTime: toIsoOffsetVn(start),
        endTime: toIsoOffsetVn(end),
        ...(chargerId ? { chargerId } : {}),
        vehicleCategory,
        ...(vehicleLabel?.trim() ? { vehicleLabel: vehicleLabel.trim() } : {}),
        timezoneOffset: '+07:00',
      }),
    });
    syncBothCachesAfterMutation();
    // ADDED: Notify student when charging reservation is confirmed
    const sid = res.data?.id ?? res.data?.reservationId;
    pushNotification({
      title: `Charging booked · ${res.data?.chargerCode ?? 'Charger'}`,
      body: `${res.data?.hubName ?? 'Hub'} · Tap to view session details.`,
      to: sid ? `${APP_ROUTES.CHARGING}/${encodeURIComponent(sid)}` : APP_ROUTES.MY_RESERVATIONS,
      dedupeKey: `charge:${sid ?? start}:CONFIRMED`,
    });
    return res.data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      throw new PortTakenError(error.message);
    }
    throw error;
  }
}

export async function listSessionsPaginated({ page = 1, limit = 20, status, hubId } = {}) {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (status) params.set('status', status);
  if (hubId) params.set('hubId', hubId);

  const res = await apiClient(`${API_V1_ROUTES.CHARGING_API.RESERVATIONS}?${params}`);
  const payload = res.data;
  const rawItems = Array.isArray(payload) ? payload : payload?.items ?? [];
  const items = rawItems.map(normalizeChargingItem);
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

export async function fetchSessionDetail(id) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.RESERVATION_DETAIL(id));
  const detail = normalizeChargingDetail(res.data);
  upsertCachedSession(detail);
  return detail;
}

export async function plugInSession(id) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.PLUG_IN(id), { method: 'POST' });
  const detail = normalizeChargingDetail(res.data);
  upsertCachedSession(detail);
  syncBothCachesAfterMutation();
  return detail;
}

export async function stopSession(id) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.STOP(id), { method: 'POST' });
  syncBothCachesAfterMutation();
  // ADDED: Notify student when charging session stops
  pushNotification({
    title: 'Charging session completed',
    body: 'Charging stopped and port released.',
    to: `${APP_ROUTES.CHARGING}/${encodeURIComponent(id)}`,
    dedupeKey: `charge:${id}:COMPLETED`,
  });
  return res.data;
}

export async function cancelSession(id) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.CANCEL(id), { method: 'POST' });
  syncBothCachesAfterMutation();
  // ADDED: Notify student when charging reservation is cancelled
  pushNotification({
    title: 'Charging reservation cancelled',
    body: 'Your charging slot has been released.',
    to: APP_ROUTES.MY_RESERVATIONS,
    dedupeKey: `charge:${id}:CANCELLED`,
  });
  return res.data;
}

export async function rescheduleSession(id, { start, end, chargerId }) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.RESCHEDULE(id), {
    method: 'PATCH',
    body: JSON.stringify({
      startTime: toIsoOffsetVn(start),
      endTime: toIsoOffsetVn(end),
      ...(chargerId ? { chargerId } : {}),
    }),
  });
  const detail = normalizeChargingDetail(res.data);
  upsertCachedSession(detail);
  syncBothCachesAfterMutation();
  return detail;
}

// ---------------------------------------------------------------------------
// UI-14 / UI-15 Smart Charging Policies & Fleet Queue (PostgreSQL)
// ---------------------------------------------------------------------------

export async function fetchChargingPolicies() {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.POLICIES);
  return Array.isArray(res.data) ? res.data : [];
}

export async function fetchChargingPolicyDetail(policyId) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.POLICY_DETAIL(policyId));
  return res.data ?? null;
}

export async function fetchChargingPolicyDetailsList() {
  const list = await fetchChargingPolicies();
  if (list.length > 0 && list[0]?.priority !== undefined) {
    return list;
  }
  return Promise.all(list.map((p) => fetchChargingPolicyDetail(p.id)));
}

export async function createChargingPolicy(payload) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.POLICIES, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function updateChargingPolicy(policyId, payload) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.POLICY_DETAIL(policyId), {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function deleteChargingPolicy(policyId) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.POLICY_DETAIL(policyId), {
    method: 'DELETE',
  });
  return res.data;
}

export async function activateChargingPolicy(policyId, payload) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.POLICY_ACTIVATE(policyId), {
    method: 'POST',
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  return res.data;
}

export async function deactivateChargingPolicy(policyId) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.POLICY_DEACTIVATE(policyId), {
    method: 'POST',
  });
  return res.data;
}

export async function fetchFleetChargingQueue(hubId) {
  const params = new URLSearchParams();
  if (hubId) params.set('hubId', hubId);
  const qs = params.toString();
  const res = await apiClient(`${API_V1_ROUTES.CHARGING_API.FLEET_QUEUE}${qs ? `?${qs}` : ''}`);
  return (
    res.data ?? {
      hubId,
      items: [],
      activeChargingCount: 0,
      usableFleetChargersCount: 0,
      availableFleetChargersCount: 0,
    }
  );
}

export async function enqueueFleetVehicle({ vehicleId, hubId, batterySoc, targetBattery, force = false }) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.FLEET_REQUESTS, {
    method: 'POST',
    body: JSON.stringify({
      vehicleId,
      hubId,
      ...(batterySoc !== undefined && batterySoc !== '' ? { batterySoc: Number(batterySoc) } : {}),
      ...(targetBattery !== undefined ? { targetBattery: Number(targetBattery) } : {}),
      force: Boolean(force),
    }),
  });
  return res.data;
}

export async function enqueueFleetVehiclesBatch({ hubId, vehicleIds, targetBattery, force = false }) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.FLEET_REQUESTS_BATCH, {
    method: 'POST',
    body: JSON.stringify({
      hubId,
      vehicleIds,
      ...(targetBattery !== undefined ? { targetBattery: Number(targetBattery) } : {}),
      force: Boolean(force),
    }),
  });
  return res.data;
}

export async function clearChargingBay(chargerId) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.CLEAR_BAY(chargerId), {
    method: 'POST',
  });
  return res.data;
}

export async function plugInFleetQueueItem(sessionId, { chargerId } = {}) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.FLEET_PLUG_IN(sessionId), {
    method: 'POST',
    body: JSON.stringify(chargerId ? { chargerId } : {}),
  });
  return res.data;
}

export async function plugInFleetQueueBatch({ hubId, sessionIds } = {}) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.FLEET_PLUG_IN_BATCH, {
    method: 'POST',
    body: JSON.stringify({
      hubId,
      ...(Array.isArray(sessionIds) && sessionIds.length > 0 ? { sessionIds } : {}),
    }),
  });
  return res.data;
}

export async function stopFleetQueueItem(sessionId, { finalBattery } = {}) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.FLEET_STOP(sessionId), {
    method: 'POST',
    body: JSON.stringify(finalBattery !== undefined ? { finalBattery: Number(finalBattery) } : {}),
  });
  return res.data;
}

export async function cancelFleetQueueItem(sessionId) {
  const res = await apiClient(API_V1_ROUTES.CHARGING_API.FLEET_CANCEL(sessionId), {
    method: 'POST',
  });
  return res.data;
}
