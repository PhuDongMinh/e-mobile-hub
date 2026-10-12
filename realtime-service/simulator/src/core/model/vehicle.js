// @ts-check

/** @typedef {import("./hub.js").GeoPoint} GeoPoint */

/**
 * Số đo cảm biến của xe.
 * @typedef {Object} VehicleSensors
 * @property {number} batteryPercent           0–100
 * @property {number} odometerKm               tổng quãng đường đã đi
 * @property {GeoPoint} position
 * @property {number} speedKmh
 * @property {boolean} locked                  true = đang khoá, không ai chạy
 * @property {boolean} fault                   xe tự chẩn đoán ra lỗi (pin, động cơ...): không cho thuê
 * @property {string | null} dockedSpaceId     ô đang đỗ; null khi đang chạy / đang được chở đi
 * @property {string | null} pluggedConnectorId cổng đang cắm sạc; null nếu không sạc
 * @property {string | null} relocateTargetSpaceId ô đích của lệnh điều phối đang thực hiện; null nếu không điều phối
 */

/**
 * @typedef {Object} Vehicle
 * @property {string} id
 * @property {string} code            VD: "EB-1001"
 * @property {string} vehicleTypeId
 * @property {boolean} retired        true = đã ngừng khai thác hẳn: luật không động vào
 * @property {VehicleSensors} sensors
 */

/**
 * Xe mới: đang khoá, đỗ ở `dockedSpaceId`, không cắm sạc, đứng yên.
 * @param {{ id: string, code: string, vehicleTypeId: string, position: GeoPoint, dockedSpaceId: string | null,
 *           batteryPercent?: number, odometerKm?: number, retired?: boolean, fault?: boolean }} props
 * @returns {Vehicle}
 */
export function createVehicle({ id, code, vehicleTypeId, position, dockedSpaceId, batteryPercent = 100, odometerKm = 0, retired = false, fault = false }) {
  return {
    id,
    code,
    vehicleTypeId,
    retired,
    sensors: {
      batteryPercent,
      odometerKm,
      position: { lat: position.lat, lng: position.lng },
      speedKmh: 0,
      locked: true,
      fault,
      dockedSpaceId,
      pluggedConnectorId: null,
      relocateTargetSpaceId: null,
    },
  };
}

/** @typedef {"RETIRED" | "FAULT" | "CHARGING" | "RIDING" | "RELOCATING" | "PARKED"} VehicleActivity */

/**
 * Xe đang làm gì, suy ra từ cảm biến.
 * @param {Vehicle} vehicle
 * @returns {VehicleActivity}
 */
export function vehicleActivity(vehicle) {
  const s = vehicle.sensors;
  if (vehicle.retired) return "RETIRED";
  if (s.fault) return "FAULT";
  if (s.pluggedConnectorId) return "CHARGING";
  if (!s.locked) return "RIDING";
  if (!s.dockedSpaceId) return "RELOCATING";
  return "PARKED";
}
