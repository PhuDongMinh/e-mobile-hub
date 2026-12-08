import {
  ALLOWED_CLOCK_SPEEDS,
  MAX_CLOCK_SPEED,
  ScalableClock,
  validateClockSpeed,
  type ClockState,
} from '@e-mobile-hub/shared/time';

function parseInitialSpeed(): number {
  const raw = process.env.SIM_CLOCK_SPEED ?? process.env.CLOCK_SPEED;
  if (!raw || !raw.trim()) return 1;
  try {
    return validateClockSpeed(Number(raw.trim()));
  } catch {
    return 1;
  }
}

/**
 * Shared process-wide business clock.
 * Defaults to 1x real time; can be accelerated (2x, 4x, 8x, 16x...) via
 * PATCH /api/v1/system/clock or SIM_CLOCK_SPEED env var for simulation & demos.
 */
export const systemClock = new ScalableClock({ speed: parseInitialSpeed() });

export const nowDate = (): Date => systemClock.now();
export const nowMs = (): number => systemClock.nowMs();

export { ALLOWED_CLOCK_SPEEDS, MAX_CLOCK_SPEED, validateClockSpeed, type ClockState };
