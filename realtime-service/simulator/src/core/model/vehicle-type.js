// @ts-check

/** @typedef {"E_BIKE" | "E_MOTORCYCLE" | "E_CAR"} VehicleKind */

/**
 * Thông số vật lý của 1 dòng xe, dùng để tính hao pin và tốc độ sạc.
 * @typedef {Object} VehicleType
 * @property {string} id
 * @property {VehicleKind} kind
 * @property {number} batteryKwh    dung lượng pin
 * @property {number} rangeKm       quãng đường khi pin 100%
 * @property {number} maxChargeKw   công suất sạc tối đa xe nhận được
 * @property {string} plugType      chuẩn cắm, phải khớp Connector.plugType
 */

/**
 * @param {VehicleType} props
 * @returns {VehicleType}
 */
export function createVehicleType({ id, kind, batteryKwh, rangeKm, maxChargeKw, plugType }) {
  return { id, kind, batteryKwh, rangeKm, maxChargeKw, plugType };
}
