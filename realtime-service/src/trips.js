// @ts-check
import { pointAt } from "./route.js";

/**
 * @typedef {import("./route.js").LatLng} LatLng
 * @typedef {import("./route.js").Route} Route
 * @typedef {import("./osrm.js").FetchRoute} FetchRoute
 * @typedef {import("./db.js").Db} Db
 * @typedef {import("./db.js").TelemetryRow} TelemetryRow
 *
 * @typedef {object} TripRequest
 * @property {string} id
 * @property {string} vehicleId
 * @property {string} vehicleType
 * @property {LatLng} input
 * @property {LatLng} output
 *
 * @typedef {object} ActiveTrip
 * @property {TripRequest} request
 * @property {Route} route
 * @property {number} startedAt
 * @property {number} startSoc
 * @property {number} socPerMeter
 * @property {number} lastTraveledM
 * @property {number} lastSimS
 * @property {LatLng} position
 * @property {number} speedKmh
 * @property {number} batterySoc
 */

export class TripError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   */
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * @param {object} deps
 * @param {FetchRoute} deps.fetchRoute
 * @param {Db} deps.db
 * @param {number} deps.speedFactor
 * @param {() => number} [deps.now]
 */
export function createTripManager({ fetchRoute, db, speedFactor, now = Date.now }) {
  /** @type {Map<string, ActiveTrip>} */
  const active = new Map();
  /** @type {Set<string>} */
  const pending = new Set();

  /**
   * @param {ActiveTrip} trip
   * @param {number} at
   * @returns {TelemetryRow}
   */
  function rowOf(trip, at) {
    return {
      vehicleId: trip.request.vehicleId,
      tripId: trip.request.id,
      timestamp: new Date(at),
      latitude: trip.position.lat,
      longitude: trip.position.lng,
      speedKmh: trip.speedKmh,
      batterySoc: trip.batterySoc,
    };
  }

  /**
   * @param {ActiveTrip} trip
   */
  function summary(trip) {
    return {
      id: trip.request.id,
      vehicleId: trip.request.vehicleId,
      vehicleType: trip.request.vehicleType,
      distanceM: Math.round(trip.route.distanceM),
      durationS: Math.round(trip.route.durationS),
      progress: trip.route.distanceM === 0 ? 1 : Math.min(1, trip.lastTraveledM / trip.route.distanceM),
      position: trip.position,
      speedKmh: trip.speedKmh,
      batterySoc: trip.batterySoc,
    };
  }

  return {
    /**
     * @param {TripRequest} request
     */
    async start(request) {
      if (active.has(request.id) || pending.has(request.id)) {
        throw new TripError(409, `trip ${request.id} is already running`);
      }
      pending.add(request.id);
      try {
        const vehicle = await db.getVehicle(request.vehicleId);
        if (!vehicle) throw new TripError(404, `vehicle ${request.vehicleId} not found`);
        const route = await fetchRoute(request.input, request.output);
        const startedAt = now();
        /** @type {ActiveTrip} */
        const trip = {
          request,
          route,
          startedAt,
          startSoc: vehicle.batterySoc,
          socPerMeter: vehicle.maxRangeKm > 0 ? 100 / (vehicle.maxRangeKm * 1000) : 0,
          lastTraveledM: 0,
          lastSimS: 0,
          position: pointAt(route, 0),
          speedKmh: 0,
          batterySoc: vehicle.batterySoc,
        };
        await db.insertTelemetry([rowOf(trip, startedAt)]);
        active.set(request.id, trip);
        return summary(trip);
      } finally {
        pending.delete(request.id);
      }
    },

    /**
     * @returns {Promise<{ written: number, finished: string[] }>}
     */
    async tick() {
      const at = now();
      /** @type {TelemetryRow[]} */
      const rows = [];
      /** @type {string[]} */
      const finished = [];
      for (const trip of active.values()) {
        const { route } = trip;
        const simS = ((at - trip.startedAt) / 1000) * speedFactor;
        const fraction = route.durationS > 0 ? Math.min(1, simS / route.durationS) : 1;
        const traveledM = fraction * route.distanceM;
        const dt = simS - trip.lastSimS;
        trip.speedKmh = fraction >= 1 || dt <= 0 ? 0 : Math.round(((traveledM - trip.lastTraveledM) / dt) * 3.6 * 10) / 10;
        trip.position = pointAt(route, traveledM);
        trip.batterySoc = Math.max(0, Math.round((trip.startSoc - traveledM * trip.socPerMeter) * 100) / 100);
        trip.lastTraveledM = traveledM;
        trip.lastSimS = simS;
        rows.push(rowOf(trip, at));
        if (fraction >= 1) finished.push(trip.request.id);
      }
      await db.insertTelemetry(rows);
      for (const id of finished) active.delete(id);
      return { written: rows.length, finished };
    },

    list: () => [...active.values()].map(summary),
  };
}
