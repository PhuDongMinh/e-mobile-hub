// UI-09 charging (24 Charging Request, 25 Charging Session).
// Planned endpoints (docs/ui06-ui10.md §UI09): GET /charging/preview, POST /charging/requests,
// GET /charging/sessions/{id}, POST …/cancel, POST …/stop, GET /charging/requests.
// Chargers and their status come from the server; requests/sessions are stored on this device and
// move through their states on a simulated clock until the realtime service pushes real updates.
import { distanceMeters, fetchCharging, formatDistance } from './hubService.js';
import { getActiveTrip } from './reservationService.js';
import { parkedBooking } from './parkingService.js';
import { load, newCode, pushNotification, save, simulateRequest, updateItem } from './studentStore.js';
import { HOUR, MINUTE, fmtTime, timeToday } from '../utils/time.js';

export const TARGET_BATTERY = 80;
export const PRIORITY_BATTERY = 30;
const PORT_HOLD = 10 * MINUTE; // a confirmed port waits 10 min for the plug
const QUEUE_WAIT = 10 * MINUTE; // estimated wait per vehicle ahead
// Simulated sensors: the vehicle is plugged in 30 s after the port is assigned and gains 1% every 6 s.
const SIMULATED_PLUG_IN = 30 * 1000;
const SIMULATED_MS_PER_PERCENT = 6 * 1000;
const SESSIONS = 'chargingSessions';

export const isUsableCharger = (c) => c.status === 'OPERATIONAL' || c.status === 'AVAILABLE';

export const listSessions = () => load(SESSIONS, []);
export const getSession = (id) => listSessions().find((s) => s.id === id) ?? null;

// Derived state of a session at `now`.
export function sessionState(s, now = Date.now()) {
  if (s.cancelledAt) return { status: 'CANCELLED', battery: s.batteryStart };
  if (s.status === 'REJECTED') return { status: 'REJECTED', battery: s.batteryStart };
  const assignedAt = s.assignedAt ?? (s.queuedUntil && now >= s.queuedUntil ? s.queuedUntil : null);
  if (!assignedAt) {
    const moved = Math.floor((now - s.createdAt) / QUEUE_WAIT);
    return { status: 'QUEUED', battery: s.batteryStart, position: Math.max(1, s.queuePosition - moved), estimatedStart: s.queuedUntil };
  }
  const startedAt = assignedAt + SIMULATED_PLUG_IN;
  if (!s.stoppedAt && now < startedAt) {
    return { status: 'CONFIRMED', battery: s.batteryStart, assignedAt, holdUntil: assignedAt + PORT_HOLD };
  }
  const fullAt = startedAt + (s.target - s.batteryStart) * SIMULATED_MS_PER_PERCENT;
  const until = Math.min(s.stoppedAt ?? now, fullAt);
  const battery = Math.min(s.target, s.batteryStart + Math.floor(Math.max(0, until - startedAt) / SIMULATED_MS_PER_PERCENT));
  if (s.stoppedAt || now >= fullAt) {
    return { status: 'COMPLETED', battery: s.finalBattery ?? battery, startedAt, endedAt: s.stoppedAt ?? fullAt, assignedAt };
  }
  return { status: 'CHARGING', battery, startedAt, assignedAt, remainingMinutes: Math.max(1, Math.ceil((fullAt - now) / MINUTE)) };
}

const OPEN = ['QUEUED', 'CONFIRMED', 'CHARGING'];
export const openSessions = (now = Date.now()) => listSessions().filter((s) => OPEN.includes(sessionState(s, now).status));

// Posts the notifications for state changes the student did not trigger (queue moved, charging done).
export function syncSessions(now = Date.now()) {
  for (const s of listSessions()) {
    const state = sessionState(s, now);
    if (s.queuedUntil && ['CONFIRMED', 'CHARGING', 'COMPLETED'].includes(state.status)) {
      pushNotification({
        title: 'Charging port ready',
        body: `Charger ${s.chargerCode} at ${s.hubName} is yours. Plug in within 10 minutes.`,
        to: `/student/charging/${s.id}`,
        dedupeKey: `assigned-${s.id}`,
      });
    }
    if (state.status === 'COMPLETED' && !s.stoppedAt && !s.cancelledAt) {
      pushNotification({
        title: 'Charging complete',
        body: `${s.vehicleLabel} reached ${state.battery}% at Charger ${s.chargerCode}.`,
        to: `/student/charging/${s.id}`,
        dedupeKey: `done-${s.id}`,
      });
    }
  }
}

// Where the student can charge right now: a parked private EV (booking checked in) or the shared
// vehicle of the active trip. Charging requests only open once the vehicle is at a hub.
export function chargingContext(now = Date.now()) {
  return { booking: parkedBooking(now), trip: getActiveTrip() };
}

// Chargers of one hub that are working and not already taken by this student's open sessions.
function freeChargers(hubId, chargers, now) {
  const busy = new Set(
    openSessions(now)
      .filter((s) => ['CONFIRMED', 'CHARGING'].includes(sessionState(s, now).status))
      .map((s) => s.chargerId),
  );
  return chargers.filter((c) => c.hubId === hubId && isUsableCharger(c) && !busy.has(c.id));
}

// GET /charging/preview — port assignment or queue estimate by battery level and leave-by time.
export function previewCharging({ hub, chargers, battery, leaveBy, preferredChargerId, now = Date.now() }) {
  const atHub = chargers.filter((c) => c.hubId === hub.id);
  if (!atHub.some(isUsableCharger)) {
    return { state: 'REJECTED', title: 'No compatible port', description: `${hub.name} has no working charging port right now. Choose a nearby hub.` };
  }
  const leave = timeToday(leaveBy, now);
  const lowBattery = battery < PRIORITY_BATTERY;
  const leavingSoon = Boolean(leave && leave - now <= 2 * HOUR);
  const priority = lowBattery || leavingSoon;
  const free = freeChargers(hub.id, chargers, now);
  const preferred = free.find((c) => c.id === preferredChargerId) ?? free[0];
  const othersQueued = hub.charging?.queueLength ?? 0;

  if (preferred && (priority || othersQueued === 0)) {
    const reason = [lowBattery && `Battery under ${PRIORITY_BATTERY}%`, leavingSoon && `leaving at ${leaveBy}`].filter(Boolean).join(' and ');
    return {
      state: 'ASSIGNED',
      charger: preferred,
      title: priority ? 'Port assigned by priority' : 'Port available now',
      description: priority
        ? `${reason.charAt(0).toUpperCase()}${reason.slice(1)} → high priority. Expected start within 5 min at Charger ${preferred.code}.`
        : `Expected start within 5 min at Charger ${preferred.code}.`,
    };
  }
  const ahead = Math.max(1, othersQueued);
  const charger = preferred ?? atHub.find(isUsableCharger);
  const estimatedStart = now + ahead * QUEUE_WAIT;
  return {
    state: 'QUEUED',
    charger,
    ahead,
    estimatedStart,
    title: `Queued · ${ahead} vehicle${ahead === 1 ? '' : 's'} ahead`,
    description: `Estimated start ${fmtTime(estimatedStart)} at Charger ${charger.code}. Your place moves up if your battery drops below ${PRIORITY_BATTERY}%.`,
  };
}

// Nearby hubs with free ports, for a rejected request.
export function nearbyAlternatives(hub, hubs) {
  return hubs
    .filter((h) => h.id !== hub.id && (h.charging?.availablePorts ?? 0) > 0)
    .map((h) => ({
      hubId: h.id,
      hubName: h.name,
      ports: h.charging.availablePorts,
      meters: Number.isFinite(hub.latitude) ? distanceMeters({ lat: hub.latitude, lng: hub.longitude }, { lat: h.latitude, lng: h.longitude }) : null,
    }))
    .sort((a, b) => (a.meters ?? 0) - (b.meters ?? 0))
    .slice(0, 3)
    .map((a) => ({ ...a, details: `${a.ports} port${a.ports === 1 ? '' : 's'}${a.meters != null ? ` · ${formatDistance(a.meters)}` : ''}` }));
}

export class PortTakenError extends Error {
  constructor() {
    super('Charging port unavailable');
    this.name = 'PortTakenError';
  }
}

// POST /charging/requests
export async function submitCharging({ hub, hubs, chargers, source, vehicleLabel, bookingCode, battery, leaveBy, preferredChargerId, now = Date.now() }) {
  await simulateRequest();
  const preview = previewCharging({ hub, chargers, battery, leaveBy, preferredChargerId, now });
  if (preview.state === 'ASSIGNED') {
    // Another student may have taken the port while the form was open (33 — Result / Failure / Charging).
    const fresh = await fetchCharging();
    if (!fresh.some((c) => c.id === preview.charger.id && isUsableCharger(c))) throw new PortTakenError();
  }
  const hubChargers = chargers.filter((c) => c.hubId === hub.id);
  const charger = preview.charger ?? hubChargers[0] ?? null;
  const session = {
    id: newCode('CHG', 4),
    hubId: hub.id,
    hubName: hub.name,
    chargerId: charger?.id ?? null,
    chargerCode: charger?.code ?? '—',
    port: charger ? hubChargers.findIndex((c) => c.id === charger.id) + 1 : null,
    source,
    vehicleLabel,
    bookingCode: bookingCode ?? null,
    batteryStart: battery,
    target: TARGET_BATTERY,
    leaveBy,
    createdAt: now,
    status: preview.state === 'ASSIGNED' ? 'CONFIRMED' : preview.state,
    assignedAt: preview.state === 'ASSIGNED' ? now : null,
    queuedUntil: preview.state === 'QUEUED' ? preview.estimatedStart : null,
    queuePosition: preview.state === 'QUEUED' ? preview.ahead + 1 : null,
    rejectReason: preview.state === 'REJECTED' ? 'No compatible port' : null,
    alternatives: preview.state === 'REJECTED' ? nearbyAlternatives(hub, hubs) : [],
    stoppedAt: null,
    finalBattery: null,
    cancelledAt: null,
  };
  save(SESSIONS, [session, ...listSessions()]);
  pushNotification({
    title:
      preview.state === 'ASSIGNED'
        ? `Charger ${session.chargerCode} confirmed`
        : preview.state === 'QUEUED'
          ? 'Charging queue joined'
          : 'Charging request rejected',
    body:
      preview.state === 'ASSIGNED'
        ? `${hub.name} · Port ${session.port}. Plug in within 10 minutes.`
        : preview.state === 'QUEUED'
          ? `You are number ${session.queuePosition} at Charger ${session.chargerCode}.`
          : `${hub.name} has no compatible port. Try a nearby hub.`,
    to: `/student/charging/${session.id}`,
  });
  return session;
}

// POST /charging/sessions/{id}/cancel
export async function cancelSession(id) {
  await simulateRequest();
  return updateItem(SESSIONS, 'id', id, { cancelledAt: Date.now() });
}

// POST /charging/sessions/{id}/stop
export async function stopSession(id) {
  await simulateRequest();
  const s = getSession(id);
  const now = Date.now();
  return updateItem(SESSIONS, 'id', id, { stoppedAt: now, finalBattery: sessionState(s, now).battery });
}
