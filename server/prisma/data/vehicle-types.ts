import type { Prisma } from '../../src/generated/prisma/index.js';
import { VehicleCategory } from '../../src/generated/prisma/index.js';
import { BASELINE_TIME } from './seed-time.js';

// Explicit seed records. Edit this file, then run the database seed to apply changes.
export const VEHICLE_TYPES: Prisma.VehicleTypeCreateInput[] = [
  {
    id: 'type-1',
    name: 'Trekk E-Bike Gen2',
    category: VehicleCategory.E_BIKE,
    batteryCapacityKwh: 0.5,
    maxRangeKm: 50.0,
    maxChargingPowerKw: 0.5,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
  {
    id: 'type-2',
    name: 'Dat Bike Weaver++',
    category: VehicleCategory.E_MOTORCYCLE,
    batteryCapacityKwh: 3.9,
    maxRangeKm: 120.0,
    maxChargingPowerKw: 3.5,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
  {
    id: 'type-3',
    name: 'VinFast Evo200 Lite (E-Moped)',
    category: VehicleCategory.E_MOPED,
    batteryCapacityKwh: 2.0,
    maxRangeKm: 80.0,
    maxChargingPowerKw: 1.5,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
];
