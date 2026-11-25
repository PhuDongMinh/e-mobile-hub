export { ALLOWED_CLOCK_SPEEDS, MAX_CLOCK_SPEED, type Clock, type ClockState } from './clock.js';
export { RealClock } from './real-clock.js';
// ADDED: Export ScalableClock for system-wide 1x/2x/4x/8x/16x time acceleration
export { ScalableClock, validateClockSpeed, type ScalableClockOptions } from './scalable-clock.js';
