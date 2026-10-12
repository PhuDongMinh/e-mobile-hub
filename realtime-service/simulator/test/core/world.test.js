import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { generateWorld } from "../../src/core/generate.js";
import { createRandom } from "../../src/core/random.js";
import { updateAll } from "../../src/core/rules/index.js";
import { simulate, summarize } from "../../src/core/what-if.js";
import { vehicleActivity } from "../../src/core/model/index.js";

const run = (world, ticks, seed = 1) => {
  const random = createRandom(seed);
  for (let i = 0; i < ticks; i++) updateAll(world, { random, minutesPerTick: 5 });
};

function assertConsistent(world) {
  const ids = (rows) => new Set(rows.map((r) => r.id));
  const hubIds = ids(world.hubs);
  const spaces = new Map(world.parkingSpaces.map((p) => [p.id, p]));
  const types = new Map(world.vehicleTypes.map((t) => [t.id, t]));
  const connectors = new Map(world.connectors.map((c) => [c.id, c]));

  for (const p of world.parkingSpaces) assert.ok(hubIds.has(p.hubId), `${p.slotCode}: hub không tồn tại`);
  for (const cp of world.chargingPoints) assert.ok(hubIds.has(cp.hubId), `${cp.code}: hub không tồn tại`);
  for (const c of world.connectors) assert.ok(world.chargingPoints.some((cp) => cp.id === c.chargingPointId), `cổng ${c.id}: trụ không tồn tại`);

  const dockedAt = new Set();
  const pluggedAt = new Set();
  const targets = new Set();
  for (const v of world.vehicles) {
    const s = v.sensors;
    assert.ok(types.has(v.vehicleTypeId), `${v.code}: loại xe không tồn tại`);
    assert.ok(s.batteryPercent >= 0 && s.batteryPercent <= 100, `${v.code}: pin ${s.batteryPercent}`);
    if (s.dockedSpaceId) assert.ok(s.locked, `${v.code}: đang đỗ phải khoá`);
    if (!s.locked) assert.equal(s.relocateTargetSpaceId, null, `${v.code}: đang chạy mà có lệnh điều phối`);

    if (s.relocateTargetSpaceId) {
      const t = spaces.get(s.relocateTargetSpaceId);
      assert.ok(t, `${v.code}: ô đích không tồn tại`);
      assert.equal(s.dockedSpaceId, null, `${v.code}: đang điều phối mà vẫn đỗ`);
      assert.equal(t.allowedKind, types.get(v.vehicleTypeId).kind, `${v.code}: ô đích sai loại`);
      assert.notEqual(t.usage, "private", `${v.code}: ô đích private`);
      assert.ok(!targets.has(t.id), `${t.slotCode}: 2 xe cùng ô đích`);
      targets.add(t.id);
    }

    if (s.dockedSpaceId) {
      const p = spaces.get(s.dockedSpaceId);
      assert.ok(p, `${v.code}: ô đỗ không tồn tại`);
      assert.equal(p.allowedKind, types.get(v.vehicleTypeId).kind, `${v.code}: sai loại ô`);
      assert.notEqual(p.usage, "private", `${v.code}: đỗ ô private`);
      if (!p.sensors.fault) assert.ok(p.sensors.occupied, `${p.slotCode}: có xe mà cảm biến báo trống`);
      assert.ok(!dockedAt.has(p.id), `${p.slotCode}: 2 xe cùng ô`);
      dockedAt.add(p.id);
    }
    if (s.pluggedConnectorId) {
      const c = connectors.get(s.pluggedConnectorId);
      assert.ok(c && c.sensors.cablePlugged && c.sensors.powerFlowing, `${v.code}: cắm sạc nhưng cổng không có dòng`);
      assert.ok(s.dockedSpaceId, `${v.code}: đang sạc phải đang đỗ`);
      assert.ok(!pluggedAt.has(c.id), `cổng ${c.number}: 2 xe cùng cổng`);
      pluggedAt.add(c.id);
    }
  }
  for (const id of targets) assert.ok(!dockedAt.has(id), `ô đích ${id} đã có xe đỗ`);
}

describe("generate", () => {
  test("quan hệ hợp lệ, xe đỗ đúng loại ô, ô có xe thì occupied", () => {
    const world = generateWorld();
    assertConsistent(world);
    const docked = new Set(world.vehicles.map((v) => v.sensors.dockedSpaceId));
    for (const p of world.parkingSpaces) assert.equal(p.sensors.occupied, docked.has(p.id), p.slotCode);
  });

  test("cùng seed -> cùng dữ liệu, khác seed -> khác id", () => {
    assert.deepEqual(generateWorld({ seed: 1 }), generateWorld({ seed: 1 }));
    assert.notEqual(generateWorld({ seed: 1 }).hubs[0].id, generateWorld({ seed: 2 }).hubs[0].id);
  });

  test("số lượng theo options, id không trùng, mã xe theo loại", () => {
    const w = generateWorld({ hubCount: 5, slotsPerHub: 8, chargingPointsPerHub: 2, connectorsPerPoint: 3, vehiclesPerHub: 4 });
    assert.equal(w.hubs.length, 5);
    assert.equal(w.parkingSpaces.length, 40);
    assert.equal(w.chargingPoints.length, 10);
    assert.equal(w.connectors.length, 30);
    assert.equal(w.vehicles.length, 20);
    const all = Object.values(w).flat().map((r) => r.id);
    assert.equal(new Set(all).size, all.length);
    assert.ok(w.vehicles.every((v) => /^E[MB]-\d{4}$/.test(v.code)));
    assertConsistent(w);
  });

  test("xe không vượt quá số ô shared / flexible của hub", () => {
    const w = generateWorld({ hubCount: 1, slotsPerHub: 4, vehiclesPerHub: 10 });
    assert.equal(w.vehicles.length, 3);
  });

  test("có đúng 1 xe lỗi (đang đỗ) và 1 xe retired (không đỗ ô nào, ô của nó trống)", () => {
    const world = generateWorld();
    const faulted = world.vehicles.filter((v) => v.sensors.fault);
    const retired = world.vehicles.filter((v) => v.retired);
    assert.equal(faulted.length, 1);
    assert.ok(faulted[0].sensors.dockedSpaceId);
    assert.equal(retired.length, 1);
    assert.equal(retired[0].sensors.dockedSpaceId, null);
    assert.equal(vehicleActivity(retired[0]), "RETIRED");
  });
});

describe("chạy mô phỏng", () => {
  test("500 tick: world luôn nhất quán", () => {
    const world = generateWorld();
    const random = createRandom(3);
    for (let i = 0; i < 500; i++) {
      updateAll(world, { random, minutesPerTick: 5 });
      assertConsistent(world);
    }
  });

  test("500 tick: có đủ các tình huống đỗ / chạy / sạc", () => {
    const world = generateWorld();
    const seen = new Set();
    const random = createRandom(3);
    for (let i = 0; i < 500; i++) {
      updateAll(world, { random, minutesPerTick: 5 });
      for (const v of world.vehicles) seen.add(vehicleActivity(v));
    }
    for (const a of ["PARKED", "RIDING", "CHARGING", "RELOCATING", "FAULT", "RETIRED"]) assert.ok(seen.has(a), `chưa thấy ${a}`);
  });

  test("cùng seed mô phỏng -> cùng kết quả", () => {
    const a = generateWorld();
    const b = generateWorld();
    run(a, 100, 42);
    run(b, 100, 42);
    assert.deepEqual(a, b);
  });

  test("xe retired giữ nguyên qua các tick", () => {
    const world = generateWorld();
    const v = world.vehicles.find((x) => x.retired);
    const before = structuredClone(v);
    run(world, 200);
    assert.deepEqual(v, before);
  });

  test("what-if: không đụng world thật, có 1 ảnh chụp mỗi giờ", () => {
    const world = generateWorld();
    const before = structuredClone(world);
    const r = simulate(world, { hours: 3, minutesPerTick: 15, random: createRandom(1) });
    assert.deepEqual(world, before);
    assert.deepEqual(r.hourly.map((h) => h.hour), [1, 2, 3]);
    assert.equal(Object.values(r.summary.vehicles).reduce((a, b) => a + b, 0), world.vehicles.length);
  });

  test("summarize đếm theo tình trạng và thống kê pin", () => {
    const world = generateWorld({ hubCount: 1, slotsPerHub: 2, vehiclesPerHub: 2, connectorsPerPoint: 1 });
    world.vehicles[0].sensors.batteryPercent = 10;
    world.vehicles[1].sensors.batteryPercent = 50;
    world.connectors[0].sensors.fault = true;

    const s = summarize(world);
    assert.deepEqual(s.vehicles, { PARKED: 1, FAULT: 1 });
    assert.deepEqual(s.chargingPoints, { OK: 1 });
    assert.deepEqual(s.connectors, { FAULT: 1 });
    assert.deepEqual(s.parkingSpaces, { OCCUPIED: 2 });
    assert.equal(s.avgBattery, 30);
    assert.equal(s.minBattery, 10);
    assert.equal(s.lowBatteryVehicles, 1);
  });
});
