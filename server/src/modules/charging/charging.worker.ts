import { chargingPolicy } from '../../core/configs/config.js';
import { chargingService, ChargingService } from './charging.service.js';

let isRunning = false;
let timerId: NodeJS.Timeout | null = null;
let currentIntervalMs = chargingPolicy.sweeperIntervalMs || 60_000;

export class ChargingWorker {
  constructor(private readonly service: ChargingService = chargingService) {}

  /**
   * Khởi động tiến trình quét nền theo cơ chế Recursive setTimeout + Mutex Guard
   * - Chu kỳ cấu hình tùy ý (mặc định 1 phút: 60_000ms)
   * - Quét thu hồi phiên CONFIRMED quá 10 phút chưa cắm sạc (Port Hold Timeout)
   * - Quét tự động ngắt hoàn thành phiên CHARGING khi đạt 80% SOC
   * - unref() giúp Node.js process thoát sạch sẽ lúc test hoặc graceful shutdown
   */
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

  /**
   * Dừng tiến trình quét nền
   */
  stop(): void {
    if (timerId) {
      clearTimeout(timerId);
      timerId = null;
    }
    isRunning = false;
  }
}

export const chargingWorker = new ChargingWorker();
