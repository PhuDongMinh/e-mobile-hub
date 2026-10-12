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

mod("../src/store.js", ["trackRun", "snapshot", "upsertState", "setStatus", "openAlert", "closeAlert", "addHubStats"]);
mod("../src/sse.js", ["publish"]);
mod("../src/backend.js", ["notifyAlert", "notifyStateChange"]);

const { handleMessages, counters } = await import("../src/handler.js");

const TS = "2026-10-01T10:00:00.000Z";
const state = (extra) => ({
  kind: "state", runId: "r1", resourceId: "v1", resourceType: "VEHICLE", eventType: "vehicle.observed",
  observedAt: TS, data: {}, ...extra,
});
const alertMsg = (extra) => ({
  kind: "alert", runId: "r1", alertType: "LOW_BATTERY", status: "RAISED", resourceType: "VEHICLE", resourceId: "v1",
  observedAt: TS, ...extra,
});
const only = (name) => calls.filter((c) => c[0] === name);

beforeEach(() => {
  calls = [];
  for (const k of Object.keys(counters)) counters[k] = 0;
  impl = {
    trackRun: () => ({ accepted: true, switched: false, resolved: [] }),
    snapshot: () => ({ snap: true }),
    upsertState: (m) => ({ prev: null, next: { ...m, status: "AVAILABLE" } }),
    setStatus: () => null,
    openAlert: (m) => ({ id: "a1", ...m, status: "OPEN" }),
    closeAlert: (m) => ({ id: "a1", ...m, status: "RESOLVED" }),
    addHubStats: (m) => m,
  };
});

describe("phân loại message", () => {
  test("message hỏng bị đếm invalid, không làm kẹt cả batch", () => {
    handleMessages([
      null,
      { kind: "unknown", runId: "r1" },
      state({ runId: undefined }),
      state({ resourceId: undefined }),
      alertMsg({ status: "OPEN" }),
      { kind: "hub_stats", runId: "r1" },
      state(),
    ]);
    assert.deepEqual(counters, { state: 1, alert: 0, hub_stats: 0, invalid: 6, ignored: 0 });
    assert.equal(only("upsertState").length, 1);
  });

  test("xử lý tuần tự theo thứ tự trong batch", () => {
    handleMessages([state({ resourceId: "a" }), state({ resourceId: "b" }), state({ resourceId: "c" })]);
    assert.deepEqual(only("upsertState").map((c) => c[1].resourceId), ["a", "b", "c"]);
  });
});

describe("run", () => {
  test("message của run cũ bị bỏ", () => {
    impl.trackRun = () => ({ accepted: false, switched: false, resolved: [] });
    handleMessages([state()]);
    assert.deepEqual(calls.map((c) => c[0]), ["trackRun"]);
    assert.equal(counters.ignored, 1);
  });

  test("đổi run: phát snapshot mới, báo RESOLVED cho alert bị đóng", () => {
    const old = { id: "old", status: "RESOLVED" };
    impl.trackRun = () => ({ accepted: true, switched: true, resolved: [old] });
    handleMessages([state()]);
    assert.deepEqual(only("publish").map((c) => c[1]), ["snapshot", "alert_updated", "state"]);
    assert.deepEqual(only("notifyAlert"), [["notifyAlert", old, "RESOLVED"]]);
  });
});

describe("state", () => {
  test("thiết bị mới: phát SSE và báo Backend với status cũ = null", () => {
    handleMessages([state()]);
    const next = only("publish")[0][2];
    assert.equal(only("publish")[0][1], "state");
    assert.deepEqual(only("notifyStateChange"), [["notifyStateChange", next, null]]);
  });

  test("message trùng / cũ hơn thì bỏ qua", () => {
    impl.upsertState = () => null;
    handleMessages([state()]);
    assert.equal(only("publish").length, 0);
    assert.equal(counters.ignored, 1);
  });

  test("status không đổi thì không báo Backend, đổi thì báo kèm status cũ", () => {
    impl.upsertState = (m) => ({ prev: { status: "AVAILABLE" }, next: { ...m, status: "AVAILABLE" } });
    handleMessages([state()]);
    assert.equal(only("notifyStateChange").length, 0);

    impl.upsertState = (m) => ({ prev: { status: "IN_USE" }, next: { ...m, status: "AVAILABLE" } });
    handleMessages([state()]);
    assert.equal(only("notifyStateChange")[0][2], "IN_USE");
  });
});

describe("alert", () => {
  test("RAISED: mở alert, phát SSE và báo Backend OPENED", () => {
    handleMessages([alertMsg()]);
    const opened = only("publish")[0][2];
    assert.equal(only("publish")[0][1], "alert");
    assert.deepEqual(only("notifyAlert"), [["notifyAlert", opened, "OPENED"]]);
    assert.equal(counters.alert, 1);
  });

  test("RAISED trùng (đã đang mở) thì không phát lại", () => {
    impl.openAlert = () => null;
    handleMessages([alertMsg()]);
    assert.equal(only("publish").length, 0);
  });

  test("CLEARED: đóng alert, phát alert_updated và báo Backend RESOLVED", () => {
    handleMessages([alertMsg({ status: "CLEARED" })]);
    assert.deepEqual(only("publish").map((c) => c[1]), ["alert_updated"]);
    assert.equal(only("notifyAlert")[0][2], "RESOLVED");
  });

  test("DEVICE_OFFLINE RAISED: đặt trụ sạc OFFLINE", () => {
    impl.setStatus = (type, id, status) => ({ prev: { status: "OPERATIONAL" }, next: { resourceId: id, status } });
    handleMessages([alertMsg({ alertType: "DEVICE_OFFLINE", resourceType: "CHARGING_POINT", resourceId: "cp1" })]);
    assert.deepEqual(only("setStatus"), [["setStatus", "CHARGING_POINT", "cp1", "OFFLINE"]]);
    assert.deepEqual(only("publish").map((c) => c[1]), ["alert", "state"]);
    assert.equal(only("notifyStateChange")[0][2], "OPERATIONAL");
  });
});

test("hub_stats được lưu và phát SSE", () => {
  const m = { kind: "hub_stats", runId: "r1", hubId: "h1", samples: 3 };
  impl.addHubStats = () => ({ ...m, saved: true });
  handleMessages([m]);
  assert.deepEqual(only("publish"), [["publish", "hub_stats", { ...m, saved: true }]]);
  assert.equal(counters.hub_stats, 1);
});
