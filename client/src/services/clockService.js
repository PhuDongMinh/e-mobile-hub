import { useEffect, useState } from 'react';
import { ALLOWED_CLOCK_SPEEDS, ScalableClock } from '@e-mobile-hub/shared/time';
import apiClient from './apiClient.js';

// Process-wide client mirror of the server's accelerated business clock
const clientClock = new ScalableClock({ speed: 1 });
const CLOCK_CHANGE_EVENT = 'emh:clock-change';

function notifyClockChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CLOCK_CHANGE_EVENT, { detail: clientClock.getState() }));
  }
}

export const CLOCK_SPEED_PRESETS = [...ALLOWED_CLOCK_SPEEDS];
export const simNowMs = () => clientClock.nowMs();
export const simNowDate = () => clientClock.now();
export const getClockSpeed = () => clientClock.getSpeed();
export const getClockState = () => clientClock.getState();

export function applyRemoteClockState(remote) {
  if (!remote || typeof remote !== 'object') return clientClock.getState();
  const next = clientClock.syncFromState({
    speed: Number(remote.speed) || 1,
    nowMs: Number(remote.nowMs) || Date.now(),
    serverRealMs: Number(remote.serverRealMs) || undefined,
  });
  notifyClockChange();
  return next;
}

export async function syncClockFromServer() {
  try {
    const res = await apiClient('/api/v1/system/clock');
    if (res?.data) {
      return applyRemoteClockState(res.data);
    }
  } catch {
    // Keep existing local clock if server is unreachable
  }
  return clientClock.getState();
}

export async function setClockSpeedApi(speed) {
  const res = await apiClient('/api/v1/system/clock', {
    method: 'PATCH',
    body: JSON.stringify({ speed }),
  });
  if (res?.data) {
    return applyRemoteClockState(res.data);
  }
  return clientClock.getState();
}

export async function resetClockApi() {
  const res = await apiClient('/api/v1/system/clock/reset', {
    method: 'POST',
  });
  if (res?.data) {
    return applyRemoteClockState(res.data);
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
