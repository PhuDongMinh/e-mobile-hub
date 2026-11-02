import { useEffect, useState } from 'react';
import { getSession } from './authService.js';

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

// Updates one record in a stored list and returns the updated record.
export function updateItem(key, idField, id, patch) {
  let updated = null;
  const next = load(key, []).map((item) => {
    if (item[idField] !== id) return item;
    updated = { ...item, ...(typeof patch === 'function' ? patch(item) : patch) };
    return updated;
  });
  save(key, next);
  return updated;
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

export class ConnectionError extends Error {
  constructor() {
    super('Connection error');
    this.name = 'ConnectionError';
  }
}

// Writes go through this so offline behaves like a failed request (26 Draft Preserved, 21 Technical Error).
export async function simulateRequest(delay = 250) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ConnectionError();
  await new Promise((resolve) => setTimeout(resolve, delay));
}

// ---------------------------------------------------------------------------
// Notifications (31)
// ---------------------------------------------------------------------------

const NOTIFICATIONS = 'notifications';
const MAX_NOTIFICATIONS = 40;

// dedupeKey keeps repeated background checks from posting the same update twice.
export function pushNotification({ title, body, to = null, dedupeKey = null }) {
  const list = load(NOTIFICATIONS, []);
  if (dedupeKey && list.some((n) => n.dedupeKey === dedupeKey)) return;
  const item = { id: newCode('N', 6), title, body, to, dedupeKey, createdAt: Date.now(), read: false };
  save(NOTIFICATIONS, [item, ...list].slice(0, MAX_NOTIFICATIONS));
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

// Current time, refreshed every `intervalMs` (countdowns, elapsed time, simulated progress).
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
