// Test các query giả lập ASA. asa.js giữ state ở cấp module (lastSeen, window),
// nên mỗi test dùng resourceId / hubId riêng để không ảnh hưởng nhau.
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { processTelemetry, checkHeartbeats, closeWindow } from "../src/asa.js";

const T0 = "2026-10-01T10:00:00.000Z";
const msg = (extra) => ({ ts: T0, hubId: "h1", resourceType: "vehicle", status: "AVAILABLE", ...extra });
const kinds = (out) => out.map((x) => x.alertType ?? x.kind);

describe("processTelemetry", () => {
  test("mỗi message hợp lệ sinh 1 state, field thiếu thành null", () => {
    const out = processTelemetry([
      msg({ resourceId: "s1", code: "EB-1", batteryPercent: 80, latitude: 10.7, longitude: 106.6 }),
      msg({ resourceId: "s2", code: "P-A01", resourceType: "parking_space", status: "OCCUPIED" }),
    ]);
    assert.deepEqual(kinds(out), ["state", "state"]);
    assert.deepEqual(out[0], {
      kind: "state", hubId: "h1", resourceType: "vehicle", resourceId: "s1", code: "EB-1",
      status: "AVAILABLE", batteryPercent: 80, latitude: 10.7, longitude: 106.6, ts: T0,
    });
    assert.equal(out[1].batteryPercent, null);
    assert.equal(out[1].latitude, null);
  });

  test("bỏ message thiếu resourceId hoặc ts", () => {
    const out = processTelemetry([msg({ code: "x" }), msg({ resourceId: "s3", ts: undefined }), msg({ resourceId: "s4" })]);
    assert.deepEqual(out.map((x) => x.resourceId), ["s4"]);
  });

  test("LOW_BATTERY chỉ khi xe có pin < ngưỡng (20)", () => {
    const out = processTelemetry([
      msg({ resourceId: "b1", batteryPercent: 19.9 }),
      msg({ resourceId: "b2", batteryPercent: 20 }),
      msg({ resourceId: "b3", batteryPercent: null }),
      msg({ resourceId: "b4", resourceType: "connector", batteryPercent: 5 }),
      msg({ resourceId: "b5", batteryPercent: 0 }),
    ]);
    const alerts = out.filter((x) => x.kind === "alert");
    assert.deepEqual(alerts.map((a) => a.resourceId), ["b1", "b5"]);
    assert.equal(alerts[0].alertType, "LOW_BATTERY");
    assert.equal(alerts[0].batteryPercent, 19.9);
  });

  test("connector / trụ sạc FAULTED sinh alert tương ứng", () => {
    const out = processTelemetry([
      msg({ resourceId: "f1", resourceType: "connector", status: "FAULTED" }),
      msg({ resourceId: "f2", resourceType: "charging_point", status: "FAULTED" }),
      msg({ resourceId: "f3", resourceType: "connector", status: "AVAILABLE" }),
    ]);
    assert.deepEqual(kinds(out), ["state", "CONNECTOR_FAULT", "state", "CHARGING_POINT_FAULT", "state"]);
  });
});

describe("checkHeartbeats", () => {
  const lost = (now, id) => checkHeartbeats(now).filter((a) => a.resourceId === id);

  test("báo HEARTBEAT_LOST sau 60s im lặng, chỉ 1 lần", () => {
    processTelemetry([msg({ resourceId: "hb1", code: "EB-HB" })]);
    const t = Date.parse(T0);

    assert.equal(lost(t + 60_000, "hb1").length, 0); // đúng 60s: chưa mất
    const first = lost(t + 60_001, "hb1");
    assert.equal(first.length, 1);
    assert.equal(first[0].alertType, "HEARTBEAT_LOST");
    assert.equal(first[0].code, "EB-HB");
    assert.equal(first[0].lastSeen, T0);
    assert.equal(lost(t + 120_000, "hb1").length, 0); // không báo lặp
  });

  test("thiết bị gửi lại thì được báo lại nếu im lặng lần nữa", () => {
    processTelemetry([msg({ resourceId: "hb2" })]);
    const t = Date.parse(T0);
    assert.equal(lost(t + 61_000, "hb2").length, 1);

    const t2 = "2026-10-01T10:05:00.000Z";
    processTelemetry([msg({ resourceId: "hb2", ts: t2 })]);
    assert.equal(lost(Date.parse(t2) + 30_000, "hb2").length, 0);
    assert.equal(lost(Date.parse(t2) + 61_000, "hb2").length, 1);
  });
});

describe("closeWindow", () => {
  beforeEach(() => closeWindow()); // xả cửa sổ do các test trước để lại

  test("thống kê theo hub, avgBattery chỉ tính xe", () => {
    processTelemetry([
      msg({ hubId: "wA", resourceId: "w1", batteryPercent: 50 }),
      msg({ hubId: "wA", resourceId: "w1", batteryPercent: 40 }), // cùng xe, 2 event
      msg({ hubId: "wA", resourceId: "w2", batteryPercent: 15 }),
      msg({ hubId: "wA", resourceId: "w3", resourceType: "parking_space" }),
      msg({ hubId: "wB", resourceId: "w4", resourceType: "connector" }),
      msg({ hubId: null, resourceId: "w5", batteryPercent: 99 }), // xe đang chạy: không thuộc hub
    ]);
    const out = closeWindow();
    const a = out.find((s) => s.hubId === "wA");
    const b = out.find((s) => s.hubId === "wB");

    assert.equal(out.length, 2);
    assert.equal(a.kind, "hub_stats");
    assert.equal(a.events, 4);
    assert.equal(a.activeResources, 3);
    assert.equal(a.avgBattery, 35); // (50 + 40 + 15) / 3
    assert.ok(!Number.isNaN(Date.parse(a.windowEnd)));
    assert.equal(b.avgBattery, null);
  });

  test("đóng xong thì mở cửa sổ mới rỗng", () => {
    processTelemetry([msg({ hubId: "wC", resourceId: "w6" })]);
    assert.equal(closeWindow().length, 1);
    assert.deepEqual(closeWindow(), []);
  });
});
