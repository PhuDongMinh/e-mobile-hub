import { chance, pick, between } from "../random.js";
import { round2, round6, distanceKm } from "../math.js";
import { vehicleActivity, connectorActivity, unplug } from "../model/index.js";
import { hubIdOfConnector, hubIdOfVehicle } from "../world.js";
import { RULES } from "./params.js";

const P = RULES.vehicle;

export function updateVehicle(vehicle, ctx) {
  const type = ctx.index.vehicleTypes.get(vehicle.vehicleTypeId);

  switch (vehicleActivity(vehicle)) {
    case "FAULT":
      if (chance(ctx.random, P.repairChance)) vehicle.sensors.fault = false;
      break;
    case "PARKED":
      if (chance(ctx.random, P.failChance)) vehicle.sensors.fault = true;
      else if (vehicle.sensors.batteryPercent < P.lowBatteryPercent) startCharging(vehicle, type, ctx);
      else if (chance(ctx.random, P.relocateChance)) startRelocation(vehicle, type, ctx);
      else if (chance(ctx.random, P.startTripChance)) startTrip(vehicle, ctx);
      break;
    case "RIDING":
      drive(vehicle, type, ctx);
      if (chance(ctx.random, P.endTripChance)) endTrip(vehicle, type, ctx);
      break;
    case "RELOCATING":
      relocate(vehicle, type, ctx);
      break;
    case "CHARGING":
      charge(vehicle, type, ctx);
      break;
  }
}

function freeSpaces(type, { world, docked, reserved }) {
  return world.parkingSpaces.filter(
    (p) => p.usage !== "private" && p.allowedKind === type.kind && !p.sensors.fault && !docked.has(p.id) && !reserved.has(p.id),
  );
}

function dock(vehicle, space, { index, docked }) {
  const s = vehicle.sensors;
  const hub = index.hubs.get(space.hubId);
  docked.add(space.id);
  s.locked = true;
  s.dockedSpaceId = space.id;
  s.position = { lat: hub.location.lat, lng: hub.location.lng };
  s.speedKmh = 0;
}

function startTrip(vehicle, { docked }) {
  const s = vehicle.sensors;
  docked.delete(s.dockedSpaceId);
  s.locked = false;
  s.dockedSpaceId = null;
}

function drive(vehicle, type, { random, hoursPerTick }) {
  const s = vehicle.sensors;
  s.speedKmh = between(random, P.minSpeedKmh, P.maxSpeedKmh);
  const km = s.speedKmh * hoursPerTick;
  s.batteryPercent = round2(Math.max(0, s.batteryPercent - (km / type.rangeKm) * 100));
  s.odometerKm = round2(s.odometerKm + km);
  s.position.lat = round6(s.position.lat + (random() - 0.5) * P.wanderDegrees);
  s.position.lng = round6(s.position.lng + (random() - 0.5) * P.wanderDegrees);
}

function endTrip(vehicle, type, ctx) {
  const space = pick(ctx.random, freeSpaces(type, ctx));
  if (space) dock(vehicle, space, ctx);
}

function startRelocation(vehicle, type, ctx) {
  const s = vehicle.sensors;
  const fromHubId = hubIdOfVehicle(ctx.index, vehicle);
  const target = pick(ctx.random, freeSpaces(type, ctx).filter((p) => p.hubId !== fromHubId));
  if (!target) return;

  ctx.docked.delete(s.dockedSpaceId);
  ctx.reserved.add(target.id);
  s.dockedSpaceId = null;
  s.relocateTargetSpaceId = target.id;
}

function relocate(vehicle, type, ctx) {
  const s = vehicle.sensors;
  const target = ctx.index.parkingSpaces.get(s.relocateTargetSpaceId);
  const hub = ctx.index.hubs.get(target.hubId);
  const remainingKm = distanceKm(s.position, hub.location);
  const stepKm = P.relocateSpeedKmh * ctx.hoursPerTick;

  if (remainingKm > stepKm) {
    const f = stepKm / remainingKm;
    s.position.lat = round6(s.position.lat + (hub.location.lat - s.position.lat) * f);
    s.position.lng = round6(s.position.lng + (hub.location.lng - s.position.lng) * f);
    s.speedKmh = P.relocateSpeedKmh;
    return;
  }

  ctx.reserved.delete(target.id);
  const space = target.sensors.fault ? freeSpaces(type, ctx).find((p) => p.hubId === hub.id) : target;
  if (!space) {
    ctx.reserved.add(target.id);
    s.position = { lat: hub.location.lat, lng: hub.location.lng };
    s.speedKmh = 0;
    return;
  }
  s.relocateTargetSpaceId = null;
  dock(vehicle, space, ctx);
}

function startCharging(vehicle, type, { world, index }) {
  const hubId = hubIdOfVehicle(index, vehicle);
  const connector = world.connectors.find(
    (c) =>
      connectorActivity(c) === "FREE" &&
      c.plugType === type.plugType &&
      hubIdOfConnector(index, c) === hubId &&
      index.chargingPoints.get(c.chargingPointId).sensors.online,
  );
  if (!connector) return;

  vehicle.sensors.pluggedConnectorId = connector.id;
  connector.sensors.cablePlugged = true;
  connector.sensors.powerFlowing = true;
}

function charge(vehicle, type, { index, hoursPerTick }) {
  const s = vehicle.sensors;
  const connector = index.connectors.get(s.pluggedConnectorId);
  if (!connector || connector.sensors.fault) {
    stopCharging(vehicle, connector);
    return;
  }

  const kw = Math.min(type.maxChargeKw, connector.maxOutputKw);
  s.batteryPercent = round2(Math.min(100, s.batteryPercent + ((kw * hoursPerTick) / type.batteryKwh) * 100));
  if (s.batteryPercent >= P.chargeUntilPercent) stopCharging(vehicle, connector);
}

function stopCharging(vehicle, connector) {
  vehicle.sensors.pluggedConnectorId = null;
  if (connector) unplug(connector);
}
