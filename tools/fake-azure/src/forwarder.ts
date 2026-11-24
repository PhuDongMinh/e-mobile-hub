export interface ForwarderOptions {
  /** Endpoint ingest của backend, ví dụ http://localhost:4000/api/v1/tracking/ingest. */
  targetUrl: string;
  /** Gửi trong header `x-ingest-key` để backend biết lô dữ liệu đến từ trung gian tin cậy. */
  ingestKey: string;
  retries?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
  /** Số lô tối đa được giữ khi backend chậm/tắt; vượt quá thì bỏ lô cũ nhất. */
  maxQueue?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export interface ForwarderStats {
  received: number;
  forwarded: number;
  dropped: number;
  queued: number;
}

export interface Forwarder {
  enqueue(events: unknown[]): void;
  stats(): ForwarderStats;
  /** Chờ tới khi hàng đợi hiện tại gửi xong (dùng cho test và khi tắt). */
  drain(): Promise<void>;
}

/**
 * Chuyển tiếp nguyên vẹn từng lô event sang backend, lần lượt theo thứ tự nhận
 * (như một partition của Event Hub), có retry khi backend lỗi.
 */
export function createForwarder({
  targetUrl,
  ingestKey,
  retries = 3,
  retryDelayMs = 1000,
  timeoutMs = 5000,
  maxQueue = 1000,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: ForwarderOptions): Forwarder {
  const queue: unknown[][] = [];
  const counters = { received: 0, forwarded: 0, dropped: 0 };
  let running: Promise<void> | null = null;

  async function send(events: unknown[]): Promise<void> {
    const res = await fetchImpl(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-ingest-key': ingestKey },
      body: JSON.stringify({ events }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`backend HTTP ${res.status}`);
  }

  async function deliver(events: unknown[]): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        await send(events);
        counters.forwarded += events.length;
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (attempt >= retries) {
          counters.dropped += events.length;
          console.error(`[fake-azure] dropped ${events.length} events after ${attempt + 1} attempts: ${message}`);
          return;
        }
        await sleep(retryDelayMs * (attempt + 1));
      }
    }
  }

  async function pump(): Promise<void> {
    while (queue.length) await deliver(queue.shift()!);
    running = null;
  }

  return {
    enqueue(events) {
      counters.received += events.length;
      queue.push(events);
      while (queue.length > maxQueue) counters.dropped += queue.shift()!.length;
      running ??= pump();
    },
    stats: () => ({ ...counters, queued: queue.reduce((n, batch) => n + batch.length, 0) }),
    drain: async () => {
      while (running) await running;
    },
  };
}
