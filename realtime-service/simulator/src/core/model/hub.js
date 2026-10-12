// @ts-check

/** @typedef {{ lat: number, lng: number }} GeoPoint */

/**
 * Hub: chỉ cần mã và vị trí (để biết xe đang đỗ ở đâu).
 * @typedef {Object} Hub
 * @property {string} id
 * @property {string} code      VD: "HUB_HCMUT"
 * @property {GeoPoint} location
 */

/**
 * @param {{ id: string, code: string, location: GeoPoint }} props
 * @returns {Hub}
 */
export function createHub({ id, code, location }) {
  return { id, code, location: { lat: location.lat, lng: location.lng } };
}
