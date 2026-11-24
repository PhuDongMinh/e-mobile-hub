import { isRecord } from '../config.ts';
export const categories = ['E_BIKE', 'E_MOPED', 'E_MOTORCYCLE'] as const;
export type Category = typeof categories[number];
export function categoryWeights(raw: unknown, field: string): Record<Category, number> {
  if (!isRecord(raw) || Object.keys(raw).length !== categories.length || categories.some((key) =>
    typeof raw[key] !== 'number' || !Number.isFinite(raw[key]) || raw[key] < 0 || raw[key] > 10000) ||
    !categories.some((key) => Number(raw[key]) > 0)) throw new Error('Invalid ' + field);
  return {...raw} as Record<Category, number>;
}
export function chooseCategory(weights: Record<Category, number>): Category {
  return choose(categories.map((id) => ({id})), weights)!.id;
}
export interface RideConfig {
  randomSeed: number; thinkTimeSeconds: [number, number]; cancelProbability: number;
  speedKmh: Record<Category, number>; vehicleLimit: number; selectionAttempts: number;
  returnAttempts: number; reconcileAttempts: number; reconcileDelaySeconds: number;
  arrivalPollSeconds: number;
  pickupHubWeights: Record<string, number>; destinationHubWeights: Record<string, number>;
  vehicleCategoryWeights: Record<Category, number>;
}
export function parseRideConfig(raw: unknown): RideConfig {
  const defaults: RideConfig = {
    randomSeed: 261, thinkTimeSeconds: [1, 3], cancelProbability: 0.15,
    speedKmh: { E_BIKE: 15, E_MOPED: 25, E_MOTORCYCLE: 30 }, vehicleLimit: 30,
    selectionAttempts: 3, returnAttempts: 3, reconcileAttempts: 3, reconcileDelaySeconds: 1,
    arrivalPollSeconds: 5,
    pickupHubWeights: {}, destinationHubWeights: {},
    vehicleCategoryWeights: {E_BIKE: 30, E_MOPED: 30, E_MOTORCYCLE: 40},
  };
  if (raw !== undefined && !isRecord(raw)) throw new Error('ride must be an object.');
  const value = { ...defaults, ...(raw as Record<string, unknown> | undefined) };
  if (Object.keys(value).some((key) => !Object.keys(defaults).includes(key))) throw new Error('Unknown ride config field.');
  for (const key of ['randomSeed', 'vehicleLimit', 'selectionAttempts', 'returnAttempts', 'reconcileAttempts'] as const) {
    const input = value[key];
    const max = key === 'randomSeed' ? 2_147_483_647 : key === 'vehicleLimit' ? 100 : 10;
    if (!Number.isSafeInteger(input) || input < (key === 'randomSeed' ? 0 : 1) || input > max) {
      throw new Error('Invalid ride.' + key);
    }
  }
  for (const [key, max] of [['cancelProbability', 1], ['reconcileDelaySeconds', 10]] as const) {
    if (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || value[key] < 0 || value[key] > max) {
      throw new Error('Invalid ride.' + key);
    }
  }
  if (typeof value.arrivalPollSeconds !== 'number' || !Number.isFinite(value.arrivalPollSeconds) ||
    value.arrivalPollSeconds < 0.01 || value.arrivalPollSeconds > 60) throw new Error('Invalid ride.arrivalPollSeconds');
  const time = value.thinkTimeSeconds;
  if (!Array.isArray(time) || time.length !== 2 || time.some((v) => typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 60) || time[0]! > time[1]!) {
    throw new Error('Invalid ride.thinkTimeSeconds.');
  }
  if (!isRecord(value.speedKmh) || Object.keys(value.speedKmh).length !== 3 ||
    categories.some((key) => typeof value.speedKmh[key] !== 'number' || !Number.isFinite(value.speedKmh[key]) ||
      value.speedKmh[key] < 5 || value.speedKmh[key] > 40)) throw new Error('Invalid ride.speedKmh (5–40).');
  for (const key of ['pickupHubWeights', 'destinationHubWeights'] as const) {
    const weights = value[key];
    if (!isRecord(weights) || Object.entries(weights).some(([id, weight]) =>
      !id.trim() || typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 10000) ||
      (Object.keys(weights).length > 0 && !Object.values(weights).some((v) => Number(v) > 0))) {
      throw new Error('Invalid ride.' + key);
    }
  }
  value.vehicleCategoryWeights = categoryWeights(value.vehicleCategoryWeights, 'ride.vehicleCategoryWeights');
  return value as RideConfig;
}
export function choose<T extends { id: string }>(items: T[], weights: Record<string, number>): T | undefined {
  const rows = items.map((item) => ({ item, weight: Object.keys(weights).length ? weights[item.id] ?? 0 : 1 }));
  const total = rows.reduce((sum, row) => sum + row.weight, 0);
  let remaining = Math.random() * total;
  if (!total) return undefined;
  for (const row of rows) { remaining -= row.weight; if (remaining < 0) return row.item; }
  return undefined;
}
