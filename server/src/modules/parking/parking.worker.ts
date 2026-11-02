import { parkingService, ParkingService } from './parking.service.js';

let isRunning = false;
let timerId: NodeJS.Timeout | null = null;
let currentIntervalMs = 60_000;

export class ParkingSweeperWorker {
  constructor(private readonly service: ParkingService = parkingService) {}

  /**
   * Khởi động tiến trình quét nền theo cơ chế Recursive setTimeout + Mutex Lock
   * - Hoàn toàn không bao giờ bị dồn toa / nghẽn băng thông
   * - Có cờ isRunning bảo vệ tính nguyên tử
   * - unref() giúp Node.js process thoát sạch sẽ lúc test hoặc shutdown
   */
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

  /**
   * Kiểm tra trạng thái hoạt động của worker
   */
  isActive(): boolean {
    return timerId !== null;
  }

  /**
   * Kiểm tra xem vòng lặp hiện tại có đang bận xử lý hay không
   */
  isBusy(): boolean {
    return isRunning;
  }
}

export const parkingSweeperWorker = new ParkingSweeperWorker();
export const startParkingSweeper = (intervalMs?: number) => parkingSweeperWorker.start(intervalMs);
export const stopParkingSweeper = () => parkingSweeperWorker.stop();
