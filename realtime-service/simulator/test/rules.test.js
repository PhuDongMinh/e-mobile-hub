// Test luật vật lý trong rules.js. Math.random được mock để kết quả cố định:
//   NEVER (0.999) -> mọi chance(p) đều false, không có gì ngẫu nhiên xảy ra.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { updateAll } from "../src/rules.js";

const NEVER = 0.999;
const HUB = "hub-1";
const hubs = new Map([[HUB, { lat: 10.7726, lng: 106.658 }]]);

const chargingPoint = (extra) => ({ type: "charging_point", id: "cp1", status: "OPERATIONAL", ...extra });
const connector = (extra) => ({
  type: "connector", id: "c1", hubId: HUB, chargingPointId: "cp1", status: "AVAILABLE",
  connectorType: "AC", maxOutputPowerKw: 3.7, vehicleId: null, ...extra,
});
// E-bike: 0.5 kWh, 50 km, sạc tối đa 0.25 kW
const vehicle = (extra) => ({
  type: "vehicle", id: "v1", hubId: HUB, status: "AVAILABLE", battery: 80, category: "E_BIKE",
  connectorType: "AC", batteryCapacityKwh: 0.5, maxRangeKm: 50, maxChargingPowerKw: 0.25,
  speedKmh: 0, totalDistanceKm: 0, lat: 10.7726, lng: 106.658, parkingSpaceId: "p1", connectorId: null, ...extra,
});
const parking = (extra) => ({
  type: "parking_space", id: "p1", hubId: HUB, status: "AVAILABLE",
  allocationType: "SHARED_ONLY", allowedVehicleType: "E_BIKE", ...extra,
});

const random = (t, value) => t.mock.method(Math, "random", () => value);

describe("trụ sạc + connector", () => {
  test("trụ FAULTED thì mọi connector của trụ FAULTED theo", (t) => {
    random(t, NEVER);
    const cp = chargingPoint({ status: "FAULTED" });
    const c1 = connector({ id: "c1", status: "CHARGING" });
    const c2 = connector({ id: "c2", status: "AVAILABLE" });
    updateAll([cp, c1, c2], hubs);
    assert.equal(c1.status, "FAULTED");
    assert.equal(c2.status, "FAULTED");
  });

  test("không có biến cố ngẫu nhiên thì trạng thái giữ nguyên", (t) => {
    random(t, NEVER);
    const cp = chargingPoint();
    const c = connector({ status: "OCCUPIED" });
    updateAll([cp, c], hubs);
    assert.equal(cp.status, "OPERATIONAL");
    assert.equal(c.status, "OCCUPIED");
  });

  test("connector đang có xe hệ thống cắm thì không bị cắm/rút ngẫu nhiên", (t) => {
    random(t, 0.03); // > 2% hỏng, < 5% cắm cáp
    const c = connector({ status: "AVAILABLE", vehicleId: "vX" });
    updateAll([chargingPoint(), c], hubs);
    assert.equal(c.status, "AVAILABLE");
  });
});

describe("xe", () => {
  test("pin < 20 thì cắm vào connector rảnh, cùng hub, đúng chuẩn", (t) => {
    random(t, NEVER);
    const wrongType = connector({ id: "c0", connectorType: "DC" });
    const otherHub = connector({ id: "c2", hubId: "hub-2" });
    const ok = connector({ id: "c3" });
    const v = vehicle({ battery: 15 });
    updateAll([chargingPoint(), wrongType, otherHub, ok, v], hubs);

    assert.equal(v.status, "CHARGING");
    assert.equal(v.connectorId, "c3");
    assert.equal(ok.vehicleId, "v1");
    assert.equal(ok.status, "CHARGING");
    assert.equal(wrongType.vehicleId, null);
  });

  test("pin < 20 mà không có cổng thì vẫn AVAILABLE", (t) => {
    random(t, NEVER);
    const v = vehicle({ battery: 15 });
    updateAll([chargingPoint(), connector({ status: "OCCUPIED" }), v], hubs);
    assert.equal(v.status, "AVAILABLE");
  });

  test("sạc: công suất = min(xe, cổng), 5 phút giả lập mỗi tick", (t) => {
    random(t, NEVER);
    const c = connector({ status: "CHARGING", vehicleId: "v1" });
    const v = vehicle({ status: "CHARGING", battery: 15, connectorId: "c1" });
    updateAll([chargingPoint(), c, v], hubs);
    // 0.25 kW * (5/60) h / 0.5 kWh * 100 = 4.17%
    assert.equal(v.battery, 19.17);
    assert.equal(v.status, "CHARGING");
  });

  test("sạc tới >= 90% thì rút cáp, cổng rảnh lại", (t) => {
    random(t, NEVER);
    const c = connector({ status: "CHARGING", vehicleId: "v1" });
    const v = vehicle({ status: "CHARGING", battery: 88, connectorId: "c1" });
    updateAll([chargingPoint(), c, v], hubs);
    assert.equal(v.status, "AVAILABLE");
    assert.equal(v.connectorId, null);
    assert.equal(c.vehicleId, null);
    assert.equal(c.status, "AVAILABLE");
  });

  test("cổng hỏng giữa lúc sạc thì ngắt sạc, cổng vẫn FAULTED", (t) => {
    random(t, NEVER);
    const c = connector({ status: "FAULTED", vehicleId: "v1" });
    const v = vehicle({ status: "CHARGING", battery: 50, connectorId: "c1" });
    updateAll([chargingPoint(), c, v], hubs);
    assert.equal(v.status, "AVAILABLE");
    assert.equal(v.battery, 50);
    assert.equal(c.status, "FAULTED");
    assert.equal(c.vehicleId, null);
  });

  test("có người lấy xe thì IN_USE, rời hub và ô đỗ", (t) => {
    random(t, 0.05); // chance(0.1) đúng
    const v = vehicle();
    const p = parking();
    updateAll([v, p], hubs);
    assert.equal(v.status, "IN_USE");
    assert.equal(v.hubId, null);
    assert.equal(v.parkingSpaceId, null);
    assert.equal(p.status, "AVAILABLE");
  });

  test("đang chạy thì hao pin theo quãng đường", (t) => {
    random(t, 0.5); // tốc độ 17.5 km/h, không trả xe, không đổi vị trí
    const v = vehicle({ status: "IN_USE", hubId: null, parkingSpaceId: null, battery: 50 });
    updateAll([v], hubs);
    // 17.5 km/h * 5/60 h = 1.4583 km -> 2.92% của 50 km
    assert.equal(v.speedKmh, 17.5);
    assert.equal(v.totalDistanceKm, 1.46);
    assert.equal(v.battery, 47.08);
    assert.equal(v.status, "IN_USE");
  });

  test("pin không âm", (t) => {
    random(t, 0.5);
    const v = vehicle({ status: "IN_USE", hubId: null, parkingSpaceId: null, battery: 1 });
    updateAll([v], hubs);
    assert.equal(v.battery, 0);
  });

  test("trả xe vào ô trống đúng loại xe, không vào ô PRIVATE_ONLY", (t) => {
    random(t, 0.1); // chance(0.2) đúng -> trả xe; pick lấy phần tử đầu
    const priv = parking({ id: "p0", allocationType: "PRIVATE_ONLY" });
    const wrongType = parking({ id: "p1", allowedVehicleType: "E_MOTORCYCLE" });
    const taken = parking({ id: "p2" });
    const free = parking({ id: "p3", allocationType: "FLEXIBLE" });
    const parked = vehicle({ id: "v2", parkingSpaceId: "p2", battery: 80 });
    const v = vehicle({ status: "IN_USE", hubId: null, parkingSpaceId: null, lat: 0, lng: 0 });
    updateAll([priv, wrongType, taken, free, parked, v], hubs);

    assert.equal(v.status, "AVAILABLE");
    assert.equal(v.parkingSpaceId, "p3");
    assert.equal(v.hubId, HUB);
    assert.equal(v.lat, 10.7726);
    assert.equal(v.speedKmh, 0);
    assert.equal(free.status, "OCCUPIED");
  });

  test("hết chỗ thì chạy tiếp", (t) => {
    random(t, 0.1);
    const v = vehicle({ status: "IN_USE", hubId: null, parkingSpaceId: null });
    updateAll([v, parking({ allowedVehicleType: "E_MOTORCYCLE" })], hubs);
    assert.equal(v.status, "IN_USE");
  });
});

describe("ô đỗ", () => {
  test("ô cho xe hệ thống: OCCUPIED khi và chỉ khi có xe đỗ", (t) => {
    random(t, NEVER);
    const p1 = parking({ id: "p1", status: "AVAILABLE" });
    const p2 = parking({ id: "p2", status: "OCCUPIED" });
    updateAll([p1, p2, vehicle({ parkingSpaceId: "p1" })], hubs);
    assert.equal(p1.status, "OCCUPIED");
    assert.equal(p2.status, "AVAILABLE");
  });
});
