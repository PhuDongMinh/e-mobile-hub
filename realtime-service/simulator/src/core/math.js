export const round2 = (x) => Math.round(x * 100) / 100;
export const round6 = (x) => Math.round(x * 1e6) / 1e6;

const KM_PER_DEGREE = 111.32;
export function distanceKm(a, b) {
  const dLat = b.lat - a.lat;
  const dLng = (b.lng - a.lng) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot(dLat, dLng) * KM_PER_DEGREE;
}
