import { isRecord } from '../config.ts';
import { categories, categoryWeights, type Category } from './ride-config.ts';

export const actions = ['ride', 'parking', 'charging'] as const;
export const variants = ['normal', 'cancel', 'reschedule', 'extend', 'late', 'no_show'] as const;
export type Action = typeof actions[number];
export type Variant = typeof variants[number];
export type PrivateAction = Exclude<Action, 'ride'>;
export interface MixedConfig {
  journeysPerStudent: number;
  startJitterSeconds: number;
  thinkSeconds: number;
  bookingLeadSeconds: number;
  bookingMinutes: number;
  dwellSeconds: number;
  rescheduleSeconds: number;
  lateSeconds: number;
  noShowPollSeconds: number;
  noShowWaitSeconds: number;
  issueProbability: number;
  vehicleCategory: Category | undefined;
  vehicleCategoryWeights: Record<Category, number>;
  hubIds: string[];
  actionWeights: Record<Action, number>;
  variantWeights: Record<Variant, number>;
}

export function weighted<K extends string>(weights: Record<K, number>, keys: readonly K[]): K {
  const total = keys.reduce((sum, key) => sum + weights[key], 0);
  if (total <= 0) throw new Error('At least one eligible weight must be positive.');
  let draw = Math.random() * total;
  for (const key of keys) {
    draw -= weights[key];
    if (draw < 0) return key;
  }
  throw new Error('Could not choose a weighted action.');
}

export function parseMixedConfig(raw: unknown): MixedConfig {
  const defaults: MixedConfig = {
    journeysPerStudent: 1, startJitterSeconds: 5, thinkSeconds: 2,
    bookingLeadSeconds: 15, bookingMinutes: 35, dwellSeconds: 30,
    rescheduleSeconds: 20, lateSeconds: 90, noShowPollSeconds: 10, noShowWaitSeconds: 120,
    issueProbability: 0, vehicleCategory: undefined, hubIds: [],
    vehicleCategoryWeights: {E_BIKE: 30, E_MOPED: 30, E_MOTORCYCLE: 40},
    actionWeights: { ride: 4, parking: 3, charging: 3 },
    variantWeights: { normal: 80, cancel: 8, reschedule: 6, extend: 3, late: 2, no_show: 1 },
  };
  if (raw !== undefined && !isRecord(raw)) throw new Error('mixed must be an object.');
  if (raw && Object.keys(raw).some((name) => !Object.hasOwn(defaults, name))) {
    throw new Error('Unknown mixed config field.');
  }
  const config = { ...defaults, ...raw } as MixedConfig;
  const ranges = {
    journeysPerStudent: [1, 20], startJitterSeconds: [0, 120], thinkSeconds: [0, 60],
    bookingLeadSeconds: [5, 1800], bookingMinutes: [30, 240], dwellSeconds: [1, 14400],
    rescheduleSeconds: [5, 3600], lateSeconds: [1, 840], noShowPollSeconds: [1, 60],
    noShowWaitSeconds: [60, 300], issueProbability: [0, 1],
  } as const;
  for (const name of Object.keys(ranges) as (keyof typeof ranges)[]) {
    const [min, max] = ranges[name];
    const value = config[name];
    if (!Number.isFinite(value) || value < min || value > max ||
      (name !== 'issueProbability' && !Number.isInteger(value))) throw new Error('Invalid mixed.' + name);
  }
  if (config.dwellSeconds >= config.bookingMinutes * 60) throw new Error('Dwell time must fit inside the booking.');
  if (config.vehicleCategory !== undefined && !categories.includes(config.vehicleCategory)) throw new Error('Invalid mixed.vehicleCategory.');
  if (isRecord(raw) && raw.vehicleCategory !== undefined && raw.vehicleCategoryWeights !== undefined) {
    throw new Error('Use mixed.vehicleCategory or vehicleCategoryWeights, not both.');
  }
  config.vehicleCategoryWeights = categoryWeights(config.vehicleCategory === undefined ? config.vehicleCategoryWeights :
    Object.fromEntries(categories.map((key) => [key, Number(key === config.vehicleCategory)])), 'mixed.vehicleCategoryWeights');
  if (!Array.isArray(config.hubIds) || config.hubIds.some((id) => typeof id !== 'string' || !id.trim()) ||
    new Set(config.hubIds).size !== config.hubIds.length) throw new Error('Invalid mixed.hubIds.');
  const validate = (name: string, value: unknown, keys: readonly string[]): void => {
    if (!isRecord(value) || Object.keys(value).length !== keys.length || keys.some((key) => {
      const weight = value[key];
      return typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 10000;
    }) || !Object.values(value).some((weight) => Number(weight) > 0)) throw new Error('Invalid mixed.' + name);
  };
  validate('actionWeights', config.actionWeights, actions);
  validate('variantWeights', config.variantWeights, variants);
  if (config.actionWeights.charging > 0 && !variants.some((key) => key !== 'extend' && config.variantWeights[key] > 0)) {
    throw new Error('Charging needs a variant other than extend.');
  }
  return config;
}
