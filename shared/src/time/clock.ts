/** Business time: reservation deadlines, journeys and simulation scheduling. */
export interface Clock {
  now(): Date;
}

// ADDED: Serializable snapshot of an accelerated simulation clock
export interface ClockState {
  speed: number;
  anchorRealMs: number;
  anchorSimMs: number;
  serverRealMs: number;
  nowMs: number;
  nowIso: string;
}

export const ALLOWED_CLOCK_SPEEDS = [1, 2, 4, 8, 16] as const;
export const MAX_CLOCK_SPEED = 64;
