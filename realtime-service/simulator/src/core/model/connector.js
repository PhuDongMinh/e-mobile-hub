// @ts-check

/**
 * Số đo cảm biến của cổng sạc.
 * @typedef {Object} ConnectorSensors
 * @property {boolean} cablePlugged   có cáp cắm vào
 * @property {boolean} powerFlowing   đang có dòng điện
 * @property {boolean} fault
 */

/**
 * @typedef {Object} Connector
 * @property {string} id
 * @property {string} chargingPointId
 * @property {number} number                 số thứ tự cổng trên trụ
 * @property {string} plugType               chuẩn cắm, phải khớp VehicleType.plugType
 * @property {number} maxOutputKw
 * @property {string | null} parkingSpaceId  ô mà cáp của cổng với tới (nếu có)
 * @property {ConnectorSensors} sensors
 */

/**
 * @param {{ id: string, chargingPointId: string, number: number, plugType: string, maxOutputKw: number, parkingSpaceId?: string | null }} props
 * @returns {Connector}
 */
export function createConnector({ id, chargingPointId, number, plugType, maxOutputKw, parkingSpaceId = null }) {
  return {
    id,
    chargingPointId,
    number,
    plugType,
    maxOutputKw,
    parkingSpaceId,
    sensors: { cablePlugged: false, powerFlowing: false, fault: false },
  };
}

/** @typedef {"FAULT" | "CHARGING" | "PLUGGED" | "FREE"} ConnectorActivity */

/**
 * Cổng đang ở tình trạng nào, suy ra từ cảm biến.
 * @param {Connector} connector
 * @returns {ConnectorActivity}
 */
export function connectorActivity(connector) {
  const s = connector.sensors;
  if (s.fault) return "FAULT";
  if (s.powerFlowing) return "CHARGING";
  if (s.cablePlugged) return "PLUGGED";
  return "FREE";
}

/**
 * Rút cáp, ngắt dòng. Lỗi phần cứng (fault) giữ nguyên.
 * @param {Connector} connector
 */
export function unplug(connector) {
  connector.sensors.cablePlugged = false;
  connector.sensors.powerFlowing = false;
}
