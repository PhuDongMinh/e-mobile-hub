export interface LatLng {
  lat: number;
  lng: number;
}

export interface Route {
  points: LatLng[];
  /** Quãng đường cộng dồn (mét) từ điểm đầu tới từng điểm, cùng độ dài với points. */
  cumulative: number[];
  distanceM: number;
  durationS: number;
}

const EARTH_RADIUS_M = 6371000;

/** Khoảng cách (mét) giữa 2 toạ độ trên mặt cầu. */
export function haversineM(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** coordinates theo thứ tự GeoJSON của OSRM: [lng, lat]. */
export function buildRoute(coordinates: [number, number][], durationS: number): Route {
  const points: LatLng[] = coordinates.map(([lng, lat]) => ({ lat, lng }));
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    cumulative.push(cumulative[i - 1]! + haversineM(points[i - 1]!, points[i]!));
  }
  return { points, cumulative, distanceM: cumulative[cumulative.length - 1]!, durationS };
}

/** Toạ độ của xe sau khi đi được `meters` mét dọc tuyến. */
export function pointAt(route: Route, meters: number): LatLng {
  const { points, cumulative, distanceM } = route;
  if (meters <= 0) return { ...points[0]! };
  if (meters >= distanceM) return { ...points[points.length - 1]! };

  // Tìm đoạn [lo, hi] chứa `meters` (cumulative tăng dần nên tìm nhị phân được).
  let lo = 0;
  let hi = cumulative.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid]! <= meters) lo = mid;
    else hi = mid;
  }

  const a = points[lo]!;
  const b = points[hi]!;
  const span = cumulative[hi]! - cumulative[lo]!;
  const f = span === 0 ? 0 : (meters - cumulative[lo]!) / span;
  return {
    lat: a.lat + (b.lat - a.lat) * f,
    lng: a.lng + (b.lng - a.lng) * f,
  };
}
