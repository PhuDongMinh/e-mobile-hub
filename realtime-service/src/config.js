// @ts-check

/**
 * @typedef {object} Config
 * @property {number} port
 * @property {string | undefined} databaseUrl
 * @property {string} osrmUrl
 * @property {number} osrmMinGapMs
 * @property {number} tickMs
 * @property {number} speedFactor
 */

/**
 * @param {string | undefined} raw
 * @param {number} fallback
 * @returns {number}
 */
function positiveNumber(raw, fallback) {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @returns {Config}
 */
export function loadConfig(env = process.env) {
  return {
    port: positiveNumber(env.PORT, 7080),
    databaseUrl: env.DATABASE_URL,
    osrmUrl: (env.OSRM_URL ?? "https://router.project-osrm.org").replace(/\/+$/, ""),
    osrmMinGapMs: positiveNumber(env.OSRM_MIN_GAP_MS, 1000),
    tickMs: positiveNumber(env.TICK_MS, 5000),
    speedFactor: positiveNumber(env.SPEED_FACTOR, 1),
  };
}
