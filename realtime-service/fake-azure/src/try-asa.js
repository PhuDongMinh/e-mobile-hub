import { processTelemetry, checkHeartbeats, closeWindow } from "./asa.js";

const now = new Date().toISOString();
const car  = { ts: now, hubId: "h1", resourceType: "vehicle",   resourceId: "v1", code: "EB-2041", status: "AVAILABLE", batteryPercent: 15 };
const port = { ts: now, hubId: "h1", resourceType: "connector", resourceId: "c1", code: "CP-01#1", status: "FAULTED" };

console.log(processTelemetry([car, port]).map((x) => x.kind + " " + (x.alertType ?? x.code)));
// [ 'state EB-2041', 'alert LOW_BATTERY', 'state CP-01#1', 'alert CONNECTOR_FAULT' ]

console.log(checkHeartbeats(Date.now() + 61_000).map((x) => x.alertType + " " + x.code));
// [ 'HEARTBEAT_LOST EB-2041', 'HEARTBEAT_LOST CP-01#1' ]

console.log(closeWindow());
// [ { kind: 'hub_stats', hubId: 'h1', events: 2, activeResources: 2, avgBattery: 15, ... } ]