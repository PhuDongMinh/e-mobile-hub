import type { ClockState } from '@e-mobile-hub/shared/time';
import { onPeerMessage, publishToPeers } from '../redis/peer-bus.js';
import { pubClient } from '../redis/redis.js';
import { systemClock } from './system-clock.js';

/** Kênh peer-bus báo cho các backend khác biết clock vừa đổi. */
export const CLOCK_PEER_CHANNEL = 'clock';

/** Khóa Redis giữ trạng thái clock mới nhất, để backend khởi động sau vẫn chạy cùng tốc độ. */
export const CLOCK_STATE_KEY = 'emh:clock:state';

type ClockSnapshot = Pick<ClockState, 'speed' | 'anchorRealMs' | 'anchorSimMs'>;

function parseSnapshot(raw: unknown): ClockSnapshot | null {
  const s = (raw ?? {}) as Record<string, unknown>;
  const { speed, anchorRealMs, anchorSimMs } = s;
  if (![speed, anchorRealMs, anchorSimMs].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  return { speed: speed as number, anchorRealMs: anchorRealMs as number, anchorSimMs: anchorSimMs as number };
}

/**
 * Áp trạng thái clock của backend khác vào clock của tiến trình này.
 * Thời điểm mô phỏng được tính lại từ anchor vì các backend dùng chung đồng hồ thật của máy chủ.
 * Không phát lại CLOCK_UPDATED: backend gốc đã phát cho mọi client qua Socket.IO Redis adapter.
 * Trả về false nếu dữ liệu không hợp lệ.
 */
export function applyClockSnapshot(raw: unknown, realNowMs: number = Date.now()): boolean {
  const snapshot = parseSnapshot(raw);
  if (!snapshot) return false;
  try {
    const nowMs = snapshot.anchorSimMs + (realNowMs - snapshot.anchorRealMs) * snapshot.speed;
    systemClock.syncFromState({ speed: snapshot.speed, nowMs });
    return true;
  } catch {
    return false;
  }
}

/** Gửi trạng thái clock vừa đổi sang các backend khác và lưu lại trong Redis. */
export function shareClockState(state: ClockState): void {
  const snapshot: ClockSnapshot = {
    speed: state.speed,
    anchorRealMs: state.anchorRealMs,
    anchorSimMs: state.anchorSimMs,
  };
  publishToPeers(CLOCK_PEER_CHANNEL, snapshot);
  if (!pubClient.isReady) return;
  pubClient
    .set(CLOCK_STATE_KEY, JSON.stringify(snapshot))
    .catch((err: Error) => console.error(`[clock] save state failed: ${err.message}`));
}

/**
 * Nhận thay đổi clock từ backend khác, và khi khởi động thì nạp trạng thái đã lưu trong Redis.
 * Chưa kết nối Redis (vd. test gọi createApp trực tiếp) thì clock chạy riêng trong tiến trình như trước.
 */
export function registerClockSync(): () => void {
  let peerApplied = false;
  const offPeer = onPeerMessage(CLOCK_PEER_CHANNEL, (data) => {
    if (applyClockSnapshot(data)) peerApplied = true;
    else console.warn('[clock] dropped malformed clock state from peer');
  });

  if (pubClient.isReady) {
    pubClient
      .get(CLOCK_STATE_KEY)
      .then((raw) => {
        // Thay đổi từ backend khác tới trong lúc chờ GET thì mới hơn bản đã lưu
        if (!raw || peerApplied) return;
        if (!applyClockSnapshot(JSON.parse(raw))) console.warn('[clock] ignored malformed saved clock state');
      })
      .catch((err: Error) => console.error(`[clock] load saved state failed: ${err.message}`));
  }

  return offPeer;
}
