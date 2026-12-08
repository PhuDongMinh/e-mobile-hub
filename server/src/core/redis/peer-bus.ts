import { randomUUID } from 'node:crypto';
import { pubClient, subClient } from '../redis/redis.js';

/** Tiền tố kênh Redis của peer-bus, tách khỏi kênh của Socket.IO adapter. */
const CHANNEL_PREFIX = 'emh:peer:';

/**
 * ID của tiến trình này. Redis giao tin cho cả kết nối đã PUBLISH nó, nên dùng ID để bỏ qua tin của chính mình.
 * Kèm PID và chuỗi ngẫu nhiên vì WORKER_ID có thể trùng khi hai tiến trình quên đặt biến này.
 */
export const INSTANCE_ID = `${process.env.WORKER_ID || 'backend'}:${process.pid}:${randomUUID().slice(0, 8)}`;

interface PeerMessage {
  from: string;
  data: unknown;
}

function parsePeerMessage(raw: string): PeerMessage | null {
  try {
    const msg = JSON.parse(raw) as Partial<PeerMessage>;
    return typeof msg?.from === 'string' ? { from: msg.from, data: msg.data } : null;
  } catch {
    return null;
  }
}

/**
 * Gửi dữ liệu tới mọi backend khác qua Redis Pub/Sub.
 * Chưa kết nối Redis (vd. test gọi trực tiếp) thì không làm gì, như khi chạy một tiến trình.
 */
export function publishToPeers(channel: string, data: unknown): void {
  if (!pubClient.isReady) return;
  const msg: PeerMessage = { from: INSTANCE_ID, data };
  pubClient
    .publish(CHANNEL_PREFIX + channel, JSON.stringify(msg))
    .catch((err: Error) => console.error(`[peer-bus] publish ${channel} failed: ${err.message}`));
}

/** Nhận dữ liệu do backend khác gửi trên `channel`. Trả về hàm hủy đăng ký. */
export function onPeerMessage(channel: string, handler: (data: unknown) => void): () => void {
  if (!subClient.isReady) return () => {};
  const redisChannel = CHANNEL_PREFIX + channel;
  const listener = (raw: string) => {
    const msg = parsePeerMessage(raw);
    if (!msg) {
      console.warn(`[peer-bus] dropped malformed message on ${channel}`);
      return;
    }
    if (msg.from !== INSTANCE_ID) handler(msg.data);
  };
  subClient
    .subscribe(redisChannel, listener)
    .catch((err: Error) => console.error(`[peer-bus] subscribe ${channel} failed: ${err.message}`));
  return () => {
    if (!subClient.isOpen) return;
    subClient
      .unsubscribe(redisChannel, listener)
      .catch((err: Error) => console.error(`[peer-bus] unsubscribe ${channel} failed: ${err.message}`));
  };
}
