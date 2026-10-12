import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as store from "../src/store.js";

const RUN = "live-1";
const at = (s) => `2026-10-01T10:00:${String(s).padStart(2, "0")}.000Z`;

const vehicle = (s, data = {}, extra = {}) => ({
  kind: "state",
  runId: RUN,
  sourceId: "vehicle:V101",
  eventId: `${RUN}:vehicle:V101:${s}`,
  eventType: "vehicle.observed",
  observedAt: at(s),
  resourceType: "VEHICLE",
  resourceId: "v1",
  hubId: "h1",
  data: { batteryPercent: 50, motion: "PARKED", health: "OK", position: { latitude: 1, longitude: 2 }, ...data },
  ...extra,
});

const alert = (alertType, status, s, extra = {}) => ({
  kind: "alert",
  alertType,
  status,
  runId: RUN,
  sourceId: "vehicle:V101",
  resourceType: "VEHICLE",
  resourceId: "v1",
  hubId: "h1",
  observedAt: at(s),
  occurredAt: at(s),
  ...extra,
});

beforeEach(() => store.reset());

describe("state", () => {
  test("suy status theo enum server và lấy nhãn từ sourceId", () => {
    const { prev, next } = store.upsertState(vehicle(1, { motion: "RIDING" }));
    assert.equal(prev, null);
    assert.equal(next.status, "IN_USE");
    assert.equal(next.label, "V101");
    assert.equal(next.batteryPercent, 50);
  });

  test("health FAULT thắng motion", () => {
    assert.equal(store.upsertState(vehicle(1, { health: "FAULT" })).next.status, "MAINTENANCE");
  });

  test("bỏ event trùng eventId và event cũ hơn bản đang lưu", () => {
    store.upsertState(vehicle(5));
    assert.equal(store.upsertState(vehicle(5)), null);
    assert.equal(store.upsertState(vehicle(3)), null);
    assert.ok(store.upsertState(vehicle(6)));
  });

  test("connector: charging.progress giữ status, thêm phiên sạc; hết CHARGING thì xoá", () => {
    const base = { kind: "state", runId: RUN, sourceId: "connector:H/CP-01#1", resourceType: "CONNECTOR", resourceId: "c1", hubId: "h1" };
    store.upsertState({ ...base, eventId: "e1", eventType: "connector.observed", observedAt: at(1), data: { state: "CHARGING" } });
    const progress = store.upsertState({
      ...base, eventId: "e2", eventType: "charging.progress", observedAt: at(1),
      data: { vehicleId: "v1", batteryPercent: 40, powerKw: 0.5, energyKwh: 0.04 },
    }).next;
    assert.equal(progress.status, "CHARGING");
    assert.equal(progress.charging.powerKw, 0.5);
    assert.equal(progress.batteryPercent, null);
    assert.equal(progress.data.state, "CHARGING");

    const done = store.upsertState({ ...base, eventId: "e3", eventType: "connector.observed", observedAt: at(2), data: { state: "AVAILABLE" } }).next;
    assert.equal(done.charging, null);
  });

  test("setStatus đổi status thiết bị đã có, không đổi thì null", () => {
    store.upsertState({
      kind: "state", runId: RUN, eventId: "e1", sourceId: "chargingpoint:H/CP-01", eventType: "chargingpoint.heartbeat",
      observedAt: at(1), resourceType: "CHARGING_POINT", resourceId: "cp1", hubId: "h1", data: { state: "OPERATIONAL" },
    });
    assert.equal(store.setStatus("CHARGING_POINT", "cp1", "OFFLINE").next.status, "OFFLINE");
    assert.equal(store.setStatus("CHARGING_POINT", "cp1", "OFFLINE"), null);
    assert.equal(store.setStatus("CHARGING_POINT", "khong-co", "OFFLINE"), null);
  });
});

describe("alert", () => {
  test("RAISED mở alert, RAISED lặp lại thì bỏ, CLEARED đóng", () => {
    const opened = store.openAlert(alert("LOW_BATTERY", "RAISED", 1, { batteryPercent: 19.5 }));
    assert.equal(opened.status, "OPEN");
    assert.equal(opened.label, "V101");
    assert.equal(opened.batteryPercent, 19.5);
    assert.equal(store.openAlert(alert("LOW_BATTERY", "RAISED", 2)), null);

    const closed = store.closeAlert(alert("LOW_BATTERY", "CLEARED", 3));
    assert.equal(closed.id, opened.id);
    assert.equal(closed.status, "RESOLVED");
    assert.equal(closed.resolvedAt, at(3));
    assert.equal(store.closeAlert(alert("LOW_BATTERY", "CLEARED", 4)), null);
  });

  test("cùng resourceId nhưng khác loại tài nguyên là 2 alert riêng", () => {
    assert.ok(store.openAlert(alert("DEVICE_FAULT", "RAISED", 1)));
    assert.ok(store.openAlert(alert("DEVICE_FAULT", "RAISED", 1, { resourceType: "CONNECTOR" })));
  });

  test("ack chỉ áp dụng cho alert OPEN, alert đã ack vẫn đóng được", () => {
    const a = store.openAlert(alert("LOW_BATTERY", "RAISED", 1));
    assert.equal(store.ackAlert(a.id).status, "ACKNOWLEDGED");
    assert.equal(store.ackAlert(a.id), null);
    assert.equal(store.closeAlert(alert("LOW_BATTERY", "CLEARED", 2)).status, "RESOLVED");
  });
});

describe("run", () => {
  test("run mới hơn thay run cũ: xoá state, đóng alert đang mở", () => {
    store.trackRun(vehicle(1));
    store.upsertState(vehicle(1));
    store.openAlert(alert("LOW_BATTERY", "RAISED", 1));

    const next = store.trackRun(vehicle(10, {}, { runId: "live-2" }));
    assert.equal(next.switched, true);
    assert.equal(next.resolved.length, 1);
    assert.equal(next.resolved[0].status, "RESOLVED");
    assert.equal(store.currentRunId(), "live-2");
    assert.deepEqual(store.snapshot().states, []);
  });

  test("message của run cũ đến sau (alert DEVICE_OFFLINE sau khi dừng) thì không nhận", () => {
    store.trackRun(vehicle(10, {}, { runId: "live-2" }));
    assert.equal(store.trackRun(alert("DEVICE_OFFLINE", "RAISED", 5)).accepted, false);
    assert.equal(store.currentRunId(), "live-2");
  });
});

test("hub_stats giữ field của ASA", () => {
  const s = store.addHubStats({ kind: "hub_stats", runId: RUN, hubId: "h1", windowEnd: at(0), samples: 3, avgVehicleCount: 1.67, maxVehicleCount: 2 });
  assert.deepEqual(s, {
    runId: RUN, hubId: "h1", windowEnd: at(0), samples: 3,
    avgVehicleCount: 1.67, maxVehicleCount: 2, avgOccupiedParking: null, maxOccupiedParking: null,
  });
});
