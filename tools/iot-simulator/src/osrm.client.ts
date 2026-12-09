import { buildRoute, type LatLng, type Route } from './geo.ts';

export class OsrmError extends Error {}

export type FetchRoute = (input: LatLng, output: LatLng) => Promise<Route>;

interface OsrmOptions {
  baseUrl: string;
  /** Khoảng cách tối thiểu giữa 2 lần gọi (server demo chỉ cho ~1 request/giây). */
  minGapMs: number;
  fetchImpl?: typeof fetch;
}

export function createOsrmClient({ baseUrl, minGapMs, fetchImpl = fetch }: OsrmOptions): FetchRoute {
  // Hàng đợi: mỗi lần gọi nối vào sau lần trước để các request đi lần lượt, cách nhau minGapMs.
  let queue: Promise<unknown> = Promise.resolve();
  let lastCallAt = 0;

  async function request(input: LatLng, output: LatLng): Promise<Route> {
    const wait = lastCallAt + minGapMs - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastCallAt = Date.now();

    // OSRM nhận toạ độ theo thứ tự lng,lat
    const coords = `${input.lng},${input.lat};${output.lng},${output.lat}`;
    const url = `${baseUrl}/route/v1/driving/${coords}?overview=full&geometries=geojson`;

    let res: Response;
    try {
      res = await fetchImpl(url, { signal: AbortSignal.timeout(10000) });
    } catch (err) {
      throw new OsrmError(`OSRM unreachable: ${err instanceof Error ? err.message : err}`);
    }

    const body: any = await res.json().catch(() => null);
    if (!res.ok || body?.code !== 'Ok' || !body.routes?.length) {
      throw new OsrmError(`OSRM ${res.status}: ${body?.code ?? 'invalid response'} ${body?.message ?? ''}`.trim());
    }

    const best = body.routes[0];
    return buildRoute(best.geometry.coordinates, best.duration);
  }

  return (input, output) => {
    const result = queue.then(() => request(input, output));
    // Lỗi của request này không được làm hỏng các request xếp hàng phía sau.
    queue = result.catch(() => undefined);
    return result;
  };
}

/**
 * Nhớ tuyến theo cặp toạ độ (toạ độ hub nên số tuyến ít); đổi vị trí hub thì tự thành tuyến mới.
 * Lưu cả promise đang chờ để nhiều chuyến cùng tuyến chỉ gọi OSRM một lần; lần gọi lỗi không được nhớ.
 */
export function cacheRoutes(fetchRoute: FetchRoute): FetchRoute {
  const routes = new Map<string, Promise<Route>>();

  return (input, output) => {
    const key = `${input.lat},${input.lng};${output.lat},${output.lng}`;
    const cached = routes.get(key);
    if (cached) return cached;

    const route = fetchRoute(input, output);
    routes.set(key, route);
    route.catch(() => routes.delete(key));
    return route;
  };
}
