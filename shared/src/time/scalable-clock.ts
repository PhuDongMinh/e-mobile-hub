import { MAX_CLOCK_SPEED, type Clock, type ClockState } from './clock.js';

export interface ScalableClockOptions {
  speed?: number;
  anchorRealMs?: number;
  anchorSimMs?: number;
  realNow?: () => number;
}

export function validateClockSpeed(speed: unknown): number {
  const num = Number(speed);
  if (!Number.isFinite(num) || num < 1 || num > MAX_CLOCK_SPEED) {
    throw new RangeError(`Clock speed must be a finite number between 1 and ${MAX_CLOCK_SPEED}.`);
  }
  return num;
}

/**
 * Accelerated business clock supporting smooth speed changes (1x, 2x, 4x, 8x, 16x...)
 * without backward jumps or discontinuities.
 *
 * Formula: simNowMs = anchorSimMs + (realNowMs - anchorRealMs) * speed
 */
export class ScalableClock implements Clock {
  private speed: number;
  private anchorRealMs: number;
  private anchorSimMs: number;
  private readonly realNow: () => number;
  private readonly listeners = new Set<(state: ClockState) => void>();

  constructor(options: ScalableClockOptions = {}) {
    this.realNow = options.realNow ?? (() => Date.now());
    const initialReal = options.anchorRealMs ?? this.realNow();
    this.anchorRealMs = initialReal;
    this.anchorSimMs = options.anchorSimMs ?? initialReal;
    this.speed = validateClockSpeed(options.speed ?? 1);
  }

  nowMs(): number {
    const elapsedReal = this.realNow() - this.anchorRealMs;
    return Math.round(this.anchorSimMs + elapsedReal * this.speed);
  }

  now(): Date {
    return new Date(this.nowMs());
  }

  getSpeed(): number {
    return this.speed;
  }

  /**
   * Changes simulation speed continuously by re-anchoring at the current simulated instant.
   */
  setSpeed(nextSpeed: number): ClockState {
    const validated = validateClockSpeed(nextSpeed);
    const currentReal = this.realNow();
    const currentSim = Math.round(this.anchorSimMs + (currentReal - this.anchorRealMs) * this.speed);
    this.anchorRealMs = currentReal;
    this.anchorSimMs = currentSim;
    this.speed = validated;
    const state = this.getState();
    this.notify(state);
    return state;
  }

  /**
   * Advances simulated time by a given simulated offset (ms), keeping current speed.
   */
  advanceBy(simDeltaMs: number): ClockState {
    if (!Number.isFinite(simDeltaMs)) {
      throw new RangeError('simDeltaMs must be finite.');
    }
    const currentReal = this.realNow();
    const currentSim = Math.round(this.anchorSimMs + (currentReal - this.anchorRealMs) * this.speed);
    this.anchorRealMs = currentReal;
    this.anchorSimMs = Math.round(currentSim + simDeltaMs);
    const state = this.getState();
    this.notify(state);
    return state;
  }

  /**
   * Resets clock back to real-world wall time at 1x speed.
   */
  reset(): ClockState {
    const currentReal = this.realNow();
    this.anchorRealMs = currentReal;
    this.anchorSimMs = currentReal;
    this.speed = 1;
    const state = this.getState();
    this.notify(state);
    return state;
  }

  /**
   * Mirrors a remote clock snapshot (e.g. from Backend API / Socket.IO).
   * `latencyMs` is the estimated one-way network delay (real ms) between the server taking
   * the snapshot and this call; the simulated instant is advanced by `latencyMs * speed`
   * so the mirror does not lag behind the server (the lag is amplified at high speeds).
   * `serverRealMs` is accepted for API compatibility but never compared to the local wall
   * clock, because the two machines' clocks may be skewed.
   */
  syncFromState(
    remote: Pick<ClockState, 'speed' | 'nowMs'> &
      Partial<Pick<ClockState, 'serverRealMs'>> & { latencyMs?: number }
  ): ClockState {
    const validated = validateClockSpeed(remote.speed);
    const localReal = this.realNow();
    const latency =
      Number.isFinite(remote.latencyMs) && (remote.latencyMs as number) > 0
        ? (remote.latencyMs as number)
        : 0;
    this.anchorRealMs = localReal;
    this.anchorSimMs = Number.isFinite(remote.nowMs)
      ? Math.round(remote.nowMs + latency * validated)
      : localReal;
    this.speed = validated;
    const state = this.getState();
    this.notify(state);
    return state;
  }

  /**
   * Converts a simulated duration (ms) into the real wall-clock delay (ms) at current speed.
   */
  toRealMs(simDurationMs: number): number {
    if (!Number.isFinite(simDurationMs) || simDurationMs <= 0) return 0;
    return simDurationMs / this.speed;
  }

  getState(): ClockState {
    const serverRealMs = this.realNow();
    const nowMs = Math.round(this.anchorSimMs + (serverRealMs - this.anchorRealMs) * this.speed);
    return {
      speed: this.speed,
      anchorRealMs: this.anchorRealMs,
      anchorSimMs: this.anchorSimMs,
      serverRealMs,
      nowMs,
      nowIso: new Date(nowMs).toISOString(),
    };
  }

  subscribe(listener: (state: ClockState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(state: ClockState): void {
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch {
        // Ignore subscriber errors so clock updates never break callers
      }
    }
  }
}
