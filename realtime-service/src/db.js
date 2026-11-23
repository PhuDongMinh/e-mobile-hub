// @ts-check
import { randomUUID } from "node:crypto";
import pg from "pg";

/**
 * @typedef {object} VehicleInfo
 * @property {number} batterySoc
 * @property {number} maxRangeKm
 * @property {string} category
 *
 * @typedef {object} TelemetryRow
 * @property {string} vehicleId
 * @property {string} tripId
 * @property {Date} timestamp
 * @property {number} latitude
 * @property {number} longitude
 * @property {number} speedKmh
 * @property {number} batterySoc
 *
 * @typedef {object} Db
 * @property {(vehicleId: string) => Promise<VehicleInfo | null>} getVehicle
 * @property {(rows: TelemetryRow[]) => Promise<void>} insertTelemetry
 * @property {() => Promise<void>} close
 */

/**
 * @param {string} connectionString
 * @returns {Db}
 */
export function createDb(connectionString) {
  const pool = new pg.Pool({ connectionString });

  return {
    async getVehicle(vehicleId) {
      const { rows } = await pool.query(
        `SELECT v.current_battery_soc, vt.max_range_km, vt.category
           FROM vehicles v JOIN vehicle_types vt ON vt.id = v.vehicle_type_id
          WHERE v.id = $1`,
        [vehicleId],
      );
      if (!rows.length) return null;
      return {
        batterySoc: Number(rows[0].current_battery_soc),
        maxRangeKm: Number(rows[0].max_range_km),
        category: rows[0].category,
      };
    },

    async insertTelemetry(rows) {
      if (!rows.length) return;
      const values = [];
      const tuples = rows.map((r, i) => {
        values.push(randomUUID(), r.vehicleId, r.tripId, r.timestamp, r.latitude, r.longitude, r.speedKmh, r.batterySoc);
        const b = i * 8;
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, false)`;
      });
      await pool.query(
        `INSERT INTO vehicle_telemetry_logs
           (id, vehicle_id, trip_id, timestamp, latitude, longitude, speed_kmh, current_battery_soc, is_charging)
         VALUES ${tuples.join(", ")}`,
        values,
      );
    },

    close: () => pool.end(),
  };
}
