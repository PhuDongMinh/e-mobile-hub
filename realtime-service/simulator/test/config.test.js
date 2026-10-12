import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";

test("mặc định khi env trống", () => {
  const c = loadConfig({});
  assert.equal(c.port, 7071);
  assert.equal(c.tickSeconds, 5);
  assert.equal(c.minutesPerTick, 5);
  assert.equal(c.printTable, true);
  assert.deepEqual(c.fakeAzure, { url: null, token: null });
  assert.deepEqual(c.world, { seed: 2026, hubCount: 3, slotsPerHub: 6, chargingPointsPerHub: 1, connectorsPerPoint: 2, vehiclesPerHub: 3 });
});

test("đọc giá trị từ env", () => {
  const c = loadConfig({ TICK_SECONDS: "1", HUB_COUNT: "5", PRINT_TABLE: "false", FAKE_AZURE_URL: "http://x:7070", SEED: "9" });
  assert.equal(c.tickSeconds, 1);
  assert.equal(c.world.hubCount, 5);
  assert.equal(c.world.seed, 9);
  assert.equal(c.printTable, false);
  assert.equal(c.fakeAzure.url, "http://x:7070");
});

test("giá trị không phải số thì báo lỗi rõ ràng", () => {
  assert.throws(() => loadConfig({ HUB_COUNT: "ba" }), /HUB_COUNT phải là số/);
});
