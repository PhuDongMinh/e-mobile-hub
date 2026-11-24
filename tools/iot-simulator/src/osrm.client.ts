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
