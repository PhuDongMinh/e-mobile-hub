import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as store from "../src/store.js";

const state = (extra) => ({ kind: "state", resourceId: "v1", resourceType: "vehicle", code: "EB-1", status: "AVAILABLE", ts: "2026-10-01T10:00:00.000Z", ...extra });
const alertMsg = (extra) => ({ kind: "alert", alertType: "LOW_BATTERY", resourceId: "v1", code: "EB-1", ts: "2026-10-01T10:00:00.000Z", batteryPercent: 15, ...extra });

beforeEach(() => store.reset());

describe("upsertState", () => {
  test("lần đầu: prev = null, bỏ field kind", () => {
    const { prev, next } = store.upsertState(state());
    assert.equal(prev, null);
    assert.equal(next.kind, undefined);
    assert.equal(next.batteryPercent, null);
  });

  test("message mới hơn hoặc cùng ts thì ghi đè, trả về bản cũ", () => {
    store.upsertState(state());
    const r = store.upsertState(state({ status: "IN_USE" }));
    assert.equal(r.prev.status, "AVAILABLE");
    assert.equal(r.next.status, "IN_USE");
  });

  test("message cũ hơn thì bỏ", () => {
    store.upsertState(state({ ts: "2026-10-01T10:00:10.000Z" }));
    assert.equal(store.upsertState(state({ status: "IN_USE" })), null);
    assert.equal(store.snapshot().states[0].status, "AVAILABLE");
  });
});

describe("alert", () => {
  test("mở alert: có id, OPEN, occurredAt = ts", () => {
    const a = store.openAlert(alertMsg());
    assert.match(a.id, /^[0-9a-f-]{36}$/);
    assert.equal(a.status, "OPEN");
    assert.equal(a.occurredAt, "2026-10-01T10:00:00.000Z");
  });

  test("HEARTBEAT_LOST không có ts thì occurredAt = lúc nhận", () => {
    const a = store.openAlert(alertMsg({ alertType: "HEARTBEAT_LOST", ts: undefined, lastSeen: "2026-10-01T09:58:00.000Z" }));
    assert.ok(!Number.isNaN(Date.parse(a.occurredAt)));
    assert.equal(a.lastSeen, "2026-10-01T09:58:00.000Z");
  });

  test("không mở trùng khi alert cùng loại + thiết bị còn mở (kể cả đã ack)", () => {
    const a = store.openAlert(alertMsg());
    assert.equal(store.openAlert(alertMsg()), null);
    store.ackAlert(a.id);
    assert.equal(store.openAlert(alertMsg()), null);
    assert.ok(store.openAlert(alertMsg({ resourceId: "v2" })));
    assert.ok(store.openAlert(alertMsg({ alertType: "HEARTBEAT_LOST" })));
  });

  test("ack chỉ áp dụng cho alert OPEN", () => {
    const a = store.openAlert(alertMsg());
    assert.equal(store.ackAlert(a.id).status, "ACKNOWLEDGED");
    assert.equal(store.ackAlert(a.id), null);
    assert.equal(store.ackAlert("khong-co"), null);
  });

  test("resolve xong thì được mở alert mới", () => {
    store.openAlert(alertMsg());
    assert.equal(store.resolveAlert("LOW_BATTERY", "v2"), null);
    const r = store.resolveAlert("LOW_BATTERY", "v1");
    assert.equal(r.status, "RESOLVED");
    assert.ok(r.resolvedAt);
    assert.equal(store.resolveAlert("LOW_BATTERY", "v1"), null);
    assert.ok(store.openAlert(alertMsg()));
  });

  test("chỉ giữ 200 alert RESOLVED gần nhất", () => {
    for (let i = 0; i < 205; i++) {
      store.openAlert(alertMsg({ resourceId: `r${i}` }));
      store.resolveAlert("LOW_BATTERY", `r${i}`);
    }
    store.openAlert(alertMsg({ resourceId: "open" }));
    const alerts = store.snapshot().alerts;
    assert.equal(alerts.length, 201);
    assert.equal(alerts[0].resourceId, "r5");
  });
});

test("hub_stats: chỉ giữ 100 cửa sổ gần nhất", () => {
  for (let i = 0; i < 105; i++) store.addHubStats({ kind: "hub_stats", hubId: "h1", events: i });
  const { hubStats } = store.snapshot();
  assert.equal(hubStats.length, 100);
  assert.equal(hubStats[0].events, 5);
  assert.equal(hubStats[0].kind, undefined);
});
