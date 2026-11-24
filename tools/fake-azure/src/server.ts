import { createServer, type Server, type ServerResponse } from 'node:http';
import type { Forwarder } from './forwarder.ts';

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

/**
 * - GET  /health   số event đã nhận / đã chuyển / bị bỏ
 * - POST /events   thiết bị IoT gửi { events: [...] }; trả 202 ngay, chuyển tiếp sang backend ở nền
 */
export function createFakeAzureServer(forwarder: Forwarder): Server {
  return createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;

    if (req.method === 'GET' && path === '/health') {
      send(res, 200, { ok: true, ...forwarder.stats() });
      return;
    }

    if (req.method === 'POST' && path === '/events') {
      let raw = '';
      for await (const chunk of req) raw += String(chunk);
      let events: unknown;
      try {
        events = (JSON.parse(raw) as { events?: unknown } | null)?.events;
      } catch {
        send(res, 400, { error: 'invalid JSON' });
        return;
      }
      if (!Array.isArray(events)) {
        send(res, 400, { error: 'body must be { events: [...] }' });
        return;
      }
      if (events.length) forwarder.enqueue(events);
      send(res, 202, { accepted: events.length });
      return;
    }

    send(res, 404, { error: 'not found' });
  });
}
