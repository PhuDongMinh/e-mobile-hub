// @ts-check

/** @typedef {import("./vehicle-type.js").VehicleKind} VehicleKind */

/**
 * Ô dành cho ai: xe hệ thống (shared), xe cá nhân (private), hoặc cả hai (flexible).
 * Xe hệ thống chỉ được trả vào ô shared / flexible.
 * @typedef {"shared" | "private" | "flexible"} SpaceUsage
 */

/**
 * Số đo cảm biến của ô đỗ.
 * @typedef {Object} ParkingSpaceSensors
 * @property {boolean} occupied   có vật đỗ; khi cảm biến hỏng thì giữ số đo cuối
 * @property {boolean} fault      cảm biến ô hỏng: không nhận xe mới cho tới khi sửa
 */

/**
 * @typedef {Object} ParkingSpace
 * @property {string} id
 * @property {string} hubId
 * @property {string} slotCode          VD: "P-A01"
 * @property {VehicleKind} allowedKind
 * @property {SpaceUsage} usage
 * @property {ParkingSpaceSensors} sensors
 */

/**
 * @param {{ id: string, hubId: string, slotCode: string, allowedKind: VehicleKind, usage: SpaceUsage, occupied?: boolean, fault?: boolean }} props
 * @returns {ParkingSpace}
 */
export function createParkingSpace({ id, hubId, slotCode, allowedKind, usage, occupied = false, fault = false }) {
  return { id, hubId, slotCode, allowedKind, usage, sensors: { occupied, fault } };
}

/** @typedef {"FAULT" | "OCCUPIED" | "FREE"} ParkingSpaceActivity */

/**
 * Ô đang ở tình trạng nào, suy ra từ cảm biến.
 * @param {ParkingSpace} space
 * @returns {ParkingSpaceActivity}
 */
export function parkingSpaceActivity(space) {
  if (space.sensors.fault) return "FAULT";
  return space.sensors.occupied ? "OCCUPIED" : "FREE";
}
