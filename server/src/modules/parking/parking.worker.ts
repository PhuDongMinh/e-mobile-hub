// ADDED: Scale sweeper interval & sweep timestamp with accelerated systemClock
import { systemClock } from '../../core/time/system-clock.js';
import type { ParkingService } from './parking.service.js';

let isRunning = false;
let timerId: NodeJS.Timeout | null = null;
let unsubscribeClock: (() => void) | null = null;
let currentIntervalMs = 60_000;

const scaledDelayMs = (baseMs: number): number =>
  Math.max(1000, Math.round(baseMs / systemClock.getSpeed()));

export class ParkingSweeperWorker {
  constructor(private readonly service: ParkingService) {}

  start(intervalMs = 60_000): void {
    if (timerId) return;
    currentIntervalMs = intervalMs;

    const loop = async () => {
      if (isRunning) return;
      isRunning = true;

      try {
        await this.service.sweepExpiredReservations(systemClock.now());
      } catch (error) {
        console.error('[ParkingSweeperWorker] Error during sweep cycle:', error);
      } finally {
        isRunning = false;
        if (timerId !== null) {
          timerId = setTimeout(loop, scaledDelayMs(currentIntervalMs));
          timerId.unref();
        }
      }
    };

    timerId = setTimeout(loop, scaledDelayMs(currentIntervalMs));
    timerId.unref();

    // Reschedule promptly when simulation speed increases or clock jumps forward
    unsubscribeClock = systemClock.subscribe(() => {
      if (timerId !== null && !isRunning) {
        clearTimeout(timerId);
        timerId = setTimeout(loop, Math.min(scaledDelayMs(currentIntervalMs), 1000));
        timerId.unref();
      }
    });
  }

  stop(): void {
    if (unsubscribeClock) {
      unsubscribeClock();
      unsubscribeClock = null;
    }
    if (timerId) {
      clearTimeout(timerId);
      timerId = null;
    }
    isRunning = false;
  }

  isActive(): boolean {
    return timerId !== null;
  }

  isBusy(): boolean {
    return isRunning;
  }
}
