import { indexWorld, hubIdOfVehicle, vehiclesByConnector } from "../../core/world.js";
import { vehicleActivity } from "../../core/model/index.js";
import { connectorStatus } from "./status.js";

const SCHEMA_VERSION = 1;
const MODE = "LIVE";

const FAULT_CODE = {
  VEHICLE: "VEHICLE_ERROR",
  PARKING_SPACE: "PARKING_SENSOR_ERROR",
  CHARGING_POINT: "CHARGING_POINT_ERROR",
  CONNECTOR: "CONNECTOR_ERROR",
};

const MOTION = { CHARGING: "CHARGING", RIDING: "RIDING", RELOCATING: "RELOCATING", PARKED: "PARKED", FAULT: "PARKED" };

const round1 = (x) => Math.round(x * 10) / 10;
const round3 = (x) => Math.round(x * 1000) / 1000;

/**
 * World -> events theo khuôn azure/sample-input.json (schemaVersion 1), input của ASA job.
 * Có trạng thái: nhớ sequence theo sourceId và cờ fault của tick trước để phát device.fault theo cạnh.
 * @param {{ runId: string, minutesPerTick: number }} options
 */
export function createEventMapper({ runId, minutesPerTick }) {
  const sequences = new Map();
  const lastFault = new Map();
  const hoursPerTick = minutesPerTick / 60;

  /**
   * @param {import("../../core/model/index.js").World} world
   * @param {{ observedAt: string }} meta
   */
  return function toEvents(world, { observedAt }) {
    const index = indexWorld(world);
    const pluggedVehicles = vehiclesByConnector(world);
    const hubCode = (hubId) => index.hubs.get(hubId)?.code ?? hubId;
    const events = [];

    const emit = (sourceId, eventType, data) => {
      const sequence = (sequences.get(sourceId) ?? 0) + 1;
      sequences.set(sourceId, sequence);
      events.push({
        schemaVersion: SCHEMA_VERSION,
        eventId: `${runId}:${sourceId}:${sequence}`,
        runId,
        mode: MODE,
        sourceId,
        eventType,
        sequence,
        observedAt,
        data,
      });
    };

    const emitFaultEdge = (sourceId, resourceType, resourceId, hubId, fault) => {
      const key = `${resourceType}:${resourceId}`;
      const wasFault = lastFault.get(key) ?? false;
      lastFault.set(key, fault);
      if (wasFault === fault) return;
      emit(sourceId, "device.fault", {
        resourceType,
        resourceId,
        hubId,
        faultCode: fault ? FAULT_CODE[resourceType] : null,
        detectedAt: observedAt,
        recovered: !fault,
      });
    };

    for (const hub of world.hubs) {
      const spaces = world.parkingSpaces.filter((p) => p.hubId === hub.id);
      const spaceIds = new Set(spaces.map((p) => p.id));
      const detectedVehicleIds = world.vehicles
        .filter((v) => !v.retired && spaceIds.has(v.sensors.dockedSpaceId))
        .map((v) => v.id);
      emit(`hub:${hub.code}`, "hub.observed", {
        hubId: hub.id,
        online: true,
        detectedVehicleIds,
        vehicleCountDetected: detectedVehicleIds.length,
        occupiedParkingCount: spaces.filter((p) => p.sensors.occupied).length,
      });
    }

    for (const v of world.vehicles) {
      if (v.retired) continue;
      const s = v.sensors;
      const sourceId = `vehicle:${v.code}`;
      const hubId = hubIdOfVehicle(index, v);
      emit(sourceId, "vehicle.observed", {
        vehicleId: v.id,
        position: { latitude: s.position.lat, longitude: s.position.lng },
        speedKmh: round1(s.speedKmh),
        batteryPercent: s.batteryPercent,
        isCharging: s.pluggedConnectorId != null,
        motion: MOTION[vehicleActivity(v)],
        observedHubId: hubId,
        tripId: null,
        health: s.fault ? "FAULT" : "OK",
      });
      emitFaultEdge(sourceId, "VEHICLE", v.id, hubId, s.fault);
    }

    for (const p of world.parkingSpaces) {
      const sourceId = `parking:${hubCode(p.hubId)}/${p.slotCode}`;
      emit(sourceId, "parking.observed", {
        parkingSpaceId: p.id,
        hubId: p.hubId,
        occupancy: p.sensors.occupied ? "OCCUPIED" : "FREE",
        health: p.sensors.fault ? "FAULT" : "OK",
      });
      emitFaultEdge(sourceId, "PARKING_SPACE", p.id, p.hubId, p.sensors.fault);
    }

    for (const cp of world.chargingPoints) {
      if (!cp.sensors.online) continue;
      const sourceId = `chargingpoint:${hubCode(cp.hubId)}/${cp.code}`;
      emit(sourceId, "chargingpoint.heartbeat", {
        chargingPointId: cp.id,
        hubId: cp.hubId,
        state: cp.sensors.fault ? "FAULTED" : "OPERATIONAL",
      });
      emitFaultEdge(sourceId, "CHARGING_POINT", cp.id, cp.hubId, cp.sensors.fault);
    }

    for (const c of world.connectors) {
      const point = index.chargingPoints.get(c.chargingPointId);
      if (!point.sensors.online) continue;
      const sourceId = `connector:${hubCode(point.hubId)}/${point.code}#${c.number}`;
      const vehicle = pluggedVehicles.get(c.id) ?? null;
      const powerKw = chargingPowerKw(c, vehicle, index);
      emit(sourceId, "connector.observed", {
        connectorId: c.id,
        chargingPointId: c.chargingPointId,
        hubId: point.hubId,
        state: connectorStatus(c),
        vehicleId: vehicle?.id ?? null,
        powerKw,
      });
      if (vehicle && powerKw > 0) {
        emit(sourceId, "charging.progress", {
          connectorId: c.id,
          hubId: point.hubId,
          vehicleId: vehicle.id,
          batteryPercent: vehicle.sensors.batteryPercent,
          powerKw,
          energyKwh: round3(powerKw * hoursPerTick),
        });
      }
      emitFaultEdge(sourceId, "CONNECTOR", c.id, point.hubId, c.sensors.fault);
    }

    return events;
  };
}

function chargingPowerKw(connector, vehicle, index) {
  if (!connector.sensors.powerFlowing) return 0;
  if (!vehicle) return connector.maxOutputKw;
  const type = index.vehicleTypes.get(vehicle.vehicleTypeId);
  return Math.min(type.maxChargeKw, connector.maxOutputKw);
}
