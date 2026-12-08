import { sleep } from 'k6';
import http from 'k6/http';

export interface SimClockSnapshot {
  speed: number;
  anchorRealMs: number;
  anchorSimMs: number;
}

/**
 * Queries GET /api/v1/system/clock once during k6 setup() so all VUs mirror
 * the server's accelerated business clock (1x, 2x, 4x, 8x, 16x...).
 * Falls back cleanly to 1x real-time if the server clock endpoint is unavailable.
 */
export function fetchServerClock(baseUrl: string, timeout = '10s'): SimClockSnapshot {
  const localNow = Date.now();
  try {
    // baseUrl already ends with /api/v1 (see config/default.json); don't append it twice.
    const root = baseUrl.replace(/\/$/, '').replace(/\/api\/v1$/, '');
    const res = http.get(`${root}/api/v1/system/clock`, { timeout });
    if (res.status === 200 && typeof res.body === 'string') {
      const parsed = JSON.parse(res.body) as { data?: { speed?: number; nowMs?: number } };
      const speed = Number(parsed?.data?.speed);
      const nowMs = Number(parsed?.data?.nowMs);
      if (Number.isFinite(speed) && speed >= 1 && Number.isFinite(nowMs)) {
        return { speed, anchorRealMs: Date.now(), anchorSimMs: nowMs };
      }
    }
  } catch {
    // Fall back to 1x real-world clock
  }
  return { speed: 1, anchorRealMs: localNow, anchorSimMs: localNow };
}

/**
 * Mirrors server accelerated time inside k6 VUs and scales business waits
 * (`sleepSimSeconds`, `waitUntilSim`) by `1 / speed`.
 */
export class SimulatorClock {
  readonly speed: number;
  private readonly anchorRealMs: number;
  private readonly anchorSimMs: number;

  constructor(snapshot?: Partial<SimClockSnapshot>) {
    const now = Date.now();
    this.speed =
      typeof snapshot?.speed === 'number' && Number.isFinite(snapshot.speed) && snapshot.speed >= 1
        ? snapshot.speed
        : 1;
    this.anchorRealMs =
      typeof snapshot?.anchorRealMs === 'number' && Number.isFinite(snapshot.anchorRealMs)
        ? snapshot.anchorRealMs
        : now;
    this.anchorSimMs =
      typeof snapshot?.anchorSimMs === 'number' && Number.isFinite(snapshot.anchorSimMs)
        ? snapshot.anchorSimMs
        : this.anchorRealMs;
  }

  nowMs(): number {
    return Math.round(this.anchorSimMs + (Date.now() - this.anchorRealMs) * this.speed);
  }

  /** Converts a simulated duration (ms) to real wall-clock delay (ms). */
  toRealMs(simMs: number): number {
    return simMs <= 0 ? 0 : simMs / this.speed;
  }

  /** Converts remaining real wall-clock budget (ms) to simulated budget (ms). */
  toSimMs(realMs: number): number {
    return realMs <= 0 ? 0 : realMs * this.speed;
  }

  /** Sleeps for `simSeconds` of simulated business time. */
  sleepSimSeconds(simSeconds: number): void {
    if (simSeconds <= 0) return;
    sleep(simSeconds / this.speed);
  }
}
