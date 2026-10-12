import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateWorld } from "../../src/core/generate.js";
import { createEventMapper } from "../../src/infrastructure/mappers/event.mapper.js";

const RUN_ID = "live-test";
const AT = "2026-10-11T00:00:00.000Z";
const SAMPLE = JSON.parse(readFileSync(new URL("../../../azure/sample-input.json", import.meta.url), "utf8"));

const setup = () => ({ world: generateWorld(), toEvents: createEventMapper({ runId: RUN_ID, minutesPerTick: 5 }) });
const ofType = (events, type) => events.filter((e) => e.eventType === type);

function plugFirstVehicle(world) {
  const vehicle = world.vehicles[0];
  const connector = world.connectors[0];
  vehicle.sensors.pluggedConnectorId = connector.id;
  connector.sensors.cablePlugged = true;
  connector.sensors.powerFlowing = true;
  return { vehicle, connector };
}

test("vỏ event đúng khuôn schemaVersion 1 của ASA", () => {
  const { world, toEvents } = setup();
  for (const e of toEvents(world, { observedAt: AT })) {
    assert.equal(e.schemaVersion, 1);
    assert.equal(e.mode, "LIVE");
    assert.equal(e.runId, RUN_ID);
    assert.equal(e.observedAt, AT);
    assert.equal(e.eventId, `${RUN_ID}:${e.sourceId}:${e.sequence}`);
    assert.deepEqual(Object.keys(e).sort(), Object.keys(SAMPLE[0]).sort());
  }
});

test("field trong data của mỗi eventType khớp azure/sample-input.json", () => {
  const { world, toEvents } = setup();
  plugFirstVehicle(world);
  const events = toEvents(world, { observedAt: AT });

  for (const type of new Set(SAMPLE.map((e) => e.eventType))) {
    const sample = SAMPLE.find((e) => e.eventType === type);
    const ours = ofType(events, type)[0];
    assert.ok(ours, `không sinh event ${type}`);
    assert.deepEqual(Object.keys(ours.data).sort(), Object.keys(sample.data).sort(), type);
  }
});

test("sequence tăng riêng theo sourceId qua các tick", () => {
  const { world, toEvents } = setup();
  const first = toEvents(world, { observedAt: AT });
  const second = toEvents(world, { observedAt: AT });
  const hub = `hub:${world.hubs[0].code}`;
  assert.equal(first.find((e) => e.sourceId === hub).sequence, 1);
  assert.equal(second.find((e) => e.sourceId === hub).sequence, 2);
  assert.equal(new Set(first.map((e) => e.eventId)).size, first.length);
});

test("trụ mất mạng: không gửi heartbeat và event của các cổng thuộc trụ đó", () => {
  const { world, toEvents } = setup();
  const point = world.chargingPoints[0];
  point.sensors.online = false;
  const events = toEvents(world, { observedAt: AT });

  const ids = new Set(events.flatMap((e) => [e.data.chargingPointId, e.data.connectorId]));
  assert.ok(!ids.has(point.id));
  for (const c of world.connectors) assert.equal(ids.has(c.id), c.chargingPointId !== point.id);
});

test("xe retired không gửi gì", () => {
  const { world, toEvents } = setup();
  const retired = world.vehicles.find((v) => v.retired);
  const events = toEvents(world, { observedAt: AT });
  assert.ok(!events.some((e) => e.data.vehicleId === retired.id || e.data.resourceId === retired.id));
  assert.equal(ofType(events, "vehicle.observed").length, world.vehicles.length - 1);
});

test("device.fault chỉ phát khi fault vừa đổi: hỏng 1 lần, hết lỗi 1 lần", () => {
  const { world, toEvents } = setup();
  const connector = world.connectors[0];
  const faultsOf = (events) => ofType(events, "device.fault").filter((e) => e.data.resourceId === connector.id);

  assert.equal(faultsOf(toEvents(world, { observedAt: AT })).length, 0);

  connector.sensors.fault = true;
  const raised = faultsOf(toEvents(world, { observedAt: AT }));
  assert.equal(raised.length, 1);
  assert.deepEqual(
    { resourceType: raised[0].data.resourceType, faultCode: raised[0].data.faultCode, recovered: raised[0].data.recovered },
    { resourceType: "CONNECTOR", faultCode: "CONNECTOR_ERROR", recovered: false },
  );
  assert.equal(faultsOf(toEvents(world, { observedAt: AT })).length, 0);

  connector.sensors.fault = false;
  const cleared = faultsOf(toEvents(world, { observedAt: AT }));
  assert.equal(cleared.length, 1);
  assert.equal(cleared[0].data.faultCode, null);
  assert.equal(cleared[0].data.recovered, true);
});

test("xe lỗi ngay từ đầu: tick đầu phát device.fault cho xe", () => {
  const { world, toEvents } = setup();
  const faulted = world.vehicles.find((v) => v.sensors.fault);
  const events = ofType(toEvents(world, { observedAt: AT }), "device.fault");
  assert.ok(events.some((e) => e.data.resourceId === faulted.id && e.data.faultCode === "VEHICLE_ERROR"));
});

test("hub.observed đếm xe đang đỗ và ô có xe trong hub", () => {
  const { world, toEvents } = setup();
  const hub = world.hubs[0];
  const event = ofType(toEvents(world, { observedAt: AT }), "hub.observed").find((e) => e.data.hubId === hub.id);
  const spaces = world.parkingSpaces.filter((p) => p.hubId === hub.id);
  const docked = world.vehicles.filter((v) => !v.retired && spaces.some((p) => p.id === v.sensors.dockedSpaceId));

  assert.deepEqual(event.data.detectedVehicleIds, docked.map((v) => v.id));
  assert.equal(event.data.vehicleCountDetected, docked.length);
  assert.equal(event.data.occupiedParkingCount, spaces.filter((p) => p.sensors.occupied).length);
});

test("xe hệ thống đang sạc: connector.observed có vehicleId, charging.progress tính kW và kWh", () => {
  const { world, toEvents } = setup();
  const { vehicle, connector } = plugFirstVehicle(world);
  const events = toEvents(world, { observedAt: AT });
  const type = world.vehicleTypes.find((t) => t.id === vehicle.vehicleTypeId);
  const kw = Math.min(type.maxChargeKw, connector.maxOutputKw);

  const observed = ofType(events, "connector.observed").find((e) => e.data.connectorId === connector.id);
  assert.equal(observed.data.vehicleId, vehicle.id);
  assert.equal(observed.data.state, "CHARGING");
  assert.equal(observed.data.powerKw, kw);

  const progress = ofType(events, "charging.progress").find((e) => e.data.connectorId === connector.id);
  assert.equal(progress.data.vehicleId, vehicle.id);
  assert.equal(progress.data.batteryPercent, vehicle.sensors.batteryPercent);
  assert.equal(progress.data.energyKwh, Math.round(kw * (5 / 60) * 1000) / 1000);
  assert.equal(progress.sourceId, observed.sourceId);
  assert.equal(progress.sequence, observed.sequence + 1);
});
