// @ts-check
import { createServer } from "node:http";
import { OsrmError } from "./osrm.js";
import { TripError } from "./trips.js";

/**
 * @typedef {import("./trips.js").TripRequest} TripRequest
 * @typedef {ReturnType<typeof import("./trips.js").createTripManager>} TripManager
 */

const VEHICLE_TYPES = ["E_BIKE", "E_MOPED", "E_MOTORCYCLE"];
const MAX_BODY_BYTES = 64 * 1024;

/**
 * @param {unknown} value
 * @returns {value is { lat: number, lng: number }}
 */
function isLatLng(value) {
  if (!value || typeof value !== "object") return false;
  const { lat, lng } = /** @type {any} */ (value);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/**
 * @param {any} body
 * @returns {{ ok: true, value: TripRequest } | { ok: false, error: string }}
 */
export function parseTripRequest(body) {
  if (!body || typeof body !== "object") return { ok: false, error: "body must be a JSON object" };
  const { id, vehicleId, vehicleType, input, output } = body;
  if (typeof id !== "string" || !id) return { ok: false, error: "id is required" };
  if (typeof vehicleId !== "string" || !vehicleId) return { ok: false, error: "vehicleId is required" };
  if (!VEHICLE_TYPES.includes(vehicleType)) return { ok: false, error: `vehicleType must be one of ${VEHICLE_TYPES.join(", ")}` };
  if (!isLatLng(input)) return { ok: false, error: "input must be { lat, lng }" };
  if (!isLatLng(output)) return { ok: false, error: "output must be { lat, lng }" };
  return {
    ok: true,
    value: { id, vehicleId, vehicleType, input: { lat: input.lat, lng: input.lng }, output: { lat: output.lat, lng: output.lng } },
  };
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @returns {Promise<unknown>}
 */
async function readJson(req) {
  let size = 0;
  /** @type {Buffer[]} */
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new TripError(413, "body too large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new TripError(400, "body is not valid JSON");
  }
}

/**
 * @param {import("node:http").ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 */
function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

/**
 * @param {TripManager} trips
 */
export function createHttpServer(trips) {
  return createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    try {
      if (req.method === "GET" && path === "/health") return send(res, 200, { ok: true, activeTrips: trips.list().length });
      if (req.method === "GET" && path === "/trips") return send(res, 200, trips.list());
      if (req.method === "POST" && path === "/trips") {
        const parsed = parseTripRequest(await readJson(req));
        if (!parsed.ok) return send(res, 400, { error: parsed.error });
        return send(res, 201, await trips.start(parsed.value));
      }
      return send(res, 404, { error: "not found" });
    } catch (err) {
      if (err instanceof TripError) return send(res, err.status, { error: err.message });
      if (err instanceof OsrmError) return send(res, 502, { error: err.message });
      console.error(err);
      return send(res, 500, { error: "internal error" });
    }
  });
}
