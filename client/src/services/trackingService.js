import { useEffect, useState } from 'react';
import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import apiClient from './apiClient.js';

const POLL_MS = 2000;

/** Đường đi của từng chuyến không đổi trong suốt chuyến, nên chỉ tải một lần rồi giữ lại. */
const pathCache = new Map();

/** Quãng đường cộng dồn (xấp xỉ phẳng, đủ để chia đoạn đã đi / chưa đi). */
function withCumulative(path) {
  const cumulative = [0];
  for (let i = 1; i < path.length; i++) {
    const [lat1, lng1] = path[i - 1];
    const [lat2, lng2] = path[i];
    const dx = (lng2 - lng1) * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
    cumulative.push(cumulative[i - 1] + Math.hypot(lat2 - lat1, dx));
  }
  return { path, cumulative };
}

/** Chỉ số điểm đầu tiên của tuyến nằm sau vị trí hiện tại. */
function splitIndex({ cumulative }, progress) {
  const target = progress * (cumulative[cumulative.length - 1] ?? 0);
  const i = cumulative.findIndex((d) => d > target);
  return i === -1 ? cumulative.length : i;
}

async function fetchPath(tripId) {
  if (!pathCache.has(tripId)) {
    const promise = apiClient(API_V1_ROUTES.TRACKING.TRIP_ROUTE(tripId))
      .then((res) => withCumulative(res.data?.path ?? []))
      .catch((err) => {
        pathCache.delete(tripId);
        throw err;
      });
    pathCache.set(tripId, promise);
  }
  return pathCache.get(tripId);
}

/**
 * Các xe đang chạy theo tuyến (module tracking của backend), làm mới mỗi 2 giây.
 * Mỗi phần tử: { tripId, vehicleId, startHubId, endHubId, position: {lat,lng}, path: [[lat,lng]], splitIndex, progress, speedKmh, batterySoc, distanceM, durationS }.
 * `splitIndex`: path.slice(0, splitIndex) là đoạn đã đi.
 */
export function useTrackedTrips(intervalMs = POLL_MS) {
  const [trips, setTrips] = useState([]);

  useEffect(() => {
    let cancelled = false;
    let timer;

    async function poll() {
      try {
        const list = (await apiClient(API_V1_ROUTES.TRACKING.TRIPS)).data ?? [];
        const paths = await Promise.all(list.map((t) => fetchPath(t.tripId).catch(() => withCumulative([]))));
        const active = new Set(list.map((t) => t.tripId));
        for (const id of pathCache.keys()) if (!active.has(id)) pathCache.delete(id);
        if (!cancelled) {
          setTrips(list.map((t, i) => ({ ...t, path: paths[i].path, splitIndex: splitIndex(paths[i], t.progress) })));
        }
      } catch {
        if (!cancelled) setTrips([]);
      } finally {
        if (!cancelled) timer = setTimeout(poll, intervalMs);
      }
    }

    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [intervalMs]);

  return trips;
}

export default useTrackedTrips;
