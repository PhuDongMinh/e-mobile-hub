import { createClient } from 'redis';
import { config } from '../configs/config.js';

/** Số lần thử khi khởi động trước khi coi là Redis không tới được. */
const STARTUP_RETRIES = 5;
const MAX_BACKOFF_MS = 5_000;

let everReady = false;

/**
 * Khi khởi động: thử STARTUP_RETRIES lần rồi trả lỗi để connect() ném ra.
 * Sau khi đã chạy: mất Redis thì thử lại mãi, chờ tăng dần tới MAX_BACKOFF_MS.
 */
function reconnectStrategy(retries: number, cause: Error): number | Error {
  if (!everReady && retries >= STARTUP_RETRIES) return cause;
  return Math.min(200 * 2 ** retries, MAX_BACKOFF_MS);
}

/** Gửi lệnh và PUBLISH. Dùng chung cho Socket.IO adapter và peer-bus. */
export const pubClient = createClient({ url: config.redis.url, socket: { reconnectStrategy } });

/** Kết nối đang SUBSCRIBE không chạy được lệnh khác, nên phải tách riêng khỏi pubClient. */
export const subClient = pubClient.duplicate();

for (const [name, client] of [['pub', pubClient], ['sub', subClient]] as const) {
  client.on('error', (err: Error) => console.error(`[redis] ${name}: ${err.message}`));
  client.on('ready', () => {
    everReady = true;
  });
}

/** Mở cả hai kết nối; ném lỗi nếu Redis không tới được để backend không nhận request khi chưa đồng bộ được. */
export async function connectRedis(): Promise<void> {
  if (!pubClient.isOpen) await pubClient.connect();
  if (!subClient.isOpen) await subClient.connect();
}

/** Đóng gọn cả hai kết nối khi shutdown; lỗi đóng không chặn tiến trình tắt. */
export async function closeRedis(): Promise<void> {
  await Promise.allSettled([
    pubClient.isOpen ? pubClient.close() : Promise.resolve(),
    subClient.isOpen ? subClient.close() : Promise.resolve(),
  ]);
}

/** Dùng cho /health/readiness: true khi Redis trả PONG. */
export async function pingRedis(): Promise<boolean> {
  if (!pubClient.isReady) return false;
  return (await pubClient.ping()) === 'PONG';
}
