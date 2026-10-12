// Chạy cả luồng (store thật) với output mà ASA sinh ra từ azure/sample-input.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleMessages, counters } from "../src/handler.js";
import * as store from "../src/store.js";

const input = JSON.parse(readFileSync(new URL("../../azure/sample-input.json", import.meta.url), "utf8"));

const RESOURCE = {
  "vehicle.observed": ["VEHICLE", "vehicleId"],
  "hub.observed": ["HUB", "hubId"],
  "parking.observed": ["PARKING_SPACE", "parkingSpaceId"],
  "chargingpoint.heartbeat": ["CHARGING_POINT", "chargingPointId"],
  "connector.observed": ["CONNECTOR", "connectorId"],
  "charging.progress": ["CONNECTOR", "connectorId"],
};

// Giống CTE StateEvents trong azure/live-job.asaql
const toState = (e) => {
  const [resourceType, idField] = RESOURCE[e.eventType];
  return {
    kind: "state", runId: e.runId, sourceId: e.sourceId, eventId: e.eventId, eventType: e.eventType,
    sequence: e.sequence, observedAt: e.observedAt, resourceType, resourceId: e.data[idField],
    hubId: e.eventType === "vehicle.observed" ? e.data.observedHubId : e.data.hubId, data: e.data,
  };
};

const byTime = (a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt);

test("sample-input: state, alert theo cạnh và hub_stats ra đúng trạng thái cuối", () => {
  store.reset();
  const runId = input[0].runId;
  const states = input.filter((e) => e.eventType !== "device.fault").map(toState);
  const vehicle = states.find((s) => s.resourceType === "VEHICLE");
  const cp = states.find((s) => s.resourceType === "CHARGING_POINT");
  const alert = (alertType, status, at, extra) => ({
    kind: "alert", alertType, status, runId, observedAt: at, occurredAt: at, ...extra,
  });
  const v = { sourceId: vehicle.sourceId, resourceType: "VEHICLE", resourceId: vehicle.resourceId, hubId: vehicle.hubId };
  const c = { sourceId: cp.sourceId, resourceType: "CHARGING_POINT", resourceId: cp.resourceId, hubId: cp.hubId };

  const alerts = [
    alert("LOW_BATTERY", "RAISED", "2026-10-01T10:00:10.000Z", { ...v, batteryPercent: 19.5 }),
    alert("DEVICE_OFFLINE", "RAISED", "2026-10-01T10:00:10.000Z", { ...c, lastSeenAt: "2026-10-01T10:00:10.000Z" }),
    alert("DEVICE_OFFLINE", "CLEARED", "2026-10-01T10:01:00.000Z", c),
    alert("LOW_BATTERY", "CLEARED", "2026-10-01T10:01:00.000Z", { ...v, batteryPercent: 21 }),
  ];
  const hubStats = {
    kind: "hub_stats", runId, hubId: input[0].data.hubId, observedAt: "2026-10-01T10:05:00.000Z",
    windowEnd: "2026-10-01T10:05:00.000Z", samples: 3, avgVehicleCount: 1.67, maxVehicleCount: 2,
  };

  handleMessages([...states, ...alerts].sort(byTime).concat(hubStats));
  handleMessages(states.slice(0, 3)); // Event Hubs giao lại -> phải bị bỏ

  const snap = store.snapshot();
  assert.equal(snap.runId, runId);
  assert.equal(counters.invalid, 0);
  assert.ok(snap.states.every((s) => s.status), "mọi thiết bị đều có status");
  assert.deepEqual(
    snap.alerts.map((a) => [a.alertType, a.status]),
    [["LOW_BATTERY", "RESOLVED"], ["DEVICE_OFFLINE", "RESOLVED"]],
  );
  assert.equal(snap.states.find((s) => s.resourceType === "CHARGING_POINT").status, "OPERATIONAL");
  assert.equal(snap.hubStats.length, 1);
});
