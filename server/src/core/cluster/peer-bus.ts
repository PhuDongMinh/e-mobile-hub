import cluster from 'node:cluster';

/** Đánh dấu tin nhắn của peer-bus để không lẫn với tin nhắn IPC của thư viện khác (vd. socket.io cluster-adapter). */
const PEER_TAG = '__emhPeer';

interface PeerMessage {
  [PEER_TAG]: true;
  channel: string;
  data: unknown;
}

function isPeerMessage(msg: unknown): msg is PeerMessage {
  return typeof msg === 'object' && msg !== null && (msg as Record<string, unknown>)[PEER_TAG] === true;
}

/**
 * Gửi dữ liệu tới tất cả worker khác trong cluster (đi qua primary).
 * Khi chạy một process (`npm start`) thì không làm gì.
 */
export function publishToPeers(channel: string, data: unknown): void {
  if (!cluster.isWorker || typeof process.send !== 'function') return;
  const msg: PeerMessage = { [PEER_TAG]: true, channel, data };
  process.send(msg);
}

/** Nhận dữ liệu do worker khác gửi trên `channel`. Trả về hàm hủy đăng ký. */
export function onPeerMessage(channel: string, handler: (data: unknown) => void): () => void {
  if (!cluster.isWorker) return () => {};
  const listener = (msg: unknown) => {
    if (isPeerMessage(msg) && msg.channel === channel) handler(msg.data);
  };
  process.on('message', listener);
  return () => {
    process.off('message', listener);
  };
}

/** Chạy ở primary: chuyển tin nhắn peer-bus của một worker tới mọi worker còn lại. */
export function setupPeerRelay(): void {
  if (!cluster.isPrimary) return;
  cluster.on('message', (sender, msg) => {
    if (!isPeerMessage(msg)) return;
    for (const worker of Object.values(cluster.workers ?? {})) {
      if (worker && worker.id !== sender.id && worker.isConnected()) worker.send(msg);
    }
  });
}
