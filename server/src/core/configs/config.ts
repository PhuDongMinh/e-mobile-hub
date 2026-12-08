import dotenv from 'dotenv';
import fs from 'fs';

// 1. Nạp file .env gốc từ Root (chứa cấu hình hạ tầng chung như DB credentials)
const rootEnvCandidates = ['.env', '../.env'];
for (const candidate of rootEnvCandidates) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
    break;
  }
}

// 2. Nạp file .env.server từ workspace server (chứa cấu hình riêng của Backend)
const serverEnvCandidates = ['.env.server', 'server/.env.server'];
for (const candidate of serverEnvCandidates) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
    break;
  }
}

// 3. Phân giải các biến thế (Variable Substitution) dạng ${VAR} trong process.env
for (const key of Object.keys(process.env)) {
  const value = process.env[key];
  if (value && value.includes('${')) {
    process.env[key] = value.replace(/\$\{([^}]+)\}/g, (_match, varName) => process.env[varName] || '');
  }
}

export const config = {
  port: parseInt(process.env.PORT || '4000', 10),
  rootAdmin: {
    account: process.env.ROOT_ADMIN_ACCOUNT,
    password: process.env.ROOT_ADMIN_PASSWORD,
  },
  jwt: {
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN || '3d',
  },
  database: {
    type: process.env.DATABASE_TYPE || 'mock',
    url: process.env.DATABASE_URL,
  },
  redis: {
    url: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  },
  parkingPolicy: {
    minDurationMinutes: 30,
    maxDurationHours: 4,
    maxChargerBayParkingHours: 4,
    arriveGraceMinutes: 15,
    earlyCheckInMinutes: 0,
    freeCancellationHours: 1,
    clockToleranceSeconds: 60,
    maxExtensionHours: 2,
    advanceCapacityRatio: 0.5,
    advanceQuotaRatio: 0.5,
    minAdvanceQuotaSlots: 1,
  },
  noShowPolicy: {
    maxNoShowsAllowed: 3,
    penaltyWindowDays: 15,
    penaltyDurationDays: 7,
  },
  chargingPolicy: {
    targetBattery: 80,
    priorityBattery: 30,
    minDurationMinutes: 30,
    maxDurationHours: 4,
    portHoldMinutes: 15,
    clockToleranceSeconds: 60,
    leavingSoonThresholdHours: 2,
    simulatedPlugInSeconds: 30,
    simulatedSecondsPerPercent: 6,
    simulationSpeedMultiplier: Number(process.env.CHARGING_SIM_SPEED_MULTIPLIER || 6),
    sweeperIntervalMs: 60_000,
  },
  tracking: {
    iotSimulatorUrl: (process.env.IOT_SIMULATOR_URL || 'http://localhost:7081').replace(/\/+$/, ''),
    ingestKey: process.env.TELEMETRY_INGEST_KEY || 'dev-ingest-key',
    /** Bán kính (mét) quanh tọa độ hub đích mà vị trí cuối của chuyến phải nằm trong để được trả xe. */
    returnZoneRadiusM: Number(process.env.RETURN_ZONE_RADIUS_M) > 0 ? Number(process.env.RETURN_ZONE_RADIUS_M) : 200,
  },
};

export const parkingPolicy = config.parkingPolicy;
export const noShowPolicy = config.noShowPolicy;
export const chargingPolicy = config.chargingPolicy;

export type AppConfig = typeof config;
export default config;
