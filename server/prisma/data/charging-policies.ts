import type { Prisma } from '../../src/generated/prisma/index.js';
import { BASELINE_TIME } from './seed-time.js';

// Explicit seed records. Edit this file, then run the database seed to apply changes.
export const SMART_CHARGING_POLICIES: Array<Prisma.SmartChargingPolicyUncheckedCreateInput> = [
  {
    id: 'POL-001',
    hubId: null,
    name: 'Default policy',
    parameters: {
      startTime: '00:00',
      endTime: '23:59',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      priority: 'fifo',
      minimumVehicleBatteryPercent: 20,
      maximumConcurrentSessions: 10,
    },
    isActive: true,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
  {
    id: 'POL-004',
    hubId: null,
    name: 'Evening peak priority',
    parameters: {
      startTime: '16:00',
      endTime: '20:00',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      priority: 'battery_first',
      minimumVehicleBatteryPercent: 30,
      maximumConcurrentSessions: 12,
    },
    isActive: false,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
];
