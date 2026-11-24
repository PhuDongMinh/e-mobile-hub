import type { Clock } from './clock.js';

/** Real-world business time, advancing at 1x. */
export class RealClock implements Clock {
  now(): Date {
    return new Date();
  }
}
