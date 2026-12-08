import { chargingPolicy } from '../../core/configs/config.js';
// ADDED: Scale charging sweeper interval & timestamp with accelerated systemClock
import { systemClock } from '../../core/time/system-clock.js';
import type { ChargingService } from './charging.service.js';

let isRunning = false;
let timerId: NodeJS.Timeout | null = null;
let unsubscribeClock: (() => void) | null = null;
let currentIntervalMs = chargingPolicy.sweeperIntervalMs || 60_000;

const scaledDelayMs = (baseMs: number): number =>
  Math.max(1000, Math.round(baseMs / systemClock.getSpeed()));

export class ChargingWorker {
  constructor(private readonly service: ChargingService) {}

  start(intervalMs: number = chargingPolicy.sweeperIntervalMs || 60_000): void {
    if (timerId) return;
    currentIntervalMs = intervalMs;

    const loop = async () => {
      if (isRunning) return;
      isRunning = true;

      try {
        await this.service.sweepChargingSessions(systemClock.now());
      } catch (error) {
        console.error('[ChargingWorker] Error during charging sweep cycle:', error);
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
}
