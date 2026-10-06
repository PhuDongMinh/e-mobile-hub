import { test } from "node:test";
import assert from "node:assert/strict";
import { loadCatalog } from "../src/devices.js";
import { updateAll } from "../src/rules.js";
import { simulate, summarize } from "../src/what-if.js";

test("loadCatalog đọc catalog.json thật, đủ field cho rules.js", () => {
  const { hubs, devices } = loadCatalog();
  const of = (type) => devices.filter((d) => d.type === type);

  assert.ok(hubs.size > 0);
  for (const type of ["vehicle", "parking_space", "charging_point", "connector"]) {
    assert.ok(of(type).length > 0, `thiếu ${type}`);
  }
  for (const d of devices) {
    assert.ok(d.id && d.code && d.status, `${d.type} ${d.id} thiếu id/code/status`);
  }
  const ids = new Set(devices.map((d) => d.id));
  for (const c of of("connector")) assert.ok(ids.has(c.chargingPointId), `${c.code} trỏ tới trụ không tồn tại`);
  for (const v of of("vehicle")) {
    assert.ok(hubs.has(v.hubId), `${v.code} ở hub không tồn tại`);
    assert.equal(typeof v.battery, "number");
    assert.ok(v.category && v.connectorType && v.batteryCapacityKwh && v.maxRangeKm && v.maxChargingPowerKw);
  }
});

test("loadCatalog: connector có code dạng CP-01#1, ô có xe đỗ thì OCCUPIED", () => {
  const { devices } = loadCatalog();
  assert.ok(devices.some((d) => d.type === "connector" && /^.+#\d+$/.test(d.code)));
  const parked = devices.filter((d) => d.type === "vehicle").map((v) => v.parkingSpaceId);
  for (const p of devices.filter((d) => d.type === "parking_space")) {
    assert.equal(p.status, parked.includes(p.id) ? "OCCUPIED" : "AVAILABLE", p.code);
  }
});

test("chạy 500 tick trên catalog thật không lỗi, pin luôn trong [0, 100]", () => {
  const { hubs, devices } = loadCatalog();
  for (let i = 0; i < 500; i++) {
    updateAll(devices, hubs);
    for (const v of devices.filter((d) => d.type === "vehicle")) {
      assert.ok(v.battery >= 0 && v.battery <= 100, `${v.code}: ${v.battery}`);
    }
  }
});

test("what-if: không đụng state thật, có 1 ảnh chụp mỗi giờ", () => {
  const { hubs, devices } = loadCatalog();
  const before = structuredClone(devices);
  const r = simulate(devices, hubs, { hours: 3, minutesPerTick: 15 });

  assert.deepEqual(devices, before);
  assert.deepEqual(r.hourly.map((h) => h.hour), [1, 2, 3]);
  assert.ok(r.summary.byType.vehicle);
});

test("summarize đếm theo loại + trạng thái và thống kê pin", () => {
  const s = summarize([
    { type: "vehicle", status: "AVAILABLE", battery: 10 },
    { type: "vehicle", status: "IN_USE", battery: 50 },
    { type: "connector", status: "FAULTED" },
  ]);
  assert.deepEqual(s.byType, { vehicle: { AVAILABLE: 1, IN_USE: 1 }, connector: { FAULTED: 1 } });
  assert.equal(s.avgBattery, 30);
  assert.equal(s.minBattery, 10);
  assert.equal(s.lowBatteryVehicles, 1);
});

test("catalog.json khớp với seed server (đã chạy npm run sync-catalog)", async () => {
  const { default: seed } = await import("../../../server/src/seed/catalog.seed.js");
  const { devices } = loadCatalog();
  const ids = (type) => devices.filter((d) => d.type === type).map((d) => d.id).sort();
  const sorted = (rows) => rows.map((r) => r.id).sort();

  assert.deepEqual(ids("vehicle"), sorted(seed.vehicles));
  assert.deepEqual(ids("parking_space"), sorted(seed.parking_spaces));
  assert.deepEqual(ids("charging_point"), sorted(seed.charging_points));
  assert.deepEqual(ids("connector"), sorted(seed.charging_connectors));
});

test("mỗi xe đỗ đúng hub, đúng loại ô, không đỗ ô PRIVATE_ONLY", () => {
  const { devices } = loadCatalog();
  const byId = new Map(devices.map((d) => [d.id, d]));
  for (const v of devices.filter((d) => d.type === "vehicle" && d.parkingSpaceId)) {
    const p = byId.get(v.parkingSpaceId);
    assert.equal(p.hubId, v.hubId, v.code);
    assert.equal(p.allowedVehicleType, v.category, v.code);
    assert.notEqual(p.allocationType, "PRIVATE_ONLY", v.code);
  }
});

test("xe MAINTENANCE giữ nguyên trạng thái và vị trí qua các tick", () => {
  const { hubs, devices } = loadCatalog();
  const v = devices.find((d) => d.type === "vehicle" && d.status === "MAINTENANCE");
  assert.ok(v, "seed cần có ít nhất 1 xe MAINTENANCE");
  const before = { ...v };
  for (let i = 0; i < 200; i++) updateAll(devices, hubs);
  assert.deepEqual(v, before);
});
