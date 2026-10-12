import { indexWorld, vehiclesByConnector, dockedSpaceIds, relocationTargetIds } from "../world.js";
import { updateChargingPoint } from "./charging-point.js";
import { updateConnector } from "./connector.js";
import { updateVehicle } from "./vehicle.js";
import { updateParkingSpace } from "./parking.js";

/**
 * @param {import("../model/index.js").World} world
 * @param {{ random: () => number, minutesPerTick: number }} options
 */
export function updateAll(world, { random, minutesPerTick }) {
  const ctx = {
    world,
    random,
    hoursPerTick: minutesPerTick / 60,
    index: indexWorld(world),
    pluggedVehicles: vehiclesByConnector(world),
    docked: dockedSpaceIds(world),
    reserved: relocationTargetIds(world),
  };

  for (const point of world.chargingPoints) updateChargingPoint(point, ctx);
  for (const connector of world.connectors) updateConnector(connector, ctx);
  for (const vehicle of world.vehicles) updateVehicle(vehicle, ctx);
  for (const space of world.parkingSpaces) updateParkingSpace(space, ctx);
}
