// Sinh catalog.json từ seed của server -> id / code của simulator luôn khớp với Backend.
// Chạy: npm run sync-catalog  (sau mỗi lần sửa server/src/seed/catalog.seed.js)
import { writeFileSync } from "node:fs";
import seed from "../../../server/src/seed/catalog.seed.js";

const OUT = new URL("../catalog.json", import.meta.url);

const catalog = {
  vehicleTypes: seed.vehicle_types.map((t) => ({
    id: t.id,
    name: t.name,
    category: t.category,
    batteryCapacityKwh: t.battery_capacity_kwh,
    maxRangeKm: t.max_range_km,
    compatibleConnectorType: t.compatible_connector_type,
    maxChargingPowerKw: t.max_charging_power_kw,
  })),

  hubs: seed.hubs.map((h) => ({
    id: h.id,
    name: h.name,
    latitude: h.latitude,
    longitude: h.longitude,
    parkingSpaces: seed.parking_spaces
      .filter((p) => p.hub_id === h.id)
      .map((p) => ({
        id: p.id,
        slotNumber: p.slot_number,
        allocationType: p.allocation_type,
        allowedVehicleType: p.allowed_vehicle_type,
      })),
    chargingPoints: seed.charging_points
      .filter((cp) => cp.hub_id === h.id)
      .map((cp) => ({
        id: cp.id,
        code: cp.code,
        maxPowerKw: cp.max_power_kw,
        connectors: seed.charging_connectors
          .filter((c) => c.charging_point_id === cp.id)
          .map((c) => ({
            id: c.id,
            connectorNumber: c.connector_number,
            connectorType: c.connector_type,
            maxOutputPowerKw: c.max_output_power_kw,
            parkingSpaceId: c.parking_space_id,
          })),
      })),
  })),

  vehicles: seed.vehicles.map((v) => ({
    id: v.id,
    code: v.code,
    vehicleTypeId: v.vehicle_type_id,
    currentHubId: v.current_hub_id,
    currentParkingSpaceId: v.current_parking_space_id,
    status: v.status,
    currentBatterySoc: v.current_battery_soc,
    totalDistanceKm: v.total_distance_km,
  })),
};

writeFileSync(OUT, JSON.stringify(catalog, null, 2) + "\n");
const count = (key) => catalog.hubs.reduce((n, h) => n + h[key].length, 0);
console.log(
  `catalog.json: ${catalog.hubs.length} hub, ${catalog.vehicles.length} xe, ${count("parkingSpaces")} ô đỗ, ` +
    `${count("chargingPoints")} trụ sạc, ${catalog.hubs.flatMap((h) => h.chargingPoints).reduce((n, cp) => n + cp.connectors.length, 0)} connector`,
);
