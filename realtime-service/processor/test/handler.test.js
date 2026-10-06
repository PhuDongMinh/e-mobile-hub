// Test luồng xử lý trong handler.js. store / sse / backend được mock (cần cờ
// --experimental-test-module-mocks), nên test chỉ kiểm tra handler gọi gì, theo thứ tự nào.
import { test, describe, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

let calls; // [[tên hàm, ...tham số]]
let impl;  // hành vi của store, mỗi test có thể ghi đè

const record = (name) => (...args) => {
  calls.push([name, ...args]);
  return impl[name]?.(...args);
};
const mod = (path, names) =>
  mock.module(new URL(path, import.meta.url).href, {
    exports: Object.fromEntries(names.map((n) => [n, record(n)])),
  });

mod("../src/store.js", ["upsertState", "resolveAlert", "openAlert", "addHubStats"]);
mod("../src/sse.js", ["publish"]);
mod("../src/backend.js", ["notifyAlert", "notifyStateChange"]);

const { handleMessages, counters } = await import("../src/handler.js");

const TS = "2026-10-01T10:00:00.000Z";
const state = (extra) => ({ kind: "state", resourceId: "v1", resourceType: "vehicle", status: "AVAILABLE", batteryPercent: 80, ts: TS, ...extra });
const only = (name) => calls.filter((c) => c[0] === name);

beforeEach(() => {
  calls = [];
  for (const k of Object.keys(counters)) counters[k] = 0;
  impl = {
    upsertState: (m) => ({ prev: null, next: m }), // mặc định: thiết bị mới
    resolveAlert: () => null,                       // mặc định: không có alert đang mở
    openAlert: (m) => ({ id: "a1", ...m, status: "OPEN" }),
    addHubStats: (m) => m,
  };
});

describe("phân loại message", () => {
  test("message hỏng bị đếm invalid, không làm kẹt cả batch", () => {
    handleMessages([
      null,
      { kind: "unknown" },
      { kind: "state", ts: TS },                  // thiếu resourceId
      { kind: "alert", resourceId: "v1" },        // thiếu alertType
      { kind: "hub_stats" },                      // thiếu hubId
      state(),
    ]);
    assert.deepEqual(counters, { state: 1, alert: 0, hub_stats: 0, invalid: 5 });
    assert.equal(only("upsertState").length, 1);
  });

  test("xử lý tuần tự theo thứ tự trong batch", () => {
    handleMessages([state({ resourceId: "a" }), state({ resourceId: "b" }), state({ resourceId: "c" })]);
    assert.deepEqual(only("upsertState").map((c) => c[1].resourceId), ["a", "b", "c"]);
  });
});

describe("state", () => {
  test("thiết bị mới: phát SSE và báo Backend với status cũ = null", () => {
    const m = state();
    handleMessages([m]);
    assert.deepEqual(only("publish"), [["publish", "state", m]]);
    assert.deepEqual(only("notifyStateChange"), [["notifyStateChange", m, null]]);
  });

  test("message cũ hơn bản đang lưu thì bỏ qua hoàn toàn", () => {
    impl.upsertState = () => null;
    handleMessages([state()]);
    assert.deepEqual(calls.map((c) => c[0]), ["upsertState"]);
  });

  test("status không đổi (chỉ pin đổi) thì không báo Backend", () => {
    impl.upsertState = (m) => ({ prev: { ...m, batteryPercent: 81 }, next: m });
    handleMessages([state()]);
    assert.equal(only("publish").length, 1);
    assert.equal(only("notifyStateChange").length, 0);
  });

  test("status đổi thì báo Backend kèm status cũ", () => {
    impl.upsertState = (m) => ({ prev: { ...m, status: "IN_USE" }, next: m });
    const m = state();
    handleMessages([m]);
    assert.deepEqual(only("notifyStateChange"), [["notifyStateChange", m, "IN_USE"]]);
  });
});

describe("tự đóng alert khi thiết bị bình thường lại", () => {
  const resolved = () => only("resolveAlert").map((c) => c[1]);

  test("xe pin >= 20: thử đóng HEARTBEAT_LOST và LOW_BATTERY", () => {
    handleMessages([state({ batteryPercent: 20 })]);
    assert.deepEqual(resolved(), ["HEARTBEAT_LOST", "LOW_BATTERY"]);
  });

  test("xe pin < 20 hoặc không có pin: không đóng LOW_BATTERY", () => {
    handleMessages([state({ batteryPercent: 19 }), state({ batteryPercent: null })]);
    assert.deepEqual(resolved(), ["HEARTBEAT_LOST", "HEARTBEAT_LOST"]);
  });

  test("connector / trụ sạc hết FAULTED thì đóng alert lỗi tương ứng", () => {
    handleMessages([
      state({ resourceType: "connector", status: "AVAILABLE" }),
      state({ resourceType: "connector", status: "FAULTED" }),
      state({ resourceType: "charging_point", status: "OPERATIONAL" }),
    ]);
    assert.deepEqual(resolved(), [
      "HEARTBEAT_LOST", "CONNECTOR_FAULT",
      "HEARTBEAT_LOST",
      "HEARTBEAT_LOST", "CHARGING_POINT_FAULT",
    ]);
  });

  test("đóng được alert thì phát alert_updated và báo Backend RESOLVED", () => {
    const alert = { id: "a1", alertType: "LOW_BATTERY", status: "RESOLVED" };
    impl.resolveAlert = (type) => (type === "LOW_BATTERY" ? alert : null);
    handleMessages([state()]);
    assert.deepEqual(only("publish").map((c) => c[1]), ["state", "alert_updated"]);
    assert.deepEqual(only("notifyAlert"), [["notifyAlert", alert, "RESOLVED"]]);
  });
});

describe("alert + hub_stats", () => {
  const alertMsg = { kind: "alert", alertType: "LOW_BATTERY", resourceId: "v1", ts: TS };

  test("alert mới: phát SSE và báo Backend OPENED", () => {
    handleMessages([alertMsg]);
    const opened = { id: "a1", ...alertMsg, status: "OPEN" };
    assert.deepEqual(only("publish"), [["publish", "alert", opened]]);
    assert.deepEqual(only("notifyAlert"), [["notifyAlert", opened, "OPENED"]]);
    assert.equal(counters.alert, 1);
  });

  test("alert trùng (đã đang mở) thì không phát lại", () => {
    impl.openAlert = () => null;
    handleMessages([alertMsg]);
    assert.equal(only("publish").length, 0);
    assert.equal(only("notifyAlert").length, 0);
  });

  test("hub_stats được lưu và phát SSE", () => {
    const m = { kind: "hub_stats", hubId: "h1", events: 3 };
    impl.addHubStats = () => ({ ...m, saved: true });
    handleMessages([m]);
    assert.deepEqual(only("publish"), [["publish", "hub_stats", { ...m, saved: true }]]);
    assert.equal(counters.hub_stats, 1);
  });
});
