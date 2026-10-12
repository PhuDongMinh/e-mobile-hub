import { test } from "node:test";
import assert from "node:assert/strict";
import { generateWorld } from "../../src/core/generate.js";
import { createRandom } from "../../src/core/random.js";
import { updateAll } from "../../src/core/rules/index.js";
import { toBackendState } from "../../src/infrastructure/mappers/state.mapper.js";
import { assertMatchesModels, assertConsistent } from "../helpers/models.js";

const TIMES = { createdAt: new Date("2026-01-01T00:00:00Z"), updatedAt: new Date("2026-01-01T01:00:00Z") };

test("dữ liệu ban đầu: đúng field + enum của model, quan hệ hợp lệ", () => {
  const state = toBackendState(generateWorld(), TIMES);
  assertMatchesModels(state);
  assertConsistent(state);
});

test("sau 500 tick mô phỏng: vẫn đúng khuôn state.ts", () => {
  const world = generateWorld();
  const random = createRandom(5);
  for (let i = 0; i < 500; i++) {
    updateAll(world, { random, minutesPerTick: 5 });
    assertConsistent(toBackendState(world, TIMES));
  }
  assertMatchesModels(toBackendState(world, TIMES));
});

const DEVICE_STATUSES = {
  vehicles: ["AVAILABLE", "IN_USE", "CHARGING", "MAINTENANCE", "RELOCATING", "INACTIVE"],
  chargingPoints: ["OPERATIONAL", "FAULTED", "OFFLINE"],
  chargingConnectors: ["AVAILABLE", "OCCUPIED", "CHARGING", "FAULTED"],
  parkingSpaces: ["AVAILABLE", "OCCUPIED", "MAINTENANCE"],
};

test("chạy mô phỏng: sinh ra đủ mọi status thiết bị chịu trách nhiệm", () => {
  const world = generateWorld();
  const random = createRandom(7);
  const seen = Object.fromEntries(Object.keys(DEVICE_STATUSES).map((k) => [k, new Set()]));
  for (let i = 0; i < 2000; i++) {
    updateAll(world, { random, minutesPerTick: 5 });
    const state = toBackendState(world, TIMES);
    for (const key of Object.keys(seen)) for (const row of state[key]) seen[key].add(row.status);
  }
  for (const [key, statuses] of Object.entries(DEVICE_STATUSES)) {
    assert.deepEqual([...seen[key]].sort(), [...statuses].sort(), key);
  }
});

test("suy ra status, hub và field quản trị từ cảm biến", () => {
  const world = generateWorld({ hubCount: 2, slotsPerHub: 4, vehiclesPerHub: 3, chargingPointsPerHub: 2, connectorsPerPoint: 2 });
  const [parked, riding, relocating, charging, retired, faulted] = world.vehicles;
  riding.sensors.locked = false;
  riding.sensors.dockedSpaceId = null;
  relocating.sensors.relocateTargetSpaceId = relocating.sensors.dockedSpaceId;
  relocating.sensors.dockedSpaceId = null;
  charging.sensors.pluggedConnectorId = world.connectors[3].id;
  world.connectors[0].sensors.cablePlugged = true;
  world.connectors[1].sensors.fault = true;
  world.chargingPoints[0].sensors.fault = true;
  world.chargingPoints[1].sensors.online = false;
  world.parkingSpaces[3].sensors.fault = true;

  const state = toBackendState(world, TIMES);
  const byId = (rows, id) => rows.find((r) => r.id === id);
  const statusOf = (v) => byId(state.vehicles, v.id).status;

  assert.equal(statusOf(parked), "AVAILABLE");
  assert.equal(byId(state.vehicles, parked.id).currentHubId, world.hubs[0].id);
  assert.equal(statusOf(riding), "IN_USE");
  assert.equal(byId(state.vehicles, riding.id).currentHubId, null);
  assert.equal(statusOf(relocating), "RELOCATING");
  assert.equal(statusOf(charging), "CHARGING");
  assert.equal(statusOf(retired), "INACTIVE");
  assert.equal(statusOf(faulted), "MAINTENANCE");
  assert.deepEqual(state.chargingConnectors.slice(0, 2).map((c) => c.status), ["OCCUPIED", "FAULTED"]);
  assert.deepEqual(state.chargingPoints.slice(0, 2).map((cp) => cp.status), ["FAULTED", "OFFLINE"]);
  assert.equal(state.parkingSpaces[3].status, "MAINTENANCE");
  assert.equal(state.hubs[0].totalParkingCapacity, 4);
  assert.deepEqual(state.parkingSpaces.slice(0, 4).map((p) => p.allocationType), ["SHARED_ONLY", "SHARED_ONLY", "FLEXIBLE", "PRIVATE_ONLY"]);
  assert.equal(state.hubs[0].createdAt, "2026-01-01T00:00:00.000Z");
  assert.equal(state.vehicles[0].updatedAt, "2026-01-01T01:00:00.000Z");
});

test("vehicleTelemetryLogs: 1 bản ghi mới nhất cho mỗi xe", () => {
  const world = generateWorld();
  const state = toBackendState(world, TIMES);
  assert.equal(state.vehicleTelemetryLogs.length, world.vehicles.length);
  const log = state.vehicleTelemetryLogs[0];
  assert.equal(log.vehicleId, world.vehicles[0].id);
  assert.equal(log.latitude, world.vehicles[0].sensors.position.lat);
  assert.equal(log.isCharging, false);
});
