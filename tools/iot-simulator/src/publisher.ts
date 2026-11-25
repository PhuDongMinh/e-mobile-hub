import type { Publish } from './events.ts';

interface HttpPublisherOptions {
  /** Endpoint nhận event của fake-azure, ví dụ http://localhost:7080/events. */
  url: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** Gửi lô event lên fake-azure qua HTTP, giống thiết bị IoT gửi lên IoT Hub. */
export function createHttpPublisher({ url, timeoutMs = 5000, fetchImpl = fetch }: HttpPublisherOptions): Publish {
  return async (events) => {
    let res: Response;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new Error(`fake-azure unreachable at ${url}: ${err instanceof Error ? err.message : err}`);
    }
    if (!res.ok) throw new Error(`fake-azure rejected events: HTTP ${res.status}`);
  };
}
