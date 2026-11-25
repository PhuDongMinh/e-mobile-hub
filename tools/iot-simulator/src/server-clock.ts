import { MAX_CLOCK_SPEED, ScalableClock } from '@e-mobile-hub/shared/time';

export interface ServerClockSyncOptions {
  /** Backend origin, e.g. http://localhost:4000 (no /api/v1). */
  serverUrl: string;
  /** Speed used until the first successful sync, or whenever the server is unreachable. */
  fallbackSpeed?: number;
  syncMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ServerClockSync {
  clock: ScalableClock;
  /** Fetches the server clock once; returns false (and keeps the current clock) on failure. */
  sync(): Promise<boolean>;
  start(): void;
  stop(): void;
}

/**
 * Mirrors the backend's accelerated business clock (GET /api/v1/system/clock) so telemetry
 * timestamps and vehicle movement follow the same 1x–16x speed as the server and students.
 */
export function createServerClockSync(options: ServerClockSyncOptions): ServerClockSync {
  const doFetch = options.fetchImpl ?? fetch;
  const url = `${options.serverUrl.replace(/\/+$/, '')}/api/v1/system/clock`;
  const fallback = Math.min(Math.max(options.fallbackSpeed ?? 1, 1), MAX_CLOCK_SPEED);
  const clock = new ScalableClock({ speed: fallback });
  let timer: NodeJS.Timeout | null = null;
  let connected = false;
  let lastError = '';

  /** Logs only on connection state changes / new error messages, so retries never spam. */
  function fail(reason: string): false {
    if (connected || reason !== lastError) {
      console.warn(`[iot] server clock sync failed (${url}): ${reason}; keeping ${clock.getSpeed()}x, will retry`);
    }
    connected = false;
    lastError = reason;
    return false;
  }

  async function sync(): Promise<boolean> {
    try {
      const t0 = Date.now();
      const res = await doFetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return fail(`HTTP ${res.status}`);
      const body = (await res.json()) as { data?: { speed?: number; nowMs?: number } };
      const speed = Number(body?.data?.speed);
      const nowMs = Number(body?.data?.nowMs);
      if (!Number.isFinite(speed) || !Number.isFinite(nowMs)) return fail('unexpected response body');
      const before = clock.getSpeed();
      clock.syncFromState({ speed, nowMs, latencyMs: (Date.now() - t0) / 2 });
      if (!connected) console.log(`[iot] server clock connected: ${speed}x`);
      else if (before !== speed) console.log(`[iot] clock speed ${before}x -> ${speed}x (synced from server)`);
      connected = true;
      lastError = '';
      return true;
    } catch (err) {
      const e = err as Error & { cause?: { code?: string } };
      return fail(e.cause?.code ?? e.message);
    }
  }

  return {
    clock,
    sync,
    start() {
      if (timer) return;
      timer = setInterval(() => void sync(), options.syncMs ?? 3000);
      timer.unref();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
