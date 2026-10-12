import { indexWorld, hubIdOfVehicle } from "../../core/world.js";
import { vehicleStatus, connectorStatus, chargingPointStatus, parkingSpaceStatus } from "./status.js";

const VEHICLE_TYPE_NAME = { E_BIKE: "E-Bike", E_MOTORCYCLE: "E-Motorcycle", E_CAR: "E-Car" };
const ALLOCATION_TYPE = { shared: "SHARED_ONLY", private: "PRIVATE_ONLY", flexible: "FLEXIBLE" };

/**
 * @param {import("../../core/model/index.js").World} world
 * @param {{ createdAt: Date, updatedAt: Date }} times  simulator không lưu timestamp -> truyền vào
 */
export function toBackendState(world, { createdAt, updatedAt }) {
  const index = indexWorld(world);
  const stamps = { createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString() };
  const slotsPerHub = countBy(world.parkingSpaces, (p) => p.hubId);

  return {
    hubs: world.hubs.map((h) => ({
      id: h.id,
      name: h.code,
      latitude: h.location.lat,
      longitude: h.location.lng,
      address: null,
      totalParkingCapacity: slotsPerHub.get(h.id) ?? 0,
      status: "ACTIVE",
      ...stamps,
    })),

    vehicleTypes: world.vehicleTypes.map((t) => ({
      id: t.id,
      name: VEHICLE_TYPE_NAME[t.kind] ?? t.kind,
      category: t.kind,
      batteryCapacityKwh: t.batteryKwh,
      maxRangeKm: t.rangeKm,
      compatibleConnectorType: t.plugType,
      maxChargingPowerKw: t.maxChargeKw,
      ...stamps,
    })),

    vehicles: world.vehicles.map((v) => ({
      id: v.id,
      vehicleTypeId: v.vehicleTypeId,
      code: v.code,
      plateNumber: null,
      currentHubId: hubIdOfVehicle(index, v),
      currentParkingSpaceId: v.sensors.dockedSpaceId,
      status: vehicleStatus(v),
      currentBatterySoc: v.sensors.batteryPercent,
      totalDistanceKm: v.sensors.odometerKm,
      ...stamps,
    })),

    parkingSpaces: world.parkingSpaces.map((p) => ({
      id: p.id,
      hubId: p.hubId,
      slotNumber: p.slotCode,
      allocationType: ALLOCATION_TYPE[p.usage],
      allowedVehicleType: p.allowedKind,
      status: parkingSpaceStatus(p),
      ...stamps,
    })),

    chargingPoints: world.chargingPoints.map((cp) => ({
      id: cp.id,
      hubId: cp.hubId,
      code: cp.code,
      model: null,
      maxPowerKw: cp.maxPowerKw,
      status: chargingPointStatus(cp),
      ...stamps,
    })),

    chargingConnectors: world.connectors.map((c) => ({
      id: c.id,
      chargingPointId: c.chargingPointId,
      parkingSpaceId: c.parkingSpaceId,
      connectorNumber: c.number,
      connectorType: c.plugType,
      maxOutputPowerKw: c.maxOutputKw,
      status: connectorStatus(c),
      ...stamps,
    })),

    vehicleTelemetryLogs: world.vehicles.map((v) => ({
      id: `${v.id}:latest`,
      vehicleId: v.id,
      tripId: null,
      timestamp: stamps.updatedAt,
      latitude: v.sensors.position.lat,
      longitude: v.sensors.position.lng,
      speedKmh: v.sensors.speedKmh,
      currentBatterySoc: v.sensors.batteryPercent,
      isCharging: v.sensors.pluggedConnectorId != null,
    })),
  };
}

function countBy(rows, keyOf) {
  const counts = new Map();
  for (const row of rows) counts.set(keyOf(row), (counts.get(keyOf(row)) ?? 0) + 1);
  return counts;
}
