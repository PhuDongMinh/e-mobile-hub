import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { updateAll } from "../../src/core/rules/index.js";
import {
  createHub, createVehicleType, createVehicle, createParkingSpace, createChargingPoint, createConnector,
  vehicleActivity, connectorActivity, chargingPointActivity, parkingSpaceActivity,
} from "../../src/core/model/index.js";

const NEVER = 0.999;
const HUB = "hub-1";
const HUB_POS = { lat: 10.7726, lng: 106.658 };

const EBIKE = createVehicleType({ id: "t-ebike", kind: "E_BIKE", batteryKwh: 0.5, rangeKm: 50, maxChargeKw: 0.25, plugType: "AC_STANDARD_PLUG" });

const point = (extra = {}) => createChargingPoint({ id: "cp1", hubId: HUB, code: "CP-01", maxPowerKw: 7.4, ...extra });
const connector = (extra = {}, sensors = {}) => {
  const c = createConnector({ id: "c1", chargingPointId: "cp1", number: 1, plugType: "AC_STANDARD_PLUG", maxOutputKw: 3.7, ...extra });
  Object.assign(c.sensors, sensors);
  return c;
};
const space = (extra = {}) => createParkingSpace({ id: "p1", hubId: HUB, slotCode: "P-A01", allowedKind: "E_BIKE", usage: "shared", ...extra });
const vehicle = (extra = {}, sensors = {}) => {
  const v = createVehicle({ id: "v1", code: "EB-1001", vehicleTypeId: EBIKE.id, position: HUB_POS, dockedSpaceId: "p1", batteryPercent: 80, ...extra });
  Object.assign(v.sensors, sensors);
  return v;
};
const riding = (extra = {}, sensors = {}) => vehicle(extra, { locked: false, dockedSpaceId: null, ...sensors });

function makeWorld({ chargingPoints = [], connectors = [], vehicles = [], parkingSpaces = [space()] } = {}) {
  return {
    hubs: [createHub({ id: HUB, code: "HUB_TEST", location: HUB_POS }), createHub({ id: "hub-2", code: "HUB_2", location: { lat: 10.8, lng: 106.8 } })],
    vehicleTypes: [EBIKE],
    vehicles,
    parkingSpaces,
    chargingPoints,
    connectors,
  };
}

const tick = (world, value) => updateAll(world, { random: () => value, minutesPerTick: 5 });

describe("trụ sạc + cổng sạc", () => {
  test("trụ hỏng thì mọi cổng của trụ hỏng theo, ngắt dòng", () => {
    const c1 = connector({ id: "c1" }, { cablePlugged: true, powerFlowing: true });
    const c2 = connector({ id: "c2" });
    tick(makeWorld({ chargingPoints: [point({ fault: true })], connectors: [c1, c2] }), NEVER);
    assert.equal(connectorActivity(c1), "FAULT");
    assert.equal(c1.sensors.powerFlowing, false);
    assert.equal(connectorActivity(c2), "FAULT");
  });

  test("không có biến cố ngẫu nhiên thì cảm biến giữ nguyên", () => {
    const cp = point();
    const c = connector({}, { cablePlugged: true });
    tick(makeWorld({ chargingPoints: [cp], connectors: [c] }), NEVER);
    assert.equal(cp.sensors.fault, false);
    assert.equal(connectorActivity(c), "PLUGGED");
  });

  test("trụ mất mạng / hỏng là 2 việc độc lập; mất mạng thì tình trạng là OFFLINE", () => {
    const cp = point();
    tick(makeWorld({ chargingPoints: [cp] }), 0.004);
    assert.equal(cp.sensors.fault, true);
    assert.equal(cp.sensors.online, false);
    assert.equal(chargingPointActivity(cp), "OFFLINE");
  });

  test("trụ mất mạng thì có mạng lại", () => {
    const cp = point({ online: false });
    tick(makeWorld({ chargingPoints: [cp] }), 0.04);
    assert.equal(chargingPointActivity(cp), "OK");
  });

  test("cổng được sửa thì trống hẳn (rút cáp)", () => {
    const c = connector({}, { fault: true, cablePlugged: true });
    tick(makeWorld({ chargingPoints: [point()], connectors: [c] }), 0.1);
    assert.equal(connectorActivity(c), "FREE");
    assert.equal(c.sensors.cablePlugged, false);
  });

  test("cổng đang có xe hệ thống cắm thì không bị cắm/rút ngẫu nhiên", () => {
    const c = connector({}, { cablePlugged: true, powerFlowing: true });
    const v = vehicle({}, { pluggedConnectorId: "c1", batteryPercent: 50 });
    tick(makeWorld({ chargingPoints: [point()], connectors: [c], vehicles: [v] }), 0.03);
    assert.equal(connectorActivity(c), "CHARGING");
  });

  test("xe cá nhân: cắm cáp -> có dòng -> rút", () => {
    const c = connector();
    const world = makeWorld({ chargingPoints: [point()], connectors: [c] });
    tick(world, 0.04);
    assert.equal(connectorActivity(c), "PLUGGED");
    tick(world, 0.04);
    assert.equal(connectorActivity(c), "CHARGING");
    tick(world, 0.04);
    assert.equal(connectorActivity(c), "FREE");
  });
});

describe("xe", () => {
  test("pin < 20 thì cắm vào cổng trống, cùng hub, đúng chuẩn", () => {
    const wrongType = connector({ id: "c0", plugType: "DC_FAST" });
    const otherHub = connector({ id: "c2", chargingPointId: "cp2" });
    const ok = connector({ id: "c3" });
    const v = vehicle({ batteryPercent: 15 });
    tick(makeWorld({ chargingPoints: [point(), point({ id: "cp2", hubId: "hub-2" })], connectors: [wrongType, otherHub, ok], vehicles: [v] }), NEVER);

    assert.equal(vehicleActivity(v), "CHARGING");
    assert.equal(v.sensors.pluggedConnectorId, "c3");
    assert.equal(connectorActivity(ok), "CHARGING");
    assert.equal(connectorActivity(wrongType), "FREE");
  });

  test("pin < 20 mà không có cổng trống thì vẫn đỗ", () => {
    const v = vehicle({ batteryPercent: 15 });
    tick(makeWorld({ chargingPoints: [point()], connectors: [connector({}, { cablePlugged: true })], vehicles: [v] }), NEVER);
    assert.equal(vehicleActivity(v), "PARKED");
  });

  test("sạc: công suất = min(xe, cổng), 5 phút giả lập mỗi tick", () => {
    const v = vehicle({ batteryPercent: 15 }, { pluggedConnectorId: "c1" });
    tick(makeWorld({ chargingPoints: [point()], connectors: [connector({}, { cablePlugged: true, powerFlowing: true })], vehicles: [v] }), NEVER);
    assert.equal(v.sensors.batteryPercent, 19.17);
    assert.equal(vehicleActivity(v), "CHARGING");
  });

  test("sạc tới >= 90% thì rút cáp, cổng trống lại", () => {
    const c = connector({}, { cablePlugged: true, powerFlowing: true });
    const v = vehicle({ batteryPercent: 88 }, { pluggedConnectorId: "c1" });
    tick(makeWorld({ chargingPoints: [point()], connectors: [c], vehicles: [v] }), NEVER);
    assert.equal(vehicleActivity(v), "PARKED");
    assert.equal(v.sensors.pluggedConnectorId, null);
    assert.equal(connectorActivity(c), "FREE");
  });

  test("cổng hỏng giữa lúc sạc thì ngắt sạc, cổng vẫn hỏng", () => {
    const c = connector({}, { fault: true, cablePlugged: true });
    const v = vehicle({ batteryPercent: 50 }, { pluggedConnectorId: "c1" });
    tick(makeWorld({ chargingPoints: [point()], connectors: [c], vehicles: [v] }), NEVER);
    assert.equal(vehicleActivity(v), "PARKED");
    assert.equal(v.sensors.batteryPercent, 50);
    assert.equal(connectorActivity(c), "FAULT");
  });

  test("có người lấy xe thì mở khoá, rời ô; ô trống lại", () => {
    const v = vehicle();
    const p = space({ occupied: true });
    tick(makeWorld({ vehicles: [v], parkingSpaces: [p] }), 0.05);
    assert.equal(vehicleActivity(v), "RIDING");
    assert.equal(v.sensors.locked, false);
    assert.equal(v.sensors.dockedSpaceId, null);
    assert.equal(p.sensors.occupied, false);
  });

  test("đang chạy thì hao pin theo quãng đường", () => {
    const v = riding({ batteryPercent: 50 });
    tick(makeWorld({ vehicles: [v] }), 0.5);
    assert.equal(v.sensors.speedKmh, 17.5);
    assert.equal(v.sensors.odometerKm, 1.46);
    assert.equal(v.sensors.batteryPercent, 47.08);
    assert.equal(vehicleActivity(v), "RIDING");
  });

  test("pin không âm", () => {
    const v = riding({ batteryPercent: 1 });
    tick(makeWorld({ vehicles: [v] }), 0.5);
    assert.equal(v.sensors.batteryPercent, 0);
  });

  test("trả xe vào ô trống đúng loại xe, không vào ô private", () => {
    const priv = space({ id: "p0", usage: "private" });
    const wrongKind = space({ id: "p1", allowedKind: "E_MOTORCYCLE" });
    const taken = space({ id: "p2" });
    const free = space({ id: "p3", usage: "flexible" });
    const parked = vehicle({ id: "v2", dockedSpaceId: "p2" });
    const v = riding({}, { position: { lat: 0, lng: 0 }, speedKmh: 20 });
    tick(makeWorld({ vehicles: [parked, v], parkingSpaces: [priv, wrongKind, taken, free] }), 0.1);

    assert.equal(vehicleActivity(v), "PARKED");
    assert.equal(v.sensors.dockedSpaceId, "p3");
    assert.deepEqual(v.sensors.position, HUB_POS);
    assert.equal(v.sensors.speedKmh, 0);
    assert.equal(free.sensors.occupied, true);
  });

  test("hết chỗ thì chạy tiếp", () => {
    const v = riding();
    tick(makeWorld({ vehicles: [v], parkingSpaces: [space({ allowedKind: "E_MOTORCYCLE" })] }), 0.1);
    assert.equal(vehicleActivity(v), "RIDING");
  });

  test("xe retired thì luật không động vào", () => {
    const v = vehicle({ batteryPercent: 5, retired: true });
    const before = structuredClone(v);
    tick(makeWorld({ chargingPoints: [point()], connectors: [connector()], vehicles: [v] }), 0.001);
    assert.deepEqual(v, before);
    assert.equal(vehicleActivity(v), "RETIRED");
  });

  test("pin < 20 không cắm vào cổng của trụ mất mạng", () => {
    const v = vehicle({ batteryPercent: 15 });
    const c = connector();
    tick(makeWorld({ chargingPoints: [point({ online: false })], connectors: [c], vehicles: [v] }), NEVER);
    assert.equal(vehicleActivity(v), "PARKED");
    assert.equal(connectorActivity(c), "FREE");
  });
});

describe("xe lỗi", () => {
  test("xe đang đỗ tự chẩn đoán ra lỗi -> FAULT, vẫn ở ô", () => {
    const v = vehicle();
    tick(makeWorld({ vehicles: [v] }), 0.001);
    assert.equal(vehicleActivity(v), "FAULT");
    assert.equal(v.sensors.dockedSpaceId, "p1");
  });

  test("xe lỗi không cho thuê; sửa xong thì đỗ lại bình thường", () => {
    const v = vehicle({ fault: true });
    const world = makeWorld({ vehicles: [v] });
    tick(world, 0.06);
    assert.equal(vehicleActivity(v), "FAULT");
    tick(world, 0.04);
    assert.equal(vehicleActivity(v), "PARKED");
  });
});

describe("xe điều phối", () => {
  const HUB2_POS = { lat: 10.8, lng: 106.8 };
  const target = (extra = {}) => space({ id: "p9", hubId: "hub-2", slotCode: "P-B01", ...extra });

  test("nhận lệnh: giữ ô trống ở hub khác, rời ô, vẫn khoá", () => {
    const v = vehicle();
    const p1 = space({ occupied: true });
    const sameHub = space({ id: "p2" });
    tick(makeWorld({ vehicles: [v], parkingSpaces: [p1, sameHub, target()] }), 0.009);
    assert.equal(vehicleActivity(v), "RELOCATING");
    assert.equal(v.sensors.relocateTargetSpaceId, "p9");
    assert.equal(v.sensors.dockedSpaceId, null);
    assert.equal(v.sensors.locked, true);
    assert.equal(p1.sensors.occupied, false);
  });

  test("được chở dần về hub đích: không hao pin, không tăng odo; tới nơi thì vào ô đích", () => {
    const v = vehicle({ dockedSpaceId: null, batteryPercent: 60 }, { relocateTargetSpaceId: "p9" });
    const p9 = target();
    const world = makeWorld({ vehicles: [v], parkingSpaces: [space(), p9] });

    tick(world, NEVER);
    assert.equal(vehicleActivity(v), "RELOCATING");
    assert.equal(v.sensors.speedKmh, 30);
    assert.notDeepEqual(v.sensors.position, HUB_POS);

    for (let i = 0; i < 10 && v.sensors.relocateTargetSpaceId; i++) tick(world, NEVER);
    assert.equal(vehicleActivity(v), "PARKED");
    assert.equal(v.sensors.dockedSpaceId, "p9");
    assert.deepEqual(v.sensors.position, HUB2_POS);
    assert.equal(v.sensors.speedKmh, 0);
    assert.equal(v.sensors.batteryPercent, 60);
    assert.equal(v.sensors.odometerKm, 0);
    assert.equal(p9.sensors.occupied, true);
  });

  test("tới nơi mà ô đích hỏng cảm biến thì vào ô trống khác cùng hub", () => {
    const v = vehicle({ dockedSpaceId: null, position: HUB2_POS }, { relocateTargetSpaceId: "p9" });
    const other = space({ id: "p10", hubId: "hub-2" });
    tick(makeWorld({ vehicles: [v], parkingSpaces: [space(), target({ fault: true }), other] }), NEVER);
    assert.equal(v.sensors.dockedSpaceId, "p10");
    assert.equal(v.sensors.relocateTargetSpaceId, null);
  });

  test("xe trả về không vào ô đã được giữ cho xe điều phối, không vào ô hỏng cảm biến", () => {
    const relocating = vehicle({ id: "v2", dockedSpaceId: null, position: { lat: 0, lng: 0 } }, { relocateTargetSpaceId: "pR" });
    const v = riding();
    const spaces = [space({ id: "pF", fault: true }), space({ id: "pR" }), space({ id: "pOK" })];
    tick(makeWorld({ vehicles: [relocating, v], parkingSpaces: spaces }), 0.1);
    assert.equal(v.sensors.dockedSpaceId, "pOK");
  });
});

describe("ô đỗ", () => {
  test("ô cho xe hệ thống: occupied khi và chỉ khi có xe đỗ", () => {
    const p1 = space({ id: "p1" });
    const p2 = space({ id: "p2", occupied: true });
    tick(makeWorld({ parkingSpaces: [p1, p2], vehicles: [vehicle({ dockedSpaceId: "p1" })] }), NEVER);
    assert.equal(p1.sensors.occupied, true);
    assert.equal(p2.sensors.occupied, false);
  });

  test("cảm biến ô hỏng: đo xong tick đó mới hỏng, sau đó giữ số đo cuối", () => {
    const p = space();
    const v = vehicle();
    const world = makeWorld({ parkingSpaces: [p], vehicles: [v] });
    tick(world, 0.004);
    assert.equal(parkingSpaceActivity(p), "FAULT");
    assert.equal(p.sensors.occupied, true);

    v.sensors.dockedSpaceId = null;
    v.sensors.locked = false;
    tick(world, NEVER);
    assert.equal(p.sensors.occupied, true);
  });

  test("cảm biến ô hỏng thì được sửa", () => {
    const p = space({ fault: true });
    tick(makeWorld({ parkingSpaces: [p] }), 0.05);
    assert.equal(parkingSpaceActivity(p), "FREE");
  });

  test("ô private: xe cá nhân ra / vào ngẫu nhiên", () => {
    const free = space({ id: "p1", usage: "private" });
    const busy = space({ id: "p2", usage: "private", occupied: true });
    tick(makeWorld({ parkingSpaces: [free, busy] }), 0.05);
    assert.equal(free.sensors.occupied, true);
    assert.equal(busy.sensors.occupied, false);
  });
});
