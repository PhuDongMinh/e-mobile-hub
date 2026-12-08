import { PrismaClient, ReservationStatus } from '../src/generated/prisma/index.js';
import {
  HUBS,
  VEHICLE_TYPES,
  USERS,
  PARKING_SPACES,
  CHARGING_POINTS,
  VEHICLES,
  SMART_CHARGING_POLICIES,
  VEHICLE_RESERVATIONS,
  PARKING_RESERVATIONS,
  PARKING_SESSIONS,
  CHARGING_RESERVATIONS,
  TRIPS,
  DISPATCH_ORDERS,
  DISPATCH_ORDER_ITEMS,
  INCIDENTS,
  MAINTENANCE_TASKS,
  MAINTENANCE_TEAMS,
} from './data/seed-data.js';
export * from './data/seed-data.js';
import { validateSeedNetwork } from './data/validate-network.js';
import { seedResourceRows } from './seed-resources.js';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import dotenv from 'dotenv';
import fs from 'fs';

// ==========================================
// 1. CONFIGURATION & PRISMA CLIENT SETUP
// ==========================================

const rootEnvCandidates = ['.env', '../.env'];
for (const candidate of rootEnvCandidates) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
    break;
  }
}

const serverEnvCandidates = ['.env.server', 'server/.env.server'];
for (const candidate of serverEnvCandidates) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
    break;
  }
}

for (const key of Object.keys(process.env)) {
  const value = process.env[key];
  if (value && value.includes('${')) {
    process.env[key] = value.replace(/\$\{([^}]+)\}/g, (_match, varName) => process.env[varName] || '');
  }
}

const connectionString =
  process.env.DATABASE_URL ||
  'postgresql://postgres:123456@localhost:5432/emobility?schema=public';

const pool = new pg.Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter, log: ['warn', 'error'] });

// ==========================================
// 3. EXECUTION PIPELINE (DAG SEQUENCE)
// ==========================================

function requireSeedId(id: string | undefined, entity: string): string {
  if (!id) {
    throw new Error(`Seed record for ${entity} is missing required id.`);
  }
  return id;
}

const LEGACY_VEHICLE_IDS = Array.from({ length: 10 }, (_, idx) => `vehicle-${idx + 1}`);
const LEGACY_CHARGING_IDS = Array.from({ length: 6 }, (_, idx) => `charging-${idx + 1}`);
const LEGACY_PARKING_IDS = [
  ...Array.from({ length: 14 }, (_, idx) => `parking-${idx + 1}`),
  'parking-s1',
  'parking-s3',
  ...Array.from({ length: 6 }, (_, idx) => `parking-cp-${idx + 1}`),
];

async function cleanupLegacyMigratedRows(db: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]): Promise<void> {
  await db.chargingSession.deleteMany({
    where: {
      reservation: {
        OR: [
          { vehicleId: { in: LEGACY_VEHICLE_IDS } },
          { chargingPointId: { in: LEGACY_CHARGING_IDS } },
        ],
      },
    },
  });
  await db.chargingReservation.deleteMany({
    where: {
      OR: [
        { vehicleId: { in: LEGACY_VEHICLE_IDS } },
        { chargingPointId: { in: LEGACY_CHARGING_IDS } },
      ],
    },
  });
  await db.parkingSession.deleteMany({
    where: {
      reservation: { parkingSpaceId: { in: LEGACY_PARKING_IDS } },
    },
  });
  await db.parkingReservation.deleteMany({
    where: { parkingSpaceId: { in: LEGACY_PARKING_IDS } },
  });
  await db.trip.deleteMany({
    where: {
      OR: [
        { vehicleId: { in: LEGACY_VEHICLE_IDS } },
        { startParkingSpaceId: { in: LEGACY_PARKING_IDS } },
        { endParkingSpaceId: { in: LEGACY_PARKING_IDS } },
        { reservation: { vehicleId: { in: LEGACY_VEHICLE_IDS } } },
      ],
    },
  });
  await db.vehicleTelemetryLog.deleteMany({
    where: { vehicleId: { in: LEGACY_VEHICLE_IDS } },
  });
  await db.vehicleReservation.deleteMany({
    where: { vehicleId: { in: LEGACY_VEHICLE_IDS } },
  });
  await db.dispatchOrderItem.deleteMany({
    where: { vehicleId: { in: LEGACY_VEHICLE_IDS } },
  });
  await db.incident.updateMany({
    where: {
      OR: [
        { vehicleId: { in: LEGACY_VEHICLE_IDS } },
        { chargingPointId: { in: LEGACY_CHARGING_IDS } },
        { parkingSpaceId: { in: LEGACY_PARKING_IDS } },
      ],
    },
    data: {
      vehicleId: null,
      chargingPointId: null,
      parkingSpaceId: null,
    },
  });
  await db.vehicle.updateMany({
    where: { currentParkingSpaceId: { in: LEGACY_PARKING_IDS } },
    data: { currentParkingSpaceId: null },
  });
  await db.chargingPoint.updateMany({
    where: { parkingSpaceId: { in: LEGACY_PARKING_IDS } },
    data: { parkingSpaceId: null },
  });
  await db.vehicle.deleteMany({ where: { id: { in: LEGACY_VEHICLE_IDS } } });
  await db.chargingPoint.deleteMany({ where: { id: { in: LEGACY_CHARGING_IDS } } });
  await db.parkingSpace.deleteMany({ where: { id: { in: LEGACY_PARKING_IDS } } });
}

async function main() {
  console.log('🚀 Seeding the eight-hub university-village network...');
  validateSeedNetwork({ hubs: HUBS, parkingSpaces: PARKING_SPACES, chargingPoints: CHARGING_POINTS, vehicles: VEHICLES });
  const start = Date.now();

  try {
    await prisma.$transaction(async (db) => {
      // Step 1: Hubs
      console.log('📦 1/15 Seeding Hubs...');
      for (const data of HUBS) {
        await db.hub.upsert({ where: { id: requireSeedId(data.id, 'Hub') }, update: data, create: data });
      }

      // Step 2: Vehicle Types
      console.log('📦 2/15 Seeding Vehicle Types...');
      for (const data of VEHICLE_TYPES) {
        await db.vehicleType.upsert({ where: { id: requireSeedId(data.id, 'VehicleType') }, update: data, create: data });
      }

      // Step 3: Users
      console.log('📦 3/15 Seeding Users...');
      for (const data of USERS) {
        await db.user.upsert({ where: { id: requireSeedId(data.id, 'User') }, update: data, create: data });
      }

      // Purge stale legacy pre-standardization resource IDs & detach unique bay links safely
      await cleanupLegacyMigratedRows(db);
      await db.vehicle.updateMany({ data: { currentParkingSpaceId: null } });
      await db.chargingPoint.updateMany({ data: { parkingSpaceId: null } });

      // Step 4: Parking Spaces
      console.log('📦 4/15 Seeding Parking Spaces...');
      await seedResourceRows(db, 'parking', PARKING_SPACES);

      // Step 5: Charging Points
      console.log('📦 5/15 Seeding Charging Points...');
      await seedResourceRows(db, 'charging', CHARGING_POINTS);

      // Step 6: Vehicles
      console.log('📦 6/15 Seeding Vehicles...');
      // Release only seeded vehicles' unique bay links before reassigning them.
      // This also makes subsequent seed revisions safe when two seeded bays swap.
      for (let offset = 0; offset < VEHICLES.length; offset += 250) {
        await db.vehicle.updateMany({
          where: { id: { in: VEHICLES.slice(offset, offset + 250).map((row) => requireSeedId(row.id, 'Vehicle')) } },
          data: { currentParkingSpaceId: null },
        });
      }
      await seedResourceRows(db, 'vehicles', VEHICLES);

      // Step 7: Smart Charging Policies
      console.log('📦 7/15 Seeding Smart Charging Policies...');
      for (const data of SMART_CHARGING_POLICIES) {
        await db.smartChargingPolicy.upsert({ where: { id: requireSeedId(data.id, 'SmartChargingPolicy') }, update: data, create: data });
      }

      // Step 8: Vehicle Reservations
      console.log('📦 8/15 Seeding Vehicle Reservations...');
      for (const data of VEHICLE_RESERVATIONS) {
        await db.vehicleReservation.upsert({ where: { id: requireSeedId(data.id, 'VehicleReservation') }, update: data, create: data });
      }

      // Step 9: Parking Reservations
      console.log('📦 9/15 Seeding Parking Reservations...');
      for (const data of PARKING_RESERVATIONS) {
        await db.parkingReservation.upsert({ where: { id: requireSeedId(data.id, 'ParkingReservation') }, update: data, create: data });
      }

      // Step 10: Parking Sessions
      console.log('📦 10/15 Seeding Parking Sessions...');
      for (const data of PARKING_SESSIONS) {
        await db.parkingSession.upsert({ where: { id: requireSeedId(data.id, 'ParkingSession') }, update: data, create: data });
      }

      // Step 11: Charging Reservations
      console.log('📦 11/15 Seeding Charging Reservations...');
      await db.chargingReservation.deleteMany({
        where: { source: 'MY_EV', status: ReservationStatus.PENDING },
      });
      for (const data of CHARGING_RESERVATIONS) {
        await db.chargingReservation.upsert({ where: { id: requireSeedId(data.id, 'ChargingReservation') }, update: data, create: data });
      }

      // Step 12: Trips
      console.log('📦 12/15 Seeding Trips...');
      for (const data of TRIPS) {
        await db.trip.upsert({ where: { id: requireSeedId(data.id, 'Trip') }, update: data, create: data });
      }

      // Step 13: Dispatch Orders & Order Items
      console.log('📦 13/15 Seeding Dispatch Orders & Items...');
      for (const data of DISPATCH_ORDERS) {
        await db.dispatchOrder.upsert({ where: { id: requireSeedId(data.id, 'DispatchOrder') }, update: data, create: data });
      }
      for (const data of DISPATCH_ORDER_ITEMS) {
        await db.dispatchOrderItem.upsert({ where: { id: requireSeedId(data.id, 'DispatchOrderItem') }, update: data, create: data });
      }

      // Step 14: Incidents
      console.log('📦 14/15 Seeding Incidents...');
      for (const data of INCIDENTS) {
        await db.incident.upsert({ where: { id: requireSeedId(data.id, 'Incident') }, update: data, create: data });
      }

      // Step 15: Maintenance Tasks & Teams
      console.log('📦 15/15 Seeding Maintenance Tasks & Teams...');
      for (const data of MAINTENANCE_TASKS) {
        await db.maintenanceTask.upsert({ where: { id: requireSeedId(data.id, 'MaintenanceTask') }, update: data, create: data });
      }
      for (const data of MAINTENANCE_TEAMS) {
        await db.maintenanceTeam.upsert({ where: { id: requireSeedId(data.id, 'MaintenanceTeam') }, update: data, create: data });
      }

    }, { timeout: 120_000 });

    const elapsed = ((Date.now() - start) / 1000).toFixed(2);
    console.log(`\n✨ Seed complete in ${elapsed}s: ${HUBS.length} hubs, ${VEHICLES.length} vehicles, ${PARKING_SPACES.length} bays, ${CHARGING_POINTS.length} chargers.`);
  } catch (error) {
    console.error('❌ Database seeding encountered an error:', error);
    throw error;
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Fatal seeding execution failed:', err);
  process.exit(1);
});
