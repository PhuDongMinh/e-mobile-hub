/** @param {import("./model/index.js").World} world */
export function indexWorld(world) {
  const byId = (rows) => new Map(rows.map((r) => [r.id, r]));
  return {
    hubs: byId(world.hubs),
    vehicleTypes: byId(world.vehicleTypes),
    parkingSpaces: byId(world.parkingSpaces),
    chargingPoints: byId(world.chargingPoints),
    connectors: byId(world.connectors),
  };
}

export const hubIdOfConnector = (index, connector) => index.chargingPoints.get(connector.chargingPointId)?.hubId ?? null;

export const hubIdOfVehicle = (index, vehicle) => index.parkingSpaces.get(vehicle.sensors.dockedSpaceId)?.hubId ?? null;

export const vehiclesByConnector = (world) =>
  new Map(world.vehicles.filter((v) => v.sensors.pluggedConnectorId).map((v) => [v.sensors.pluggedConnectorId, v]));

export const dockedSpaceIds = (world) =>
  new Set(world.vehicles.map((v) => v.sensors.dockedSpaceId).filter(Boolean));

export const relocationTargetIds = (world) =>
  new Set(world.vehicles.map((v) => v.sensors.relocateTargetSpaceId).filter(Boolean));
