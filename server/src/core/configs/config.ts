import dotenv from 'dotenv';

dotenv.config({ path: '.env.dev' });

export const config = {
  rootAdmin: {
    account: process.env.ROOT_ADMIN_ACCOUNT,
    password: process.env.ROOT_ADMIN_PASSWORD
  },
  parkingPolicy: {
    minDurationMinutes: 30,
    maxDurationHours: 4,
    arriveGraceMinutes: 15,
    earlyCheckInMinutes: 15,
    freeCancellationHours: 1,
    clockToleranceSeconds: 60,
    maxExtensionHours: 2,
    advanceCapacityRatio: 0.5,
    advanceQuotaRatio: 0.5,
    minAdvanceQuotaSlots: 1
  },
  noShowPolicy: {
    maxNoShowsAllowed: 3,
    penaltyWindowDays: 15,
    penaltyDurationDays: 7
  },
  chargingPolicy: {
    targetBattery: 80,
    priorityBattery: 30,
    portHoldMinutes: 10,
    leavingSoonThresholdHours: 2,
    simulatedPlugInSeconds: 30,
    simulatedSecondsPerPercent: 6,
    sweeperIntervalMs: 60_000
  }
};

export const parkingPolicy = config.parkingPolicy;
export const noShowPolicy = config.noShowPolicy;
export const chargingPolicy = config.chargingPolicy;

export type AppConfig = typeof config;
