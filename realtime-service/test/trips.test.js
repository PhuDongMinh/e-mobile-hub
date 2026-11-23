// @ts-check
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRoute, pointAt } from "../src/route.js";
import { createTripManager, TripError } from "../src/trips.js";
import { parseTripRequest } from "../src/http.js";
import { createOsrmClient, OsrmError } from "../src/osrm.js";

const A = { lat: 10.7721, lng: 106.6592 };
const B = { lat: 10.7821, lng: 106.6592 };

function fakeDb() {
  /** @type {import("../src/db.js").TelemetryRow[]} */
  const rows = [];
  return {
    rows,
    getVehicle: async (/** @type {string} */ id) => (id === "vehicle-1" ? { batterySoc: 80, maxRangeKm: 50, category: "E_BIKE" } : null),
    insertTelemetry: async (/** @type {any[]} */ r) => void rows.push(...r),
    close: async () => {},
  };
}

const request = { id: "trip-1", vehicleId: "vehicle-1", vehicleType: "E_BIKE", input: A, output: B };

test("pointAt interpolates along the route", () => {
  const route = buildRoute([[A.lng, A.lat], [B.lng, B.lat]], 100);
  assert.ok(Math.abs(route.distanceM - 1112) < 5);
  const mid = pointAt(route, route.distanceM / 2);
  assert.ok(Math.abs(mid.lat - 10.7771) < 1e-6);
  assert.deepEqual(pointAt(route, -1), A);
  assert.deepEqual(pointAt(route, 1e9), B);
});

test("trip moves along route, drains battery, then finishes", async () => {
  const db = fakeDb();
  let clock = 0;
  const route = buildRoute([[A.lng, A.lat], [B.lng, B.lat]], 100);
  const trips = createTripManager({ fetchRoute: async () => route, db, speedFactor: 1, now: () => clock });

  await trips.start(request);
  assert.equal(db.rows.length, 1);
  assert.deepEqual([db.rows[0].latitude, db.rows[0].speedKmh, db.rows[0].tripId], [A.lat, 0, "trip-1"]);

  clock = 50_000;
  const half = await trips.tick();
  assert.deepEqual(half, { written: 1, finished: [] });
  const mid = db.rows[1];
  assert.ok(Math.abs(mid.latitude - 10.7771) < 1e-6);
  assert.ok(Math.abs(mid.speedKmh - 40) < 0.5);
  assert.ok(Math.abs(mid.batterySoc - (80 - 0.556 * 2)) < 0.05);

  clock = 120_000;
  const end = await trips.tick();
  assert.deepEqual(end.finished, ["trip-1"]);
  assert.equal(db.rows[2].latitude, B.lat);
  assert.equal(db.rows[2].speedKmh, 0);
  assert.equal(trips.list().length, 0);
});

test("speedFactor makes the trip finish sooner", async () => {
  const db = fakeDb();
  let clock = 0;
  const route = buildRoute([[A.lng, A.lat], [B.lng, B.lat]], 100);
  const trips = createTripManager({ fetchRoute: async () => route, db, speedFactor: 10, now: () => clock });
  await trips.start(request);
  clock = 10_000;
  assert.deepEqual((await trips.tick()).finished, ["trip-1"]);
});

test("start rejects duplicates and unknown vehicles", async () => {
  const route = buildRoute([[A.lng, A.lat], [B.lng, B.lat]], 100);
  const trips = createTripManager({ fetchRoute: async () => route, db: fakeDb(), speedFactor: 1 });
  await trips.start(request);
  await assert.rejects(trips.start(request), (e) => e instanceof TripError && e.status === 409);
  await assert.rejects(trips.start({ ...request, id: "t2", vehicleId: "nope" }), (e) => e instanceof TripError && e.status === 404);
});

test("parseTripRequest validates the body", () => {
  assert.equal(parseTripRequest(request).ok, true);
  assert.equal(parseTripRequest({ ...request, vehicleType: "CAR" }).ok, false);
  assert.equal(parseTripRequest({ ...request, input: { lat: 200, lng: 0 } }).ok, false);
  assert.equal(parseTripRequest({ ...request, id: "" }).ok, false);
});

test("osrm client sends lng,lat and parses geojson", async () => {
  /** @type {string[]} */
  const urls = [];
  const fetchImpl = /** @type {typeof fetch} */ (async (url) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ code: "Ok", routes: [{ duration: 100, geometry: { coordinates: [[A.lng, A.lat], [B.lng, B.lat]] } }] }));
  });
  const fetchRoute = createOsrmClient({ baseUrl: "http://osrm", minGapMs: 1, fetchImpl });
  const route = await fetchRoute(A, B);
  assert.equal(urls[0], `http://osrm/route/v1/driving/${A.lng},${A.lat};${B.lng},${B.lat}?overview=full&geometries=geojson`);
  assert.equal(route.durationS, 100);
  assert.deepEqual(route.points[1], B);
});

test("osrm client surfaces NoRoute as OsrmError", async () => {
  const fetchImpl = /** @type {typeof fetch} */ (async () => new Response(JSON.stringify({ code: "NoRoute", message: "Impossible route" }), { status: 400 }));
  const fetchRoute = createOsrmClient({ baseUrl: "http://osrm", minGapMs: 1, fetchImpl });
  await assert.rejects(fetchRoute(A, B), OsrmError);
});
