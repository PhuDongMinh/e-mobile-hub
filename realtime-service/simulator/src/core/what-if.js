import { updateAll } from "./rules/index.js";
import { RULES } from "./rules/params.js";
import { vehicleActivity, connectorActivity, chargingPointActivity, parkingSpaceActivity } from "./model/index.js";

export function simulate(world, { hours, minutesPerTick, random }) {
  const copy = structuredClone(world);
  const ticksPerHour = 60 / minutesPerTick;
  const hourly = [];

  for (let t = 1; t <= hours * ticksPerHour; t++) {
    updateAll(copy, { random, minutesPerTick });
    if (t % ticksPerHour === 0) hourly.push({ hour: t / ticksPerHour, ...summarize(copy) });
  }
  return { hourly, summary: summarize(copy) };
}

const countBy = (rows, keyOf) => {
  const counts = {};
  for (const row of rows) counts[keyOf(row)] = (counts[keyOf(row)] ?? 0) + 1;
  return counts;
};

export function summarize(world) {
  const batteries = world.vehicles.map((v) => v.sensors.batteryPercent);
  const avg = batteries.length ? batteries.reduce((a, b) => a + b, 0) / batteries.length : null;

  return {
    vehicles: countBy(world.vehicles, vehicleActivity),
    connectors: countBy(world.connectors, connectorActivity),
    chargingPoints: countBy(world.chargingPoints, chargingPointActivity),
    parkingSpaces: countBy(world.parkingSpaces, parkingSpaceActivity),
    avgBattery: avg == null ? null : Math.round(avg * 100) / 100,
    minBattery: batteries.length ? Math.min(...batteries) : null,
    lowBatteryVehicles: batteries.filter((b) => b < RULES.vehicle.lowBatteryPercent).length,
  };
}
