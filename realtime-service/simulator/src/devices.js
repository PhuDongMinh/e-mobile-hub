import { readFileSync } from "node:fs";

const CATALOG_PATH = new URL("../catalog.json", import.meta.url); // không phụ thuộc thư mục đang đứng

// Đọc catalog.json -> { hubs: Map(hubId -> { code, lat, lng }), devices: [...] }
// Mỗi device mang đủ field mà rules.js cần.
export function loadCatalog(catalog = JSON.parse(readFileSync(CATALOG_PATH, "utf8"))) {
  const hubs = new Map();
  const devices = [];
  const vehicleTypes = new Map(catalog.vehicleTypes.map((t) => [t.id, t]));

  for (const hub of catalog.hubs) {
    hubs.set(hub.id, { code: hub.name, lat: hub.latitude, lng: hub.longitude });

    for (const p of hub.parkingSpaces) {
      devices.push({
        type: "parking_space", id: p.id, code: p.slotNumber, hubId: hub.id, status: "AVAILABLE",
        allocationType: p.allocationType, allowedVehicleType: p.allowedVehicleType,
      });
    }
    for (const cp of hub.chargingPoints) {
      devices.push({ type: "charging_point", id: cp.id, code: cp.code, hubId: hub.id, status: "OPERATIONAL" });
      for (const c of cp.connectors) {
        devices.push({
          type: "connector", id: c.id, code: `${cp.code}#${c.connectorNumber}`, hubId: hub.id, status: "AVAILABLE",
          chargingPointId: cp.id, connectorType: c.connectorType, maxOutputPowerKw: c.maxOutputPowerKw,
          parkingSpaceId: c.parkingSpaceId ?? null, vehicleId: null,
        });
      }
    }
  }

  for (const v of catalog.vehicles) {
    const vt = vehicleTypes.get(v.vehicleTypeId);
    const hub = hubs.get(v.currentHubId);
    devices.push({
      type: "vehicle", id: v.id, code: v.code, hubId: v.currentHubId ?? null,
      parkingSpaceId: v.currentParkingSpaceId ?? null, connectorId: null,
      // Simulator chỉ giả lập AVAILABLE / IN_USE / CHARGING
      status: v.status === "IN_USE" ? "IN_USE" : "AVAILABLE",
      battery: v.currentBatterySoc, totalDistanceKm: v.totalDistanceKm ?? 0, speedKmh: 0,
      lat: hub?.lat ?? null, lng: hub?.lng ?? null,
      category: vt.category, connectorType: vt.compatibleConnectorType, batteryCapacityKwh: vt.batteryCapacityKwh,
      maxRangeKm: vt.maxRangeKm, maxChargingPowerKw: vt.maxChargingPowerKw,
    });
  }

  // Ô đỗ đang có xe hệ thống thì OCCUPIED ngay từ đầu
  for (const p of devices) {
    if (p.type === "parking_space" && devices.some((v) => v.type === "vehicle" && v.parkingSpaceId === p.id)) {
      p.status = "OCCUPIED";
    }
  }
  return { hubs, devices };
}
