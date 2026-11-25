import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { OsrmError } from './osrm.client.ts';
import { DuplicateTripError, type StartTripInput, type VehicleSimulator } from './simulator.ts';

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let raw = '';
  for await (const chunk of req) raw += String(chunk);
  return raw ? JSON.parse(raw) : null;
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPoint = (v: unknown): boolean => {
  const p = v as { lat?: unknown; lng?: unknown } | null;
  return !!p && isNum(p.lat) && isNum(p.lng);
};

/** Trả về input hợp lệ, hoặc chuỗi mô tả lỗi. */
export function parseStartTrip(body: unknown): StartTripInput | string {
  const b = (body ?? {}) as Record<string, unknown>;
  for (const key of ['tripId', 'vehicleId', 'startHubId', 'endHubId']) {
    if (!isText(b[key])) return `${key} must be a non-empty string`;
  }
  if (!isPoint(b.from)) return 'from must be { lat, lng }';
  if (!isPoint(b.to)) return 'to must be { lat, lng }';
  if (!isNum(b.batterySoc)) return 'batterySoc must be a number';
  if (!isNum(b.maxRangeKm)) return 'maxRangeKm must be a number';
  return b as unknown as StartTripInput;
}

/**
 * - GET  /health
 * - GET  /trips   các xe đang chạy
 * - POST /trips   backend báo xe đã được lấy (picked up), bắt đầu phát dữ liệu vị trí
 */
export function createIotServer(simulator: VehicleSimulator): Server {
  return createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    try {
      if (req.method === 'GET' && path === '/health') {
        send(res, 200, { ok: true, activeTrips: simulator.list().length });
        return;
      }
      if (req.method === 'GET' && path === '/trips') {
        send(res, 200, { data: simulator.list() });
        return;
      }
      if (req.method === 'POST' && path === '/trips') {
        const input = parseStartTrip(await readJson(req));
        if (typeof input === 'string') {
          send(res, 400, { error: input });
          return;
        }
        const trip = await simulator.start(input);
        console.log(`[iot] trip ${trip.tripId} picked up: ${trip.distanceM} m, ${trip.durationS} s`);
        send(res, 201, { data: trip });
        return;
      }
      send(res, 404, { error: 'not found' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof SyntaxError) send(res, 400, { error: 'invalid JSON' });
      else if (err instanceof DuplicateTripError) send(res, 409, { error: message });
      else if (err instanceof OsrmError) send(res, 502, { error: message });
      else {
        console.error(`[iot] ${req.method} ${path} failed: ${message}`);
        send(res, 500, { error: message });
      }
    }
  });
}
