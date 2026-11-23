// @ts-check

/**
 * @typedef {{ lat: number, lng: number }} LatLng
 *
 * @typedef {object} Route
 * @property {LatLng[]} points
 * @property {number[]} cumulative
 * @property {number} distanceM
 * @property {number} durationS
 */

const EARTH_RADIUS_M = 6371000;

/**
 * @param {LatLng} a
 * @param {LatLng} b
 * @returns {number}
 */
export function haversineM(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/**
 * @param {[number, number][]} coordinates GeoJSON order: [lng, lat]
 * @param {number} durationS
 * @returns {Route}
 */
export function buildRoute(coordinates, durationS) {
  const points = coordinates.map(([lng, lat]) => ({ lat, lng }));
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    cumulative.push(cumulative[i - 1] + haversineM(points[i - 1], points[i]));
  }
  return { points, cumulative, distanceM: cumulative[cumulative.length - 1], durationS };
}

/**
 * @param {Route} route
 * @param {number} meters
 * @returns {LatLng}
 */
export function pointAt(route, meters) {
  const { points, cumulative, distanceM } = route;
  if (meters <= 0) return { ...points[0] };
  if (meters >= distanceM) return { ...points[points.length - 1] };
  let lo = 0;
  let hi = cumulative.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] <= meters) lo = mid;
    else hi = mid;
  }
  const span = cumulative[hi] - cumulative[lo];
  const f = span === 0 ? 0 : (meters - cumulative[lo]) / span;
  return {
    lat: points[lo].lat + (points[hi].lat - points[lo].lat) * f,
    lng: points[lo].lng + (points[hi].lng - points[lo].lng) * f,
  };
}
