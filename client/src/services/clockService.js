import { useEffect, useState } from 'react';
import { ScalableClock } from '@e-mobile-hub/shared/time';
import apiClient from './apiClient.js';

// Process-wide client mirror of the server's business clock (read-only: speed is changed
// on the backend via `npm run clock`, never from the UI).
const clientClock = new ScalableClock({ speed: 1 });
const CLOCK_CHANGE_EVENT = 'emh:clock-change';

function notifyClockChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CLOCK_CHANGE_EVENT, { detail: clientClock.getState() }));
  }
}

export const simNowMs = () => clientClock.nowMs();
export const getClockSpeed = () => clientClock.getSpeed();

const MAX_LATENCY_MS = 2000;

/**
 * @param remote server clock snapshot
 * @param latencyMs estimated one-way delay; when omitted it is guessed from
 *   `serverRealMs` vs local time (clamped, since the two clocks may be skewed).
 */
export function applyRemoteClockState(remote, latencyMs) {
  if (!remote || typeof remote !== 'object') return clientClock.getState();
  const serverReal = Number(remote.serverRealMs);
  const estimate = Number.isFinite(latencyMs)
    ? latencyMs
    : Number.isFinite(serverReal) && serverReal > 0
      ? Date.now() - serverReal
      : 0;
  const next = clientClock.syncFromState({
    speed: Number(remote.speed) || 1,
    nowMs: Number(remote.nowMs) || Date.now(),
    serverRealMs: Number(remote.serverRealMs) || undefined,
    latencyMs: Math.min(Math.max(estimate, 0), MAX_LATENCY_MS),
  });
  notifyClockChange();
  return next;
}

export async function syncClockFromServer() {
  try {
    const t0 = Date.now();
    const res = await apiClient('/api/v1/system/clock');
    if (res?.data) {
      return applyRemoteClockState(res.data, (Date.now() - t0) / 2);
    }
  } catch {
    // Keep existing local clock if server is unreachable
  }
  return clientClock.getState();
}

/**
 * React hook returning live simulated `{ nowMs, speed, timeLabel }` updated smoothly.
 */
export function useSimClock(refreshMs = 1000) {
  const [snap, setSnap] = useState(() => ({
    nowMs: clientClock.nowMs(),
    speed: clientClock.getSpeed(),
  }));

  useEffect(() => {
    const update = () => {
      setSnap({ nowMs: clientClock.nowMs(), speed: clientClock.getSpeed() });
    };
    window.addEventListener(CLOCK_CHANGE_EVENT, update);
    const interval = Math.max(250, Math.round(refreshMs / Math.min(clientClock.getSpeed(), 4)));
    const timer = setInterval(update, interval);
    return () => {
      window.removeEventListener(CLOCK_CHANGE_EVENT, update);
      clearInterval(timer);
    };
  }, [refreshMs, snap.speed]);

  const timeLabel = new Date(snap.nowMs).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return { ...snap, timeLabel };
}
