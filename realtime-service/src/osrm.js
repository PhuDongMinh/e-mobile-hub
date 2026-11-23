// @ts-check
import { buildRoute } from "./route.js";

/**
 * @typedef {import("./route.js").LatLng} LatLng
 * @typedef {import("./route.js").Route} Route
 * @typedef {(input: LatLng, output: LatLng) => Promise<Route>} FetchRoute
 */

export class OsrmError extends Error {}

/**
 * @param {object} options
 * @param {string} options.baseUrl
 * @param {number} options.minGapMs
 * @param {typeof fetch} [options.fetchImpl]
 * @returns {FetchRoute}
 */
export function createOsrmClient({ baseUrl, minGapMs, fetchImpl = fetch }) {
  /** @type {Promise<unknown>} */
  let queue = Promise.resolve();
  let lastCallAt = 0;

  /**
   * @param {LatLng} input
   * @param {LatLng} output
   * @returns {Promise<Route>}
   */
  async function request(input, output) {
    const wait = lastCallAt + minGapMs - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastCallAt = Date.now();

    const coords = `${input.lng},${input.lat};${output.lng},${output.lat}`;
    const url = `${baseUrl}/route/v1/driving/${coords}?overview=full&geometries=geojson`;
    let res;
    try {
      res = await fetchImpl(url, { signal: AbortSignal.timeout(10000) });
    } catch (err) {
      throw new OsrmError(`OSRM unreachable: ${err instanceof Error ? err.message : err}`);
    }
    /** @type {any} */
    const body = await res.json().catch(() => null);
    if (!res.ok || body?.code !== "Ok" || !body.routes?.length) {
      throw new OsrmError(`OSRM ${res.status}: ${body?.code ?? "invalid response"} ${body?.message ?? ""}`.trim());
    }
    const best = body.routes[0];
    return buildRoute(best.geometry.coordinates, best.duration);
  }

  return (input, output) => {
    const result = queue.then(() => request(input, output));
    queue = result.catch(() => undefined);
    return result;
  };
}
