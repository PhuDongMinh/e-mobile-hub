import type { ParkingService } from './parking.service.js';

let isRunning = false;
let timerId: NodeJS.Timeout | null = null;
let currentIntervalMs = 60_000;

export class ParkingSweeperWorker {
  constructor(private readonly service: ParkingService) {}

  start(intervalMs = 60_000): void {
    if (timerId) return;
    currentIntervalMs = intervalMs;

    const loop = async () => {
      if (isRunning) return;
      isRunning = true;

      try {
        await this.service.sweepExpiredReservations();
      } catch (error) {
        console.error('[ParkingSweeperWorker] Error during sweep cycle:', error);
      } finally {
        isRunning = false;
        if (timerId !== null) {
          timerId = setTimeout(loop, currentIntervalMs);
          timerId.unref();
        }
      }
    };

    timerId = setTimeout(loop, currentIntervalMs);
    timerId.unref();
  }

  stop(): void {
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
