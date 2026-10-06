// Luật vật lý của thiết bị. Simulator chỉ giả lập những gì CẢM BIẾN đo được.
// Trạng thái nghiệp vụ (RESERVED, MAINTENANCE, INACTIVE, OFFLINE...) do Backend / Processor quyết.

// chance(0.1) = 10% khả năng trả về true
const chance = (p) => Math.random() < p;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const round2 = (x) => Math.round(x * 100) / 100;
const round6 = (x) => Math.round(x * 1e6) / 1e6;

// Mỗi tick tương ứng bao nhiêu phút "giả lập" (tick 5s thật = 5 phút giả lập -> demo nhanh)
const MINUTES_PER_TICK = Number(process.env.SIM_MINUTES_PER_TICK ?? 5);

// Cập nhật TẤT CẢ thiết bị cho 1 tick.
// Phải chạy theo thứ tự vì thiết bị phụ thuộc nhau:
//   trụ sạc -> connector -> xe -> ô đỗ
// what-if truyền minutesPerTick riêng để mô phỏng nhanh hơn.
export function updateAll(devices, hubs, { minutesPerTick = MINUTES_PER_TICK } = {}) {
  const hoursPerTick = minutesPerTick / 60;
  const of = (type) => devices.filter((d) => d.type === type);
  const byId = new Map(devices.map((d) => [d.id, d]));

  for (const cp of of("charging_point")) updateChargingPoint(cp);
  for (const c of of("connector")) updateConnector(c, byId);
  for (const v of of("vehicle")) updateVehicle(v, devices, byId, hubs, hoursPerTick);
  for (const p of of("parking_space")) updateParking(p, devices);
}

// ---------- Trụ sạc: OPERATIONAL <-> FAULTED ----------
function updateChargingPoint(cp) {
  if (cp.status === "OPERATIONAL" && chance(0.01)) cp.status = "FAULTED";  // 1% sập cả trụ
  else if (cp.status === "FAULTED" && chance(0.1)) cp.status = "OPERATIONAL";
}

// ---------- Connector: AVAILABLE / OCCUPIED / CHARGING / FAULTED ----------
function updateConnector(c, byId) {
  const point = byId.get(c.chargingPointId);

  // Trụ hỏng -> mọi cổng của trụ hỏng theo
  if (point.status === "FAULTED") {
    c.status = "FAULTED";
    return;
  }

  if (c.status === "FAULTED") {
    if (chance(0.2)) c.status = "AVAILABLE";        // được sua 20%/tick
    return;
  }
  if (chance(0.02)) {
    c.status = "FAULTED";                           // 2% cổng hỏng
    return;
  }

  // Cổng đang có xe hệ thống cắm -> do luật của xe điều khiển, không random
  if (c.vehicleId) return;

  // Còn lại: xe cá nhân cắm/rút ngẫu nhiên
  if (c.status === "AVAILABLE" && chance(0.05)) c.status = "OCCUPIED";     // cắm cáp
  else if (c.status === "OCCUPIED" && chance(0.5)) c.status = "CHARGING";  // bắt đầu có dòng
  else if (c.status === "CHARGING" && chance(0.1)) c.status = "AVAILABLE"; // sạc xong, rút cáp
}

// ---------- Xe: AVAILABLE / IN_USE / CHARGING ----------
function updateVehicle(v, devices, byId, hubs, hoursPerTick) {
  if (v.status === "AVAILABLE") {
    if (v.battery < 20) startCharging(v, devices);
    else if (chance(0.1)) startTrip(v);              // 10% có người lấy xe
  } else if (v.status === "IN_USE") {
    drive(v, hoursPerTick);
    if (chance(0.2)) endTrip(v, devices, hubs);       // 20% trả xe
  } else if (v.status === "CHARGING") {
    charge(v, byId, hoursPerTick);
  }
}

function startTrip(v) {
  v.status = "IN_USE";
  v.hubId = null;              // giống DB: current_hub_id = NULL khi đang chạy
  v.parkingSpaceId = null;
}

// Hao pin theo quãng đường: 100% pin = maxRangeKm
function drive(v, hoursPerTick) {
  v.speedKmh = 10 + Math.random() * 15;              // 10–25 km/h
  const km = v.speedKmh * hoursPerTick;
  v.battery = round2(Math.max(0, v.battery - (km / v.maxRangeKm) * 100));
  v.totalDistanceKm = round2(v.totalDistanceKm + km);
  // Đi lòng vòng quanh vị trí cũ (~ vài trăm mét)
  v.lat = round6(v.lat + (Math.random() - 0.5) * 0.004);
  v.lng = round6(v.lng + (Math.random() - 0.5) * 0.004);
}

// Trả xe vào 1 ô SHARED_ONLY / FLEXIBLE còn trống, đúng loại xe, ở hub bất kỳ
function endTrip(v, devices, hubs) {
  const space = pick(
    devices.filter(
      (p) =>
        p.type === "parking_space" &&
        p.allocationType !== "PRIVATE_ONLY" &&
        p.allowedVehicleType === v.category &&
        !devices.some((x) => x.type === "vehicle" && x.parkingSpaceId === p.id),
    ),
  );
  if (!space) return;                                // hết chỗ -> chạy tiếp, tick sau thử lại

  const hub = hubs.get(space.hubId);
  v.status = "AVAILABLE";
  v.hubId = space.hubId;
  v.parkingSpaceId = space.id;
  v.lat = hub.lat;
  v.lng = hub.lng;
  v.speedKmh = 0;
}

// Pin yếu -> tìm cổng rảnh, cùng hub, đúng chuẩn cắm
function startCharging(v, devices) {
  const connector = devices.find(
    (c) =>
      c.type === "connector" &&
      c.hubId === v.hubId &&
      c.status === "AVAILABLE" &&
      c.connectorType === v.connectorType,
  );
  if (!connector) return;                            // không có cổng -> vẫn AVAILABLE, pin yếu (cảnh báo LOW_BATTERY)

  v.status = "CHARGING";
  v.connectorId = connector.id;
  connector.vehicleId = v.id;
  connector.status = "CHARGING";
}

// Sạc: công suất = min(xe nhận được, cổng cấp được)
function charge(v, byId, hoursPerTick) {
  const c = byId.get(v.connectorId);

  if (c.status === "FAULTED") {                      // cổng hỏng giữa chừng -> ngắt sạc
    stopCharging(v, c);
    return;
  }

  const kw = Math.min(v.maxChargingPowerKw, c.maxOutputPowerKw);
  v.battery = round2(Math.min(100, v.battery + ((kw * hoursPerTick) / v.batteryCapacityKwh) * 100));
  if (v.battery >= 90) stopCharging(v, c);
}

function stopCharging(v, c) {
  v.status = "AVAILABLE";
  v.connectorId = null;
  c.vehicleId = null;
  if (c.status !== "FAULTED") c.status = "AVAILABLE";
}

// ---------- Ô đỗ: AVAILABLE / OCCUPIED (cảm biến) ----------
function updateParking(p, devices) {
  if (p.allocationType === "PRIVATE_ONLY") {
    // Xe cá nhân ra/vào ngẫu nhiên
    if (p.status === "AVAILABLE" && chance(0.1)) p.status = "OCCUPIED";
    else if (p.status === "OCCUPIED" && chance(0.1)) p.status = "AVAILABLE";
    return;
  }
  // Ô cho xe hệ thống: có xe đang đỗ ở đây thì OCCUPIED
  const hasVehicle = devices.some((v) => v.type === "vehicle" && v.parkingSpaceId === p.id);
  p.status = hasVehicle ? "OCCUPIED" : "AVAILABLE";
}