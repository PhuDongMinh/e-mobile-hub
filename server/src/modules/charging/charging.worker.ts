import { chargingPolicy } from '../../core/configs/config.js';
import type { ChargingService } from './charging.service.js';

let isRunning = false;
let timerId: NodeJS.Timeout | null = null;
let currentIntervalMs = chargingPolicy.sweeperIntervalMs || 60_000;

export class ChargingWorker {
  constructor(private readonly service: ChargingService) {}

  start(intervalMs: number = chargingPolicy.sweeperIntervalMs || 60_000): void {
    if (timerId) return;
    currentIntervalMs = intervalMs;

    const loop = async () => {
      if (isRunning) return;
      isRunning = true;

      try {
        await this.service.sweepChargingSessions();
      } catch (error) {
        console.error('[ChargingWorker] Error during charging sweep cycle:', error);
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
}
