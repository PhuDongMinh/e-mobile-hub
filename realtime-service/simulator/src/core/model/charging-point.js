// @ts-check

/**
 * Số đo cảm biến của trụ sạc.
 * @typedef {Object} ChargingPointSensors
 * @property {boolean} fault    lỗi phần cứng toàn trụ: mọi cổng của trụ hỏng theo
 * @property {boolean} online   còn kết nối mạng; mất mạng thì trụ ngừng gửi telemetry
 */

/**
 * Trụ sạc.
 * @typedef {Object} ChargingPoint
 * @property {string} id
 * @property {string} hubId
 * @property {string} code          VD: "CP-01"
 * @property {number} maxPowerKw
 * @property {ChargingPointSensors} sensors
 */

/**
 * @param {{ id: string, hubId: string, code: string, maxPowerKw: number, fault?: boolean, online?: boolean }} props
 * @returns {ChargingPoint}
 */
export function createChargingPoint({ id, hubId, code, maxPowerKw, fault = false, online = true }) {
  return { id, hubId, code, maxPowerKw, sensors: { fault, online } };
}

/** @typedef {"OFFLINE" | "FAULT" | "OK"} ChargingPointActivity */

/**
 * Trụ đang ở tình trạng nào, suy ra từ cảm biến. Mất mạng thì không biết có lỗi hay không -> OFFLINE.
 * @param {ChargingPoint} point
 * @returns {ChargingPointActivity}
 */
export function chargingPointActivity(point) {
  if (!point.sensors.online) return "OFFLINE";
  if (point.sensors.fault) return "FAULT";
  return "OK";
}
