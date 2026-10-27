// UI-08 parking for private EVs (23 Reserve Parking, 35 Parking Booking, Popup — Schedule).
// Planned endpoints (docs/ui06-ui10.md §UI08): GET /parking/availability, POST /parking/reservations,
// GET /parking/reservations/{code}, POST …/cancel, …/extend, …/check-in. Until they exist, bookings are
// stored on this device; the bay list and bay status come from the server (GET /hubs/{id}/parking).
import { fetchHubParking } from './hubService.js';
import { load, newCode, pushNotification, save, simulateRequest, updateItem } from './studentStore.js';
import { DAY, HOUR, MINUTE, dayName, dayOffset, fmtTime, startOfDay } from '../utils/time.js';

export const ARRIVE_GRACE = 15 * MINUTE; // the bay is held 15 min after the start
export const END_GRACE = 15 * MINUTE; // leave within 15 min after the end
export const EARLY_CHECK_IN = 15 * MINUTE; // the bay sensor accepts the car up to 15 min early
export const FREE_CANCEL_BEFORE = HOUR;
export const MIN_WINDOW = 30 * MINUTE;
export const MAX_WINDOW = 4 * HOUR;
export const MAX_EXTENSION = 2 * HOUR;
export const NO_SHOW_LIMIT = 3;
const NO_SHOW_PAUSE = 7 * DAY;
const BOOKINGS = 'parkingBookings';

const ALLOCATION = { PRIVATE_ONLY: 'Standard', FLEXIBLE: 'Flexible' };

export function gateOf(slot) {
  const match = /gate\s+([a-z0-9]+)/i.exec(slot?.description ?? '');
  return match ? `Gate ${match[1].toUpperCase()}` : null;
}

export function slotTitle(slot) {
  const gate = gateOf(slot);
  return `${slot.slotNumber} · ${ALLOCATION[slot.allocationType] ?? 'Standard'}${gate ? ` · Near ${gate}` : ''}`;
}

export const slotKind = (slot) => ALLOCATION[slot.allocationType] ?? 'Standard';

// Students' own vehicles use private or flexible bays; shared-only bays are kept for hub vehicles.
export const eligibleSlots = (slots) => slots.filter((s) => s.allocationType !== 'SHARED_ONLY' && s.status === 'AVAILABLE');

export const listBookings = () => load(BOOKINGS, []);
export const getBooking = (code) => listBookings().find((b) => b.code === code) ?? null;

export function bookingStatus(b, now = Date.now()) {
  if (b.cancelledAt) return 'CANCELLED';
  if (b.endedAt) return 'COMPLETED';
  if (b.checkedInAt) return 'PARKED';
  if (now < b.start) return 'BOOKED';
  if (now < b.start + ARRIVE_GRACE) return 'HELD';
  return 'EXPIRED';
}

export const isActiveBooking = (b, now = Date.now()) => ['BOOKED', 'HELD', 'PARKED'].includes(bookingStatus(b, now));
export const canCheckIn = (b, now = Date.now()) =>
  ['BOOKED', 'HELD'].includes(bookingStatus(b, now)) && now >= b.start - EARLY_CHECK_IN;
export const freeCancellation = (b, now = Date.now()) => now < b.start - FREE_CANCEL_BEFORE;

// Other students' bookings are not exposed by the server yet. Until GET /parking/availability exists,
// each bay has one fixed busy hour a day (odd bays 10:30–11:30, even bays 13:00–14:00) so clashes,
// suggestions and extension limits behave like they will with real data.
function othersBusy(slot, day) {
  const n = Number(String(slot.slotNumber).replace(/\D/g, '')) || 0;
  const start = startOfDay(day);
  if (n % 2 === 1) start.setHours(10, 30, 0, 0);
  else start.setHours(13, 0, 0, 0);
  return { start: start.getTime(), end: start.getTime() + HOUR, mine: false };
}

function busyWindows(slot, day, excludeCode) {
  const mine = listBookings()
    .filter((b) => b.slotId === slot.id && b.code !== excludeCode && isActiveBooking(b) && dayOffset(b.start, day) === 0)
    .map((b) => ({ start: b.start, end: b.end, mine: true }));
  return [othersBusy(slot, day), ...mine].sort((a, b) => a.start - b.start);
}

const overlaps = (w, start, end) => w.start < end && start < w.end;

// Half of a hub's bookable bays are kept for same-day parking (Cannot Book).
export function advanceInfo(hubId, slots, excludeCode) {
  const capacity = Math.max(1, Math.floor(eligibleSlots(slots).length / 2));
  const taken = listBookings().filter(
    (b) => b.hubId === hubId && b.code !== excludeCode && isActiveBooking(b) && dayOffset(b.start) === 1,
  ).length;
  return { capacity, left: Math.max(0, capacity - taken) };
}

export function noShowsThisMonth(now = Date.now()) {
  const d = new Date(now);
  return listBookings().filter((b) => {
    const s = new Date(b.start);
    return bookingStatus(b, now) === 'EXPIRED' && s.getMonth() === d.getMonth() && s.getFullYear() === d.getFullYear();
  }).length;
}

// After 3 no-shows in a month, booking ahead pauses for 7 days.
export function advancePausedUntil(now = Date.now()) {
  const expired = listBookings().filter((b) => bookingStatus(b, now) === 'EXPIRED' && now - b.start < 31 * DAY);
  if (noShowsThisMonth(now) < NO_SHOW_LIMIT) return null;
  const until = Math.max(...expired.map((b) => b.start + ARRIVE_GRACE)) + NO_SHOW_PAUSE;
  return until > now ? until : null;
}

// GET /parking/availability — validates the window for one bay.
// kind: noSlot | noWindow | invalid | conflict | paused | advanceFull | advance | free
export function checkWindow({ hubId, slot, slots, start, end, excludeCode, now = Date.now() }) {
  if (!slot) return { ok: false, kind: 'noSlot', message: 'Parking space is required.' };
  if (!start || !end) return { ok: false, kind: 'noWindow', message: 'Select a start and an end time.' };
  if (end <= start) return { ok: false, kind: 'invalid', message: 'The end must be after the start.' };
  if (end - start < MIN_WINDOW) return { ok: false, kind: 'invalid', message: 'Book at least 30 minutes.' };
  if (end - start > MAX_WINDOW) return { ok: false, kind: 'invalid', message: 'Book at most 4 hours.' };
  const offset = dayOffset(start, now);
  if (offset < 0 || offset > 1) return { ok: false, kind: 'invalid', message: 'You can book up to 1 day ahead.' };
  if (start < now - MINUTE) return { ok: false, kind: 'invalid', message: 'This start time has already passed.' };

  const conflict = busyWindows(slot, start, excludeCode).find((w) => overlaps(w, start, end));
  if (conflict) {
    return {
      ok: false,
      kind: 'conflict',
      conflict,
      message: `${slot.slotNumber} is booked ${fmtTime(conflict.start)}–${fmtTime(conflict.end)}`,
    };
  }
  if (offset === 1) {
    const paused = advancePausedUntil(now);
    if (paused) {
      return { ok: false, kind: 'paused', message: `Booking ahead is paused until ${dayName(paused)} ${fmtTime(paused)} after 3 no-shows.` };
    }
    const { capacity, left } = advanceInfo(hubId, slots, excludeCode);
    const message = `${left} of ${capacity} advance space${capacity === 1 ? '' : 's'} left for tomorrow`;
    return left === 0 ? { ok: false, kind: 'advanceFull', capacity, left, message } : { ok: true, kind: 'advance', capacity, left, message };
  }
  return { ok: true, kind: 'free', message: `${slot.slotNumber} is free for the whole window` };
}

// Time Slot Full: another bay free for the same window, or the same bay up to / after the clash.
export function suggestAlternatives({ hubId, slot, slots, start, end }) {
  const otherSlot = eligibleSlots(slots).find((s) => s.id !== slot.id && checkWindow({ hubId, slot: s, slots, start, end }).ok) ?? null;
  const conflict = busyWindows(slot, start).find((w) => overlaps(w, start, end));
  let shorter = null;
  if (conflict && conflict.start - start >= MIN_WINDOW) shorter = { start, end: conflict.start };
  else if (conflict && end - conflict.end >= MIN_WINDOW) shorter = { start: conflict.end, end };
  if (shorter && !checkWindow({ hubId, slot, slots, ...shorter }).ok) shorter = null;
  return { otherSlot, shorter };
}

export class SlotTakenError extends Error {
  constructor(message = 'Space just taken') {
    super(message);
    this.name = 'SlotTakenError';
  }
}

// POST /parking/reservations
export async function createBooking({ hub, slot, slots, start, end, needCharging = false, batteryNow = null, leaveBy = null }) {
  await simulateRequest();
  // Re-read the bay right before booking: another student may have taken it (33 — Result / Failure / Parking).
  const fresh = await fetchHubParking(hub.id);
  if (!fresh.some((s) => s.id === slot.id && s.status === 'AVAILABLE')) throw new SlotTakenError();
  const check = checkWindow({ hubId: hub.id, slot, slots, start, end });
  if (!check.ok) throw new SlotTakenError(check.message);

  const booking = {
    code: newCode('PK'),
    hubId: hub.id,
    hubName: hub.name,
    slotId: slot.id,
    slotNumber: slot.slotNumber,
    slotKind: slotKind(slot),
    gate: gateOf(slot),
    start,
    end,
    createdAt: Date.now(),
    checkedInAt: null,
    endedAt: null,
    cancelledAt: null,
    changedFrom: null,
    needCharging,
    batteryNow,
    leaveBy,
  };
  save(BOOKINGS, [booking, ...listBookings()]);
  const tomorrow = dayOffset(start) === 1;
  pushNotification({
    title: tomorrow ? `Parking tomorrow ${fmtTime(start)}–${fmtTime(end)}` : `Arrive by ${fmtTime(start + ARRIVE_GRACE)}`,
    body: tomorrow
      ? `${hub.name} · free cancellation until ${fmtTime(start - FREE_CANCEL_BEFORE)}.`
      : `Your space at ${hub.name} is held for 15 minutes.`,
    to: `/student/parking/${booking.code}`,
  });
  return booking;
}

// Runs when a booking is opened: records a no-show, and moves a booking whose bay has stopped
// being available (sensor fault, maintenance) to another free bay at the same hub and time (Bay Changed).
export async function syncBooking(code, now = Date.now()) {
  const b = getBooking(code);
  if (!b) return null;
  const status = bookingStatus(b, now);
  if (status === 'EXPIRED') {
    pushNotification({
      title: 'Booking expired',
      body: `${b.slotNumber} at ${b.hubName} was released at ${fmtTime(b.start + ARRIVE_GRACE)}.`,
      to: `/student/parking/${b.code}`,
      dedupeKey: `expired-${b.code}`,
    });
  }
  if (status !== 'BOOKED' && status !== 'HELD') return b;
  const slots = await fetchHubParking(b.hubId);
  if (slots.some((s) => s.id === b.slotId)) return b;
  const checkAt = Math.min(now, b.start); // a held booking has already started
  const replacement = eligibleSlots(slots).find(
    (s) => checkWindow({ hubId: b.hubId, slot: s, slots, start: b.start, end: b.end, excludeCode: b.code, now: checkAt }).ok,
  );
  if (!replacement) return b;
  const updated = updateItem(BOOKINGS, 'code', b.code, {
    slotId: replacement.id,
    slotNumber: replacement.slotNumber,
    slotKind: slotKind(replacement),
    gate: gateOf(replacement),
    changedFrom: b.slotNumber,
  });
  pushNotification({
    title: `Your space changed to ${replacement.slotNumber}`,
    body: `${b.slotNumber} has a sensor fault. Same hub, same time.`,
    to: `/student/parking/${b.code}`,
    dedupeKey: `moved-${b.code}-${replacement.slotNumber}`,
  });
  return updated;
}

// POST /parking/reservations/{code}/check-in (the bay sensor does this on site)
export async function checkInBooking(code) {
  await simulateRequest();
  const b = updateItem(BOOKINGS, 'code', code, { checkedInAt: Date.now(), changedFrom: null });
  pushNotification({ title: `Parked at ${b.slotNumber}`, body: `Your booking at ${b.hubName} ends at ${fmtTime(b.end)}.`, to: `/student/parking/${code}` });
  return b;
}

// POST /parking/reservations/{code}/cancel
export async function cancelBooking(code) {
  await simulateRequest();
  return updateItem(BOOKINGS, 'code', code, { cancelledAt: Date.now() });
}

// The sensor closes the booking when the bay is empty; "End parking now" does it right away.
export async function endParking(code) {
  await simulateRequest();
  return updateItem(BOOKINGS, 'code', code, { endedAt: Date.now() });
}

// Extend options limited by the next booking of the same bay and a 2 h cap.
export function extendOptions(b) {
  const next = busyWindows({ id: b.slotId, slotNumber: b.slotNumber }, b.start, b.code).find((w) => w.start >= b.end);
  const limit = Math.min(next ? next.start : Infinity, b.end + MAX_EXTENSION);
  const options = [30, 60, 120].map((minutes) => ({
    minutes,
    label: minutes === 30 ? '+30 min' : `+${minutes / 60} h`,
    newEnd: b.end + minutes * MINUTE,
    ok: b.end + minutes * MINUTE <= limit,
  }));
  const allowed = options.filter((o) => o.ok);
  return { options, nextStart: next?.start ?? null, possibleUntil: allowed.length ? allowed[allowed.length - 1].newEnd : null };
}

// POST /parking/reservations/{code}/extend
export async function extendBooking(code, minutes) {
  await simulateRequest();
  const b = getBooking(code);
  const option = extendOptions(b).options.find((o) => o.minutes === minutes);
  if (!option?.ok) throw new SlotTakenError(`${b.slotNumber} is booked by someone else after ${fmtTime(b.end)}.`);
  return updateItem(BOOKINGS, 'code', code, { end: option.newEnd });
}

// Change time (35 → Popup — Schedule): same bay, new window.
export async function changeBookingTime(code, start, end, slots) {
  await simulateRequest();
  const b = getBooking(code);
  const check = checkWindow({ hubId: b.hubId, slot: { id: b.slotId, slotNumber: b.slotNumber }, slots, start, end, excludeCode: code });
  if (!check.ok) throw new SlotTakenError(check.message);
  return updateItem(BOOKINGS, 'code', code, { start, end });
}

// The most relevant booking for the global status bar / charging check-in.
export function currentBooking(now = Date.now()) {
  const order = { PARKED: 0, HELD: 1, BOOKED: 2 };
  return (
    listBookings()
      .filter((b) => isActiveBooking(b, now))
      .sort((a, b) => order[bookingStatus(a, now)] - order[bookingStatus(b, now)] || a.start - b.start)[0] ?? null
  );
}

export const parkedBooking = (now = Date.now()) => listBookings().find((b) => bookingStatus(b, now) === 'PARKED') ?? null;
