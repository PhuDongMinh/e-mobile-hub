import { createRandom, createUuid, between } from "./random.js";
import { round6 } from "./math.js";
import { createHub, createVehicleType, createVehicle, createParkingSpace, createChargingPoint, createConnector } from "./model/index.js";
import {
  KNOWN_HUBS, EXTRA_HUB_CENTER, VEHICLE_TYPES, VEHICLE_CODE_PREFIX, VEHICLE_CODE_START,
  USAGE_CYCLE, CHARGING_POINT_SPEC, CONNECTOR_SPEC, INITIAL_BATTERY, INITIAL_ODOMETER_KM,
} from "./catalog.js";

export const DEFAULT_WORLD_OPTIONS = {
  seed: 2026,
  hubCount: 3,
  slotsPerHub: 6,
  chargingPointsPerHub: 1,
  connectorsPerPoint: 2,
  vehiclesPerHub: 3,
};

/** @returns {import("./model/index.js").World} */
export function generateWorld(options = {}) {
  const opts = { ...DEFAULT_WORLD_OPTIONS, ...options };
  const random = createRandom(opts.seed);
  const ctx = { opts, random, uuid: createUuid(random) };

  const vehicleTypes = VEHICLE_TYPES.map((spec) => createVehicleType({ id: ctx.uuid(), ...spec }));
  const nextVehicleCode = createCodeSequence();
  const world = { hubs: [], vehicleTypes, vehicles: [], parkingSpaces: [], chargingPoints: [], connectors: [] };

  for (let h = 0; h < opts.hubCount; h++) {
    const hub = createHubAt(ctx, h);
    const spaces = createParkingSpaces(ctx, hub, h, vehicleTypes);
    const points = createChargingPoints(ctx, hub);

    world.hubs.push(hub);
    world.parkingSpaces.push(...spaces);
    world.chargingPoints.push(...points);
    world.connectors.push(...points.flatMap((point) => createConnectors(ctx, point)));
    world.vehicles.push(...parkVehicles(ctx, hub, spaces, vehicleTypes, nextVehicleCode));
  }

  if (world.vehicles.length > 1) world.vehicles.at(-1).sensors.fault = true;
  if (world.vehicles.length > 2) retire(world, world.vehicles.at(-2));

  return world;
}

function createHubAt({ uuid, random }, index) {
  const known = KNOWN_HUBS[index] ?? {
    code: `HUB_${String(index + 1).padStart(2, "0")}`,
    location: {
      lat: round6(EXTRA_HUB_CENTER.lat + (random() - 0.5) * EXTRA_HUB_CENTER.spreadDegrees),
      lng: round6(EXTRA_HUB_CENTER.lng + (random() - 0.5) * EXTRA_HUB_CENTER.spreadDegrees),
    },
  };
  return createHub({ id: uuid(), ...known });
}

function createParkingSpaces({ uuid, opts }, hub, hubIndex, vehicleTypes) {
  const row = String.fromCharCode(65 + (hubIndex % 26));
  return Array.from({ length: opts.slotsPerHub }, (_, s) =>
    createParkingSpace({
      id: uuid(),
      hubId: hub.id,
      slotCode: `P-${row}${String(s + 1).padStart(2, "0")}`,
      allowedKind: vehicleTypes[s % vehicleTypes.length].kind,
      usage: USAGE_CYCLE[s % USAGE_CYCLE.length],
    }),
  );
}

function createChargingPoints({ uuid, opts }, hub) {
  return Array.from({ length: opts.chargingPointsPerHub }, (_, p) =>
    createChargingPoint({ id: uuid(), hubId: hub.id, code: `CP-${String(p + 1).padStart(2, "0")}`, ...CHARGING_POINT_SPEC }),
  );
}

function createConnectors({ uuid, opts }, point) {
  return Array.from({ length: opts.connectorsPerPoint }, (_, c) =>
    createConnector({ id: uuid(), chargingPointId: point.id, number: c + 1, ...CONNECTOR_SPEC }),
  );
}

function parkVehicles({ uuid, random, opts }, hub, spaces, vehicleTypes, nextVehicleCode) {
  const typeByKind = new Map(vehicleTypes.map((t) => [t.kind, t]));
  const freeSpaces = spaces.filter((s) => s.usage !== "private").slice(0, opts.vehiclesPerHub);

  return freeSpaces.map((space) => {
    const type = typeByKind.get(space.allowedKind);
    space.sensors.occupied = true;
    return createVehicle({
      id: uuid(),
      code: nextVehicleCode(type.kind),
      vehicleTypeId: type.id,
      position: hub.location,
      dockedSpaceId: space.id,
      batteryPercent: Math.round(between(random, INITIAL_BATTERY.min, INITIAL_BATTERY.max)),
      odometerKm: Math.round(between(random, INITIAL_ODOMETER_KM.min, INITIAL_ODOMETER_KM.max)),
    });
  });
}

function retire(world, vehicle) {
  const space = world.parkingSpaces.find((p) => p.id === vehicle.sensors.dockedSpaceId);
  if (space) space.sensors.occupied = false;
  vehicle.retired = true;
  vehicle.sensors.dockedSpaceId = null;
}

function createCodeSequence() {
  const next = new Map();
  return (kind) => {
    const n = next.get(kind) ?? VEHICLE_CODE_START;
    next.set(kind, n + 1);
    return `${VEHICLE_CODE_PREFIX[kind]}-${n}`;
  };
}
