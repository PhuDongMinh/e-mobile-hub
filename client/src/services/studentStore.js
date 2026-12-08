import { useEffect, useState, useSyncExternalStore } from 'react';
import { getSession } from './authService.js';
// ADDED: Sync student countdowns/elapsed timers with server accelerated simulation clock
import { getClockSpeed, simNowMs } from './clockService.js';

// The server does not expose trips, parking bookings, charging sessions, incident reports or
// notifications for students yet (see docs/ui06-ui10.md for the planned endpoints). Until it does,
// those records live here, in localStorage, scoped to the signed-in student. Each service
// (tripService, parkingService, chargingService, incidentService) is the only place that has to
// change when the matching endpoint ships.

const PREFIX = 'emh.student';
const CHANGE_EVENT = 'emh:store';

function scopedKey(key) {
  return `${PREFIX}.${getSession()?.user?.id ?? 'guest'}.${key}`;
}

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(scopedKey(key));
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(scopedKey(key), JSON.stringify(value));
  } catch {
    // Storage full or blocked: the change still applies to this render.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function clearStudentData() {
  try {
    const prefix = scopedKey('');
    Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newCode(prefix, length = 3) {
  let code = '';
  for (let i = 0; i < length; i += 1) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return `${prefix}-${code}`;
}

// ---------------------------------------------------------------------------
// Notifications (31)
// ---------------------------------------------------------------------------

const NOTIFICATIONS = 'notifications';
const MAX_NOTIFICATIONS = 40;

// CHANGED: Support optional createdAt/read and keep notifications sorted newest-first
export function pushNotification({ title, body, to = null, dedupeKey = null, createdAt = Date.now(), read = false }) {
  const list = load(NOTIFICATIONS, []);
  if (dedupeKey && list.some((n) => n.dedupeKey === dedupeKey)) return;
  const ts = typeof createdAt === 'number' && Number.isFinite(createdAt) ? createdAt : Date.parse(createdAt) || Date.now();
  const item = { id: newCode('N', 6), title, body, to, dedupeKey, createdAt: ts, read };
  const next = [item, ...list].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, MAX_NOTIFICATIONS);
  save(NOTIFICATIONS, next);
}

export const listNotifications = () => load(NOTIFICATIONS, []);
export const unreadCount = () => listNotifications().filter((n) => !n.read).length;
export function markNotificationsRead() {
  const list = listNotifications();
  if (list.some((n) => !n.read)) save(NOTIFICATIONS, list.map((n) => ({ ...n, read: true })));
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

// Re-renders when any stored record changes (this tab or another one).
export function useStoreVersion() {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener(CHANGE_EVENT, bump);
    window.addEventListener('storage', bump);
    return () => {
      window.removeEventListener(CHANGE_EVENT, bump);
      window.removeEventListener('storage', bump);
    };
  }, []);
  return version;
}

// CHANGED: Single shared clock ticker so ALL mounted timers (UI04ReservationHoldPage, GlobalStatusBar, etc.)
// read the exact same `now` millisecond in the exact same React render frame — zero drift even at 16x speed!
let sharedNow = simNowMs();
let sharedTimer = null;
let sharedIntervalMs = 250;
const nowListeners = new Set();

function emitSharedNow() {
  sharedNow = simNowMs();
  nowListeners.forEach((fn) => fn());
}

function restartSharedTimer() {
  if (sharedTimer) {
    clearInterval(sharedTimer);
    sharedTimer = null;
  }
  if (nowListeners.size === 0) return;
  const speed = getClockSpeed();
  // Tick smoothly (100ms when accelerated, 250ms at 1x) from one shared source
  sharedIntervalMs = speed > 1 ? 100 : 250;
  sharedTimer = setInterval(emitSharedNow, sharedIntervalMs);
}

if (typeof window !== 'undefined') {
  window.addEventListener('emh:clock-change', () => {
    emitSharedNow();
    restartSharedTimer();
  });
}

function subscribeSharedNow(listener) {
  nowListeners.add(listener);
  if (nowListeners.size === 1) {
    sharedNow = simNowMs();
    restartSharedTimer();
  }
  return () => {
    nowListeners.delete(listener);
    if (nowListeners.size === 0 && sharedTimer) {
      clearInterval(sharedTimer);
      sharedTimer = null;
    }
  };
}

// Current simulated business time, shared across all subscribers so counters stay 100% in lockstep.
export function useNow(_intervalMs = 1000) {
  return useSyncExternalStore(subscribeSharedNow, () => sharedNow, () => sharedNow);
}
