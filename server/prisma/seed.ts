import {
  PrismaClient,
  Prisma,
  Role,
  UserStatus,
  HubStatus,
  VehicleCategory,
  VehicleStatus,
  SpaceAllocationType,
  ParkingSpaceStatus,
  ChargingPointStatus,
  ReservationStatus,
  ParkingReservationOrigin,
  ParkingSessionStatus,
  TripStatus,
  DispatchOrderStatus,
  IncidentTargetType,
  IncidentSeverity,
  IncidentStatus,
  MaintenanceTaskStatus,
  MaintenanceBlockReason,
} from '../src/generated/prisma/index.js';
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

// Fixed baseline timestamp for deterministic historical seed outcomes
const BASELINE_TIME = new Date('2026-10-28T08:00:00.000Z');
const timeOffset = (hours: number, minutes = 0): Date =>
  new Date(BASELINE_TIME.getTime() + (hours * 60 + minutes) * 60 * 1000);

// Dynamic runtime anchor for active test reservations and temporary holds
const SEED_RUN_NOW = new Date();
const relativeOffset = (hours: number, minutes = 0): Date =>
  new Date(SEED_RUN_NOW.getTime() + (hours * 60 + minutes) * 60 * 1000);

// Verified bcrypt hashes for Swagger & local API login scenarios
const STUDENT_PASSWORD_HASH = '$2b$10$QSxuQgbZdU6qFgFzfvk33eiiUDX/5ruXyeuVnUneCdhN242y/ybdi'; // StudentPassword123!
const STAFF_PASSWORD_HASH = '$2b$10$NiY/hnQrO9o6NW3hiA1Wtu9LMmUVGl.xHQsrEfgQ.boBTkp8UZQfG'; // StaffPassword123!

// ==========================================
// 2. SELF-CONTAINED STATIC DATASETS
// ==========================================

export const HUBS: Prisma.HubCreateInput[] = [
  {
    id: 'hub-1',
    name: 'Campus Core Hub',
    latitude: 10.8805,
    longitude: 106.8054,
    address: 'ĐH Bách Khoa Cơ sở Dĩ An, Khu đô thị ĐHQG-HCM',
    totalParkingCapacity: 24,
    status: HubStatus.ACTIVE,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
  {
    id: 'hub-2',
    name: 'Dorm B Hub',
    latitude: 10.8821,
    longitude: 106.7826,
    address: 'KTX Khu B ĐHQG, Mạc Đĩnh Chi, Thủ Đức',
    totalParkingCapacity: 18,
    status: HubStatus.ACTIVE,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
  {
    id: 'hub-3',
    name: 'Metro Station Hub',
    latitude: 10.8663,
    longitude: 106.8012,
    address: 'Ga Metro ĐHQG, Xa lộ Hà Nội, Thủ Đức',
    totalParkingCapacity: 20,
    status: HubStatus.ACTIVE,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
];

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

export const USERS: Array<Prisma.UserUncheckedCreateInput> = [
  {
    id: 'user-student-1',
    email: 'student@hcmut.edu.vn',
    phoneNumber: null,
    passwordHash: STUDENT_PASSWORD_HASH,
    fullName: 'Student Demo',
    studentId: '2011001',
    role: Role.STUDENT,
    managedHubId: null,
    status: UserStatus.ACTIVE,
    blockedUntil: null,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
  {
    id: 'user-student-2',
    email: 'student2@hcmut.edu.vn',
    phoneNumber: null,
    passwordHash: STUDENT_PASSWORD_HASH,
    fullName: 'Student Demo 2',
    studentId: '2011002',
    role: Role.STUDENT,
    managedHubId: null,
    status: UserStatus.ACTIVE,
    blockedUntil: null,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
  {
    id: 'user-student-noshow',
    email: 'noshow@hcmut.edu.vn',
    phoneNumber: null,
    passwordHash: STUDENT_PASSWORD_HASH,
    fullName: 'Student No-Show Penalty',
    studentId: '2011999',
    role: Role.STUDENT,
    managedHubId: null,
    status: UserStatus.ACTIVE,
    blockedUntil: relativeOffset(7 * 24, 0),
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
  {
    id: 'user-system-operator-1',
    email: 'sys@demo.com',
    phoneNumber: null,
    passwordHash: STAFF_PASSWORD_HASH,
    fullName: 'System Operator Demo',
    studentId: null,
    role: Role.SYSTEM_OPERATOR,
    managedHubId: null,
    status: UserStatus.ACTIVE,
    blockedUntil: null,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
  {
    id: 'user-hub-operator-1',
    email: 'hub@demo.com',
    phoneNumber: null,
    passwordHash: STAFF_PASSWORD_HASH,
    fullName: 'Hub Operator Demo',
    studentId: null,
    role: Role.HUB_OPERATOR,
    managedHubId: 'hub-1',
    status: UserStatus.ACTIVE,
    blockedUntil: null,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
  {
    id: 'user-maintenance-1',
    email: 'maint@demo.com',
    phoneNumber: null,
    passwordHash: STAFF_PASSWORD_HASH,
    fullName: 'Maintenance Demo',
    studentId: null,
    role: Role.MAINTENANCE_STAFF,
    managedHubId: null,
    status: UserStatus.ACTIVE,
    blockedUntil: null,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
];

export const PARKING_SPACES: Array<Prisma.ParkingSpaceUncheckedCreateInput> = [
  // Hub 1 (Ly Thuong Kiet) — keeps exactly 4 plain non-charger eligible slots so 50% advance quota = 2 in test-ui08
  { id: 'parking-1', hubId: 'hub-1', slotNumber: 'P-01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-2', hubId: 'hub-1', slotNumber: 'P-02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-3', hubId: 'hub-1', slotNumber: 'P-03', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.SHARED_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-4', hubId: 'hub-1', slotNumber: 'P-04', status: ParkingSpaceStatus.OCCUPIED, allocationType: SpaceAllocationType.SHARED_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-5', hubId: 'hub-1', slotNumber: 'P-05', status: ParkingSpaceStatus.OCCUPIED, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-11', hubId: 'hub-1', slotNumber: 'P-06', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-s1', hubId: 'hub-1', slotNumber: 'P-S01', status: ParkingSpaceStatus.OCCUPIED, allocationType: SpaceAllocationType.SHARED_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-cp-1', hubId: 'hub-1', slotNumber: 'P-E01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-cp-2', hubId: 'hub-1', slotNumber: 'P-E02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  // Hub 2 (Di An Campus)
  { id: 'parking-6', hubId: 'hub-2', slotNumber: 'P-B01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-7', hubId: 'hub-2', slotNumber: 'P-B02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-8', hubId: 'hub-2', slotNumber: 'P-B03', status: ParkingSpaceStatus.OCCUPIED, allocationType: SpaceAllocationType.SHARED_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-12', hubId: 'hub-2', slotNumber: 'P-B04', status: ParkingSpaceStatus.OCCUPIED, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-13', hubId: 'hub-2', slotNumber: 'P-B05', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-cp-3', hubId: 'hub-2', slotNumber: 'P-BE01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-cp-4', hubId: 'hub-2', slotNumber: 'P-BE02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-cp-6', hubId: 'hub-2', slotNumber: 'P-BE03', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  // Hub 3 (Bach Khoa Metro Gate) — keeps P-C02 as first fault fallback after P-C01 and keeps 1 charger CP-C01
  { id: 'parking-9', hubId: 'hub-3', slotNumber: 'P-C01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-10', hubId: 'hub-3', slotNumber: 'P-C02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-s3', hubId: 'hub-3', slotNumber: 'P-C03', status: ParkingSpaceStatus.OCCUPIED, allocationType: SpaceAllocationType.SHARED_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-14', hubId: 'hub-3', slotNumber: 'P-C04', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'parking-cp-5', hubId: 'hub-3', slotNumber: 'P-CE01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
];

export const CHARGING_POINTS: Array<Prisma.ChargingPointUncheckedCreateInput> = [
  { id: 'charging-1', hubId: 'hub-1', parkingSpaceId: 'parking-cp-1', code: 'CP-01', model: 'AC Wallbox 7kW', maxPowerKw: 7.0, status: ChargingPointStatus.OPERATIONAL, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'charging-2', hubId: 'hub-1', parkingSpaceId: 'parking-cp-2', code: 'CP-02', model: 'AC Wallbox 7kW', maxPowerKw: 7.0, status: ChargingPointStatus.OPERATIONAL, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'charging-3', hubId: 'hub-2', parkingSpaceId: 'parking-cp-3', code: 'CP-B01', model: 'DC Fast Charger 22kW', maxPowerKw: 22.0, status: ChargingPointStatus.OPERATIONAL, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'charging-4', hubId: 'hub-2', parkingSpaceId: 'parking-cp-4', code: 'CP-B02', model: 'DC Fast Charger 22kW', maxPowerKw: 22.0, status: ChargingPointStatus.MAINTENANCE, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'charging-5', hubId: 'hub-3', parkingSpaceId: 'parking-cp-5', code: 'CP-C01', model: 'AC Standard 11kW', maxPowerKw: 11.0, status: ChargingPointStatus.OPERATIONAL, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'charging-6', hubId: 'hub-2', parkingSpaceId: 'parking-cp-6', code: 'CP-B03', model: 'DC Fast Charger 22kW', maxPowerKw: 22.0, status: ChargingPointStatus.OPERATIONAL, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
];

export const VEHICLES: Array<Prisma.VehicleUncheckedCreateInput> = [
  { id: 'vehicle-1', vehicleTypeId: 'type-1', code: 'EB-2041', plateNumber: null, currentHubId: 'hub-1', currentParkingSpaceId: 'parking-s1', status: VehicleStatus.AVAILABLE, currentBatterySoc: 92.0, totalDistanceKm: 120.0, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'vehicle-2', vehicleTypeId: 'type-2', code: 'EM-1022', plateNumber: '59-S3 1022', currentHubId: 'hub-1', currentParkingSpaceId: null, status: VehicleStatus.IN_USE, currentBatterySoc: 77.0, totalDistanceKm: 340.0, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'vehicle-3', vehicleTypeId: 'type-3', code: 'ES-1138', plateNumber: '59-M1 1138', currentHubId: 'hub-2', currentParkingSpaceId: 'parking-8', status: VehicleStatus.CHARGING, currentBatterySoc: 41.0, totalDistanceKm: 50.0, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'vehicle-4', vehicleTypeId: 'type-1', code: 'EB-3019', plateNumber: null, currentHubId: 'hub-3', currentParkingSpaceId: 'parking-s3', status: VehicleStatus.MAINTENANCE, currentBatterySoc: 58.0, totalDistanceKm: 210.0, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'vehicle-5', vehicleTypeId: 'type-1', code: 'EB-2045', plateNumber: null, currentHubId: 'hub-1', currentParkingSpaceId: null, status: VehicleStatus.AVAILABLE, currentBatterySoc: 68.0, totalDistanceKm: 85.0, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'vehicle-6', vehicleTypeId: 'type-2', code: 'EM-1088', plateNumber: '59-S3 1088', currentHubId: 'hub-1', currentParkingSpaceId: null, status: VehicleStatus.AVAILABLE, currentBatterySoc: 84.0, totalDistanceKm: 190.0, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'vehicle-7', vehicleTypeId: 'type-3', code: 'ES-1142', plateNumber: '59-M1 1142', currentHubId: 'hub-1', currentParkingSpaceId: null, status: VehicleStatus.AVAILABLE, currentBatterySoc: 60.0, totalDistanceKm: 64.0, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'vehicle-8', vehicleTypeId: 'type-1', code: 'EB-2099', plateNumber: null, currentHubId: 'hub-2', currentParkingSpaceId: null, status: VehicleStatus.AVAILABLE, currentBatterySoc: 88.0, totalDistanceKm: 42.0, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'vehicle-9', vehicleTypeId: 'type-2', code: 'EM-1095', plateNumber: '59-S3 1095', currentHubId: 'hub-2', currentParkingSpaceId: null, status: VehicleStatus.AVAILABLE, currentBatterySoc: 73.0, totalDistanceKm: 150.0, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
  { id: 'vehicle-10', vehicleTypeId: 'type-1', code: 'EB-3050', plateNumber: null, currentHubId: 'hub-3', currentParkingSpaceId: null, status: VehicleStatus.AVAILABLE, currentBatterySoc: 95.0, totalDistanceKm: 30.0, createdAt: BASELINE_TIME, updatedAt: BASELINE_TIME },
];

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

export const VEHICLE_RESERVATIONS: Array<Prisma.VehicleReservationUncheckedCreateInput> = [
  {
    id: 'reservation-1',
    userId: 'user-student-1',
    vehicleId: 'vehicle-2',
    pickupHubId: 'hub-1',
    destinationHubId: 'hub-2',
    status: ReservationStatus.CHECKED_IN,
    startTime: timeOffset(-0.3),
    endTime: timeOffset(1.0),
    createdAt: timeOffset(-0.4),
    updatedAt: timeOffset(-0.3),
  },
  {
    id: 'reservation-hold-1',
    userId: 'user-student-1',
    vehicleId: 'vehicle-1',
    pickupHubId: 'hub-1',
    destinationHubId: 'hub-2',
    status: ReservationStatus.CONFIRMED,
    startTime: timeOffset(0),
    endTime: timeOffset(0.25),
    createdAt: timeOffset(0),
    updatedAt: timeOffset(0),
  },
  {
    id: 'reservation-comp-1',
    userId: 'user-student-1',
    vehicleId: 'vehicle-5',
    pickupHubId: 'hub-1',
    destinationHubId: 'hub-2',
    status: ReservationStatus.COMPLETED,
    startTime: timeOffset(-3.0),
    endTime: timeOffset(-2.5),
    createdAt: timeOffset(-3.1),
    updatedAt: timeOffset(-2.5),
  },
];

export const PARKING_RESERVATIONS: Array<Prisma.ParkingReservationUncheckedCreateInput> = [
  {
    id: 'RES-P001',
    bookingCode: 'PK-SEED01',
    userId: 'user-student-1',
    hubId: 'hub-1',
    parkingSpaceId: 'parking-1',
    vehicleCategory: VehicleCategory.E_BIKE,
    status: ReservationStatus.CONFIRMED,
    chargingRequested: false,
    origin: ParkingReservationOrigin.DIRECT_PARKING,
    startTime: relativeOffset(0, 0),
    endTime: relativeOffset(2, 0),
    timezoneOffset: '+07:00',
    createdAt: SEED_RUN_NOW,
    updatedAt: SEED_RUN_NOW,
  },
  {
    id: 'RES-P002',
    bookingCode: 'PK-SEED02',
    userId: 'user-student-1',
    hubId: 'hub-2',
    parkingSpaceId: 'parking-7',
    vehicleCategory: VehicleCategory.E_MOTORCYCLE,
    status: ReservationStatus.CONFIRMED,
    chargingRequested: false,
    origin: ParkingReservationOrigin.DIRECT_PARKING,
    startTime: relativeOffset(24, 0),
    endTime: relativeOffset(26, 0),
    timezoneOffset: '+07:00',
    createdAt: SEED_RUN_NOW,
    updatedAt: SEED_RUN_NOW,
  },
  {
    id: 'RES-P003',
    bookingCode: 'PK-SEED03',
    userId: 'user-student-1',
    hubId: 'hub-2',
    parkingSpaceId: 'parking-12',
    vehicleCategory: VehicleCategory.E_MOTORCYCLE,
    status: ReservationStatus.CHECKED_IN,
    chargingRequested: false,
    origin: ParkingReservationOrigin.DIRECT_PARKING,
    startTime: relativeOffset(0, -20),
    endTime: relativeOffset(1, 40),
    timezoneOffset: '+07:00',
    createdAt: relativeOffset(-1, 0),
    updatedAt: relativeOffset(0, -15),
  },
  {
    id: 'RES-NS01',
    bookingCode: 'PK-NS01',
    userId: 'user-student-noshow',
    hubId: 'hub-3',
    parkingSpaceId: 'parking-14',
    vehicleCategory: VehicleCategory.E_BIKE,
    status: ReservationStatus.EXPIRED,
    chargingRequested: false,
    origin: ParkingReservationOrigin.DIRECT_PARKING,
    startTime: relativeOffset(-48, 0),
    endTime: relativeOffset(-46, 0),
    timezoneOffset: '+07:00',
    createdAt: relativeOffset(-50, 0),
    updatedAt: relativeOffset(-47, 45),
  },
  {
    id: 'RES-NS02',
    bookingCode: 'PK-NS02',
    userId: 'user-student-noshow',
    hubId: 'hub-3',
    parkingSpaceId: 'parking-14',
    vehicleCategory: VehicleCategory.E_BIKE,
    status: ReservationStatus.EXPIRED,
    chargingRequested: false,
    origin: ParkingReservationOrigin.DIRECT_PARKING,
    startTime: relativeOffset(-36, 0),
    endTime: relativeOffset(-34, 0),
    timezoneOffset: '+07:00',
    createdAt: relativeOffset(-38, 0),
    updatedAt: relativeOffset(-35, 45),
  },
  {
    id: 'RES-NS03',
    bookingCode: 'PK-NS03',
    userId: 'user-student-noshow',
    hubId: 'hub-3',
    parkingSpaceId: 'parking-14',
    vehicleCategory: VehicleCategory.E_BIKE,
    status: ReservationStatus.EXPIRED,
    chargingRequested: false,
    origin: ParkingReservationOrigin.DIRECT_PARKING,
    startTime: relativeOffset(-24, 0),
    endTime: relativeOffset(-22, 0),
    timezoneOffset: '+07:00',
    createdAt: relativeOffset(-26, 0),
    updatedAt: relativeOffset(-23, 45),
  },
];

export const PARKING_SESSIONS: Array<Prisma.ParkingSessionUncheckedCreateInput> = [
  {
    id: 'PS-SEED03',
    parkingReservationId: 'RES-P003',
    checkInAt: relativeOffset(0, -15),
    checkOutAt: null,
    status: ParkingSessionStatus.PARKED,
    createdAt: relativeOffset(0, -15),
    updatedAt: relativeOffset(0, -15),
  },
];

export const CHARGING_RESERVATIONS: Array<Prisma.ChargingReservationUncheckedCreateInput> = [
  {
    id: 'CR-001',
    bookingCode: 'CHG-SEED01',
    userId: 'user-student-1',
    vehicleId: null,
    parkingReservationId: null,
    hubId: 'hub-1',
    chargingPointId: 'charging-1',
    appliedPolicyId: null,
    source: 'MY_EV',
    vehicleLabel: 'Your EV · space P-E01',
    port: 1,
    batteryStart: null,
    targetBattery: null,
    leaveBy: null,
    allocatedPowerKw: 7.0,
    status: ReservationStatus.COMPLETED,
    startTime: timeOffset(-2.0),
    endTime: timeOffset(-1.5),
    timezoneOffset: '+07:00',
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
  {
    id: 'CR-002',
    bookingCode: 'CHG-SEED02',
    userId: 'user-student-1',
    vehicleId: null,
    parkingReservationId: null,
    hubId: 'hub-2',
    chargingPointId: 'charging-3',
    appliedPolicyId: null,
    source: 'MY_EV',
    vehicleLabel: 'Your EV · space P-BE01',
    port: 1,
    batteryStart: null,
    targetBattery: null,
    leaveBy: null,
    allocatedPowerKw: 22.0,
    status: ReservationStatus.COMPLETED,
    startTime: timeOffset(-3.0),
    endTime: timeOffset(-2.5),
    timezoneOffset: '+07:00',
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
];

export const TRIPS: Array<Prisma.TripUncheckedCreateInput> = [
  {
    id: 'TRIP-998877',
    userId: 'user-student-1',
    vehicleId: 'vehicle-2',
    reservationId: 'reservation-1',
    startHubId: 'hub-1',
    startParkingSpaceId: 'parking-2',
    endHubId: null,
    endParkingSpaceId: null,
    startTime: timeOffset(-0.3),
    endTime: null,
    startBatterySoc: 77.0,
    endBatterySoc: null,
    distanceKm: 2.1,
    status: TripStatus.ONGOING,
    createdAt: timeOffset(-0.3),
    updatedAt: timeOffset(-0.3),
  },
  {
    id: 'TRIP-887766',
    userId: 'user-student-1',
    vehicleId: 'vehicle-5',
    reservationId: 'reservation-comp-1',
    startHubId: 'hub-1',
    endHubId: 'hub-2',
    startParkingSpaceId: 'parking-1',
    endParkingSpaceId: 'parking-6',
    startTime: timeOffset(-3.0),
    endTime: timeOffset(-2.5),
    startBatterySoc: 90.0,
    endBatterySoc: 73.0,
    distanceKm: 3.8,
    status: TripStatus.COMPLETED,
    createdAt: timeOffset(-3.0),
    updatedAt: timeOffset(-2.5),
  },
];

export const DISPATCH_ORDERS: Array<Prisma.DispatchOrderUncheckedCreateInput> = [
  {
    id: 'dispatch-1',
    code: 'DO-20261028-001',
    fromHubId: 'hub-1',
    toHubId: 'hub-3',
    createdBy: 'user-system-operator-1',
    assignedTo: 'user-maintenance-1',
    status: DispatchOrderStatus.COMPLETED,
    scheduledDeparture: timeOffset(-2.0),
    actualDeparture: timeOffset(-1.8),
    completedAt: timeOffset(-1.3),
    notes: 'Điều phối bổ sung xe giờ cao điểm sáng sang Ga Metro ĐHQG',
    createdAt: timeOffset(-2.0),
    updatedAt: timeOffset(-1.3),
  },
];

export const DISPATCH_ORDER_ITEMS: Array<Prisma.DispatchOrderItemUncheckedCreateInput> = [
  {
    id: 'dispatch-item-1',
    dispatchOrderId: 'dispatch-1',
    vehicleId: 'vehicle-10',
    createdAt: timeOffset(-2.0),
  },
];

export const INCIDENTS: Array<Prisma.IncidentUncheckedCreateInput> = [
  {
    id: 'incident-1',
    code: 'INC-001',
    hubId: 'hub-2',
    reporterId: 'user-student-1',
    assignedTo: null,
    targetType: IncidentTargetType.CHARGING_POINT,
    vehicleId: null,
    chargingPointId: 'charging-3',
    parkingSpaceId: null,
    title: 'Charging station fault',
    description: 'Fault detected at CP-B01',
    images: Prisma.DbNull,
    severity: IncidentSeverity.MEDIUM,
    status: IncidentStatus.REPORTED,
    reportedAt: BASELINE_TIME,
    assignedAt: null,
    startedAt: null,
    resolvedAt: null,
    resolutionResult: null,
    createdAt: BASELINE_TIME,
    updatedAt: BASELINE_TIME,
  },
  {
    id: 'incident-ir-1',
    code: 'IR-2001',
    hubId: 'hub-1',
    reporterId: 'user-student-1',
    assignedTo: 'user-maintenance-1',
    targetType: IncidentTargetType.CHARGING_POINT,
    vehicleId: null,
    chargingPointId: 'charging-1',
    parkingSpaceId: null,
    title: 'Inspect charger CP-01',
    description: 'Charging cable is damaged — the charger does not detect the e-bike.',
    images: ['https://picsum.photos/seed/IR-2001-1/640/480', 'https://picsum.photos/seed/IR-2001-2/640/480'],
    severity: IncidentSeverity.HIGH,
    status: IncidentStatus.ASSIGNED,
    reportedAt: timeOffset(-1.2),
    assignedAt: timeOffset(-1.0),
    startedAt: null,
    resolvedAt: null,
    resolutionResult: null,
    createdAt: timeOffset(-1.2),
    updatedAt: timeOffset(-1.0),
  },
  {
    id: 'incident-ir-2',
    code: 'IR-2002',
    hubId: 'hub-1',
    reporterId: 'user-student-1',
    assignedTo: 'user-maintenance-1',
    targetType: IncidentTargetType.CHARGING_POINT,
    vehicleId: null,
    chargingPointId: 'charging-2',
    parkingSpaceId: null,
    title: 'Replace charging cable CP-02',
    description: 'Cable insulation is cracked near the connector.',
    images: ['https://picsum.photos/seed/IR-2002-1/640/480', 'https://picsum.photos/seed/IR-2002-2/640/480'],
    severity: IncidentSeverity.HIGH,
    status: IncidentStatus.RESOLVED,
    reportedAt: timeOffset(-30.2),
    assignedAt: timeOffset(-30.0),
    startedAt: timeOffset(-29.0),
    resolvedAt: timeOffset(-27.0),
    resolutionResult: 'Replaced the cable and tested with 2 e-bikes — both charge normally.',
    createdAt: timeOffset(-30.2),
    updatedAt: timeOffset(-27.0),
  },
  {
    id: 'incident-ir-3',
    code: 'IR-2003',
    hubId: 'hub-2',
    reporterId: 'user-student-1',
    assignedTo: 'user-maintenance-1',
    targetType: IncidentTargetType.PARKING_SPACE,
    vehicleId: null,
    chargingPointId: null,
    parkingSpaceId: 'parking-6',
    title: 'Reset parking barrier at entrance',
    description: 'Entrance barrier stays down after a valid scan.',
    images: Prisma.DbNull,
    severity: IncidentSeverity.LOW,
    status: IncidentStatus.ASSIGNED,
    reportedAt: timeOffset(-7.2),
    assignedAt: timeOffset(-7.0),
    startedAt: null,
    resolvedAt: null,
    resolutionResult: null,
    createdAt: timeOffset(-7.2),
    updatedAt: timeOffset(-6.5),
  },
  {
    id: 'incident-ir-4',
    code: 'IR-2004',
    hubId: 'hub-2',
    reporterId: 'user-student-1',
    assignedTo: 'user-maintenance-1',
    targetType: IncidentTargetType.CHARGING_POINT,
    vehicleId: null,
    chargingPointId: 'charging-3',
    parkingSpaceId: null,
    title: 'Charger CP-B01 overheating',
    description: 'Charger housing is hot to the touch after 10 minutes of use.',
    images: ['https://picsum.photos/seed/IR-2004-1/640/480', 'https://picsum.photos/seed/IR-2004-2/640/480'],
    severity: IncidentSeverity.CRITICAL,
    status: IncidentStatus.IN_PROGRESS,
    reportedAt: timeOffset(-5.2),
    assignedAt: timeOffset(-5.0),
    startedAt: timeOffset(-4.5),
    resolvedAt: null,
    resolutionResult: null,
    createdAt: timeOffset(-5.2),
    updatedAt: timeOffset(-4.5),
  },
  {
    id: 'incident-ir-5',
    code: 'IR-2005',
    hubId: 'hub-2',
    reporterId: 'user-student-1',
    assignedTo: 'user-maintenance-1',
    targetType: IncidentTargetType.VEHICLE,
    vehicleId: 'vehicle-3',
    chargingPointId: null,
    parkingSpaceId: null,
    title: 'Replace tyre on e-moped ES-1138',
    description: 'Front tyre is flat and the rim is scratched.',
    images: ['https://picsum.photos/seed/IR-2005-1/640/480', 'https://picsum.photos/seed/IR-2005-2/640/480'],
    severity: IncidentSeverity.MEDIUM,
    status: IncidentStatus.IN_PROGRESS,
    reportedAt: timeOffset(-6.2),
    assignedAt: timeOffset(-6.0),
    startedAt: timeOffset(-5.2),
    resolvedAt: null,
    resolutionResult: null,
    createdAt: timeOffset(-6.2),
    updatedAt: timeOffset(-4.0),
  },
  {
    id: 'incident-ir-6',
    code: 'IR-2006',
    hubId: 'hub-3',
    reporterId: 'user-student-1',
    assignedTo: 'user-maintenance-1',
    targetType: IncidentTargetType.PARKING_SPACE,
    vehicleId: null,
    chargingPointId: null,
    parkingSpaceId: 'parking-9',
    title: 'Parking sensor P-C01 not reporting',
    description: 'Sensor at slot P-C01 stopped sending occupancy updates.',
    images: ['https://picsum.photos/seed/IR-2006-1/640/480', 'https://picsum.photos/seed/IR-2006-2/640/480'],
    severity: IncidentSeverity.MEDIUM,
    status: IncidentStatus.ASSIGNED,
    reportedAt: timeOffset(-1.7),
    assignedAt: timeOffset(-1.5),
    startedAt: null,
    resolvedAt: null,
    resolutionResult: null,
    createdAt: timeOffset(-1.7),
    updatedAt: timeOffset(-1.5),
  },
  {
    id: 'incident-ir-7',
    code: 'IR-2007',
    hubId: 'hub-3',
    reporterId: 'user-student-1',
    assignedTo: 'user-maintenance-1',
    targetType: IncidentTargetType.VEHICLE,
    vehicleId: 'vehicle-10',
    chargingPointId: null,
    parkingSpaceId: null,
    title: 'Check brake lever on e-bike EB-3050',
    description: 'Student reports the rear brake lever feels loose.',
    images: Prisma.DbNull,
    severity: IncidentSeverity.LOW,
    status: IncidentStatus.ASSIGNED,
    reportedAt: timeOffset(-4.2),
    assignedAt: timeOffset(-4.0),
    startedAt: null,
    resolvedAt: null,
    resolutionResult: null,
    createdAt: timeOffset(-4.2),
    updatedAt: timeOffset(-4.0),
  },
  {
    id: 'incident-ir-90',
    code: 'IR-2090',
    hubId: 'hub-2',
    reporterId: 'user-student-1',
    assignedTo: 'user-maintenance-1',
    targetType: IncidentTargetType.VEHICLE,
    vehicleId: 'vehicle-8',
    chargingPointId: null,
    parkingSpaceId: null,
    title: 'Tighten handlebar on e-bike EB-2099',
    description: 'Handlebar wobbles at speed.',
    images: Prisma.DbNull,
    severity: IncidentSeverity.LOW,
    status: IncidentStatus.RESOLVED,
    reportedAt: timeOffset(-288.2),
    assignedAt: timeOffset(-288.0),
    startedAt: timeOffset(-286.0),
    resolvedAt: timeOffset(-264.0),
    resolutionResult: 'Tightened the stem bolt.',
    createdAt: timeOffset(-288.2),
    updatedAt: timeOffset(-264.0),
  },
  {
    id: 'incident-ir-98',
    code: 'IR-2098',
    hubId: 'hub-2',
    reporterId: 'user-student-1',
    assignedTo: 'user-maintenance-1',
    targetType: IncidentTargetType.HUB_FACILITY,
    vehicleId: null,
    chargingPointId: null,
    parkingSpaceId: null,
    title: 'Replace light at parking row B',
    description: 'Two ceiling lights are out above row B.',
    images: Prisma.DbNull,
    severity: IncidentSeverity.LOW,
    status: IncidentStatus.RESOLVED,
    reportedAt: timeOffset(-96.2),
    assignedAt: timeOffset(-96.0),
    startedAt: timeOffset(-95.0),
    resolvedAt: timeOffset(-76.0),
    resolutionResult: 'Swapped both lamps; row B is lit again.',
    createdAt: timeOffset(-96.2),
    updatedAt: timeOffset(-76.0),
  },
  {
    id: 'incident-ir-99',
    code: 'IR-2099',
    hubId: 'hub-1',
    reporterId: 'user-student-1',
    assignedTo: 'user-maintenance-1',
    targetType: IncidentTargetType.PARKING_SPACE,
    vehicleId: null,
    chargingPointId: null,
    parkingSpaceId: 'parking-3',
    title: 'Realign dock lock P-03',
    description: 'Dock lock does not engage on slot P-03.',
    images: ['https://picsum.photos/seed/IR-2099-1/640/480', 'https://picsum.photos/seed/IR-2099-2/640/480'],
    severity: IncidentSeverity.MEDIUM,
    status: IncidentStatus.RESOLVED,
    reportedAt: timeOffset(-33.2),
    assignedAt: timeOffset(-33.0),
    startedAt: timeOffset(-32.0),
    resolvedAt: timeOffset(-31.0),
    resolutionResult: 'Realigned the lock bracket; locks and releases correctly.',
    createdAt: timeOffset(-33.2),
    updatedAt: timeOffset(-31.0),
  },
];

export const MAINTENANCE_TASKS: Array<Prisma.MaintenanceTaskUncheckedCreateInput> = [
  {
    id: 'TASK-001',
    incidentId: 'incident-ir-1',
    hubId: 'hub-1',
    title: 'Inspect charger CP-01',
    description: 'Charging cable is damaged — the charger does not detect the e-bike.',
    severity: IncidentSeverity.HIGH,
    status: MaintenanceTaskStatus.ASSIGNED,
    assignedTo: 'user-maintenance-1',
    assignedBy: 'user-system-operator-1',
    assignedAt: timeOffset(-1.0),
    acceptedAt: null,
    startedAt: null,
    completedAt: null,
    block: Prisma.DbNull,
    result: Prisma.DbNull,
    activity: [
      { status: MaintenanceTaskStatus.ASSIGNED, actorId: 'user-system-operator-1', actorName: 'System Operator Demo', actorRole: Role.SYSTEM_OPERATOR, note: 'From incident IR-2001 (HIGH). Equipment locked as Unavailable.', at: timeOffset(-1.0) },
    ],
    createdAt: timeOffset(-1.0),
    updatedAt: timeOffset(-1.0),
  },
  {
    id: 'TASK-002',
    incidentId: 'incident-ir-2',
    hubId: 'hub-1',
    title: 'Replace charging cable CP-02',
    description: 'Cable insulation is cracked near the connector.',
    severity: IncidentSeverity.HIGH,
    status: MaintenanceTaskStatus.COMPLETED,
    assignedTo: 'user-maintenance-1',
    assignedBy: 'user-system-operator-1',
    assignedAt: timeOffset(-30.0),
    acceptedAt: timeOffset(-29.5),
    startedAt: timeOffset(-29.0),
    completedAt: timeOffset(-27.0),
    block: Prisma.DbNull,
    result: { text: 'Replaced the cable and tested with 2 e-bikes — both charge normally.', reportedBy: 'Maintenance Demo', reportedAt: timeOffset(-27.0) },
    activity: [
      { status: MaintenanceTaskStatus.ASSIGNED, actorId: 'user-system-operator-1', actorName: 'System Operator Demo', actorRole: Role.SYSTEM_OPERATOR, note: 'From incident IR-2002 (HIGH).', at: timeOffset(-30.0) },
      { status: MaintenanceTaskStatus.ACCEPTED, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: null, at: timeOffset(-29.5) },
      { status: MaintenanceTaskStatus.IN_PROGRESS, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: null, at: timeOffset(-29.0) },
      { status: MaintenanceTaskStatus.COMPLETED, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: 'Replaced the cable and tested with 2 e-bikes — both charge normally.', at: timeOffset(-27.0) },
    ],
    createdAt: timeOffset(-30.0),
    updatedAt: timeOffset(-27.0),
  },
  {
    id: 'TASK-003',
    incidentId: 'incident-ir-3',
    hubId: 'hub-2',
    title: 'Reset parking barrier at entrance',
    description: 'Entrance barrier stays down after a valid scan.',
    severity: IncidentSeverity.LOW,
    status: MaintenanceTaskStatus.ACCEPTED,
    assignedTo: 'user-maintenance-1',
    assignedBy: 'user-system-operator-1',
    assignedAt: timeOffset(-7.0),
    acceptedAt: timeOffset(-6.5),
    startedAt: null,
    completedAt: null,
    block: Prisma.DbNull,
    result: Prisma.DbNull,
    activity: [
      { status: MaintenanceTaskStatus.ASSIGNED, actorId: 'user-system-operator-1', actorName: 'System Operator Demo', actorRole: Role.SYSTEM_OPERATOR, note: 'From incident IR-2003 (LOW).', at: timeOffset(-7.0) },
      { status: MaintenanceTaskStatus.ACCEPTED, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: 'Will go right after lunch.', at: timeOffset(-6.5) },
    ],
    createdAt: timeOffset(-7.0),
    updatedAt: timeOffset(-6.5),
  },
  {
    id: 'TASK-004',
    incidentId: 'incident-ir-4',
    hubId: 'hub-2',
    title: 'Charger CP-B01 overheating',
    description: 'Charger housing is hot to the touch after 10 minutes of use.',
    severity: IncidentSeverity.CRITICAL,
    status: MaintenanceTaskStatus.IN_PROGRESS,
    assignedTo: 'user-maintenance-1',
    assignedBy: 'user-system-operator-1',
    assignedAt: timeOffset(-5.0),
    acceptedAt: timeOffset(-4.8),
    startedAt: timeOffset(-4.5),
    completedAt: null,
    block: Prisma.DbNull,
    result: Prisma.DbNull,
    activity: [
      { status: MaintenanceTaskStatus.ASSIGNED, actorId: 'user-system-operator-1', actorName: 'System Operator Demo', actorRole: Role.SYSTEM_OPERATOR, note: 'From incident IR-2004 (CRITICAL).', at: timeOffset(-5.0) },
      { status: MaintenanceTaskStatus.ACCEPTED, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: 'On my way — about 20 min.', at: timeOffset(-4.8) },
      { status: MaintenanceTaskStatus.IN_PROGRESS, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: 'Arrived at hub, checking the cooling fan.', at: timeOffset(-4.5) },
    ],
    createdAt: timeOffset(-5.0),
    updatedAt: timeOffset(-4.5),
  },
  {
    id: 'TASK-005',
    incidentId: 'incident-ir-5',
    hubId: 'hub-2',
    title: 'Replace tyre on e-moped ES-1138',
    description: 'Front tyre is flat and the rim is scratched.',
    severity: IncidentSeverity.MEDIUM,
    status: MaintenanceTaskStatus.BLOCKED,
    assignedTo: 'user-maintenance-1',
    assignedBy: 'user-system-operator-1',
    assignedAt: timeOffset(-6.0),
    acceptedAt: timeOffset(-5.8),
    startedAt: timeOffset(-5.2),
    completedAt: null,
    block: { reason: MaintenanceBlockReason.MISSING_PARTS, note: 'Replacement tyre not in the van — waiting for the warehouse.', blockedAt: timeOffset(-4.0) },
    result: Prisma.DbNull,
    activity: [
      { status: MaintenanceTaskStatus.ASSIGNED, actorId: 'user-system-operator-1', actorName: 'System Operator Demo', actorRole: Role.SYSTEM_OPERATOR, note: 'From incident IR-2005 (MEDIUM).', at: timeOffset(-6.0) },
      { status: MaintenanceTaskStatus.ACCEPTED, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: null, at: timeOffset(-5.8) },
      { status: MaintenanceTaskStatus.IN_PROGRESS, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: null, at: timeOffset(-5.2) },
      { status: MaintenanceTaskStatus.BLOCKED, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: 'Replacement tyre not in the van — waiting for the warehouse.', at: timeOffset(-4.0) },
    ],
    createdAt: timeOffset(-6.0),
    updatedAt: timeOffset(-4.0),
  },
  {
    id: 'TASK-006',
    incidentId: 'incident-ir-6',
    hubId: 'hub-3',
    title: 'Parking sensor P-C01 not reporting',
    description: 'Sensor at slot P-C01 stopped sending occupancy updates.',
    severity: IncidentSeverity.MEDIUM,
    status: MaintenanceTaskStatus.ASSIGNED,
    assignedTo: 'user-maintenance-1',
    assignedBy: 'user-system-operator-1',
    assignedAt: timeOffset(-1.5),
    acceptedAt: null,
    startedAt: null,
    completedAt: null,
    block: Prisma.DbNull,
    result: Prisma.DbNull,
    activity: [
      { status: MaintenanceTaskStatus.ASSIGNED, actorId: 'user-system-operator-1', actorName: 'System Operator Demo', actorRole: Role.SYSTEM_OPERATOR, note: 'From incident IR-2006 (MEDIUM).', at: timeOffset(-1.5) },
    ],
    createdAt: timeOffset(-1.5),
    updatedAt: timeOffset(-1.5),
  },
  {
    id: 'TASK-007',
    incidentId: 'incident-ir-7',
    hubId: 'hub-3',
    title: 'Check brake lever on e-bike EB-3050',
    description: 'Student reports the rear brake lever feels loose.',
    severity: IncidentSeverity.LOW,
    status: MaintenanceTaskStatus.ASSIGNED,
    assignedTo: 'user-maintenance-1',
    assignedBy: 'user-system-operator-1',
    assignedAt: timeOffset(-4.0),
    acceptedAt: null,
    startedAt: null,
    completedAt: null,
    block: Prisma.DbNull,
    result: Prisma.DbNull,
    activity: [
      { status: MaintenanceTaskStatus.ASSIGNED, actorId: 'user-system-operator-1', actorName: 'System Operator Demo', actorRole: Role.SYSTEM_OPERATOR, note: 'From incident IR-2007 (LOW).', at: timeOffset(-4.0) },
    ],
    createdAt: timeOffset(-4.0),
    updatedAt: timeOffset(-4.0),
  },
  {
    id: 'TASK-090',
    incidentId: 'incident-ir-90',
    hubId: 'hub-2',
    title: 'Tighten handlebar on e-bike EB-2099',
    description: 'Handlebar wobbles at speed.',
    severity: IncidentSeverity.LOW,
    status: MaintenanceTaskStatus.COMPLETED,
    assignedTo: 'user-maintenance-1',
    assignedBy: 'user-system-operator-1',
    assignedAt: timeOffset(-288.0),
    acceptedAt: timeOffset(-287.0),
    startedAt: timeOffset(-286.0),
    completedAt: timeOffset(-264.0),
    block: Prisma.DbNull,
    result: { text: 'Tightened the stem bolt.', reportedBy: 'Maintenance Demo', reportedAt: timeOffset(-264.0) },
    activity: [
      { status: MaintenanceTaskStatus.ASSIGNED, actorId: 'user-system-operator-1', actorName: 'System Operator Demo', actorRole: Role.SYSTEM_OPERATOR, note: 'From incident IR-2090 (LOW).', at: timeOffset(-288.0) },
      { status: MaintenanceTaskStatus.ACCEPTED, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: null, at: timeOffset(-287.0) },
      { status: MaintenanceTaskStatus.IN_PROGRESS, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: null, at: timeOffset(-286.0) },
      { status: MaintenanceTaskStatus.COMPLETED, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: 'Tightened the stem bolt.', at: timeOffset(-264.0) },
    ],
    createdAt: timeOffset(-288.0),
    updatedAt: timeOffset(-264.0),
  },
  {
    id: 'TASK-098',
    incidentId: 'incident-ir-98',
    hubId: 'hub-2',
    title: 'Replace light at parking row B',
    description: 'Two ceiling lights are out above row B.',
    severity: IncidentSeverity.LOW,
    status: MaintenanceTaskStatus.COMPLETED,
    assignedTo: 'user-maintenance-1',
    assignedBy: 'user-system-operator-1',
    assignedAt: timeOffset(-96.0),
    acceptedAt: timeOffset(-95.5),
    startedAt: timeOffset(-95.0),
    completedAt: timeOffset(-76.0),
    block: Prisma.DbNull,
    result: { text: 'Swapped both lamps; row B is lit again.', reportedBy: 'Maintenance Demo', reportedAt: timeOffset(-76.0) },
    activity: [
      { status: MaintenanceTaskStatus.ASSIGNED, actorId: 'user-system-operator-1', actorName: 'System Operator Demo', actorRole: Role.SYSTEM_OPERATOR, note: 'From incident IR-2098 (LOW).', at: timeOffset(-96.0) },
      { status: MaintenanceTaskStatus.ACCEPTED, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: null, at: timeOffset(-95.5) },
      { status: MaintenanceTaskStatus.IN_PROGRESS, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: null, at: timeOffset(-95.0) },
      { status: MaintenanceTaskStatus.COMPLETED, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: 'Swapped both lamps; row B is lit again.', at: timeOffset(-76.0) },
    ],
    createdAt: timeOffset(-96.0),
    updatedAt: timeOffset(-76.0),
  },
  {
    id: 'TASK-099',
    incidentId: 'incident-ir-99',
    hubId: 'hub-1',
    title: 'Realign dock lock P-03',
    description: 'Dock lock does not engage on slot P-03.',
    severity: IncidentSeverity.MEDIUM,
    status: MaintenanceTaskStatus.COMPLETED,
    assignedTo: 'user-maintenance-1',
    assignedBy: 'user-system-operator-1',
    assignedAt: timeOffset(-33.0),
    acceptedAt: timeOffset(-32.5),
    startedAt: timeOffset(-32.0),
    completedAt: timeOffset(-31.0),
    block: Prisma.DbNull,
    result: { text: 'Realigned the lock bracket; locks and releases correctly.', reportedBy: 'Maintenance Demo', reportedAt: timeOffset(-31.0) },
    activity: [
      { status: MaintenanceTaskStatus.ASSIGNED, actorId: 'user-system-operator-1', actorName: 'System Operator Demo', actorRole: Role.SYSTEM_OPERATOR, note: 'From incident IR-2099 (MEDIUM).', at: timeOffset(-33.0) },
      { status: MaintenanceTaskStatus.ACCEPTED, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: null, at: timeOffset(-32.5) },
      { status: MaintenanceTaskStatus.IN_PROGRESS, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: null, at: timeOffset(-32.0) },
      { status: MaintenanceTaskStatus.COMPLETED, actorId: 'user-maintenance-1', actorName: 'Maintenance Demo', actorRole: Role.MAINTENANCE_STAFF, note: 'Realigned the lock bracket; locks and releases correctly.', at: timeOffset(-31.0) },
    ],
    createdAt: timeOffset(-33.0),
    updatedAt: timeOffset(-31.0),
  },
];

export const MAINTENANCE_TEAMS: Array<Prisma.MaintenanceTeamUncheckedCreateInput> = [
  {
    id: 'TEAM-B',
    name: 'Field Maintenance B',
    hubIds: ['hub-1', 'hub-2', 'hub-3'],
    memberIds: ['user-maintenance-1'],
  },
];

// ==========================================
// 3. EXECUTION PIPELINE (DAG SEQUENCE)
// ==========================================

function requireSeedId(id: string | undefined, entity: string): string {
  if (!id) {
    throw new Error(`Seed record for ${entity} is missing required id.`);
  }
  return id;
}

async function main() {
  console.log('🚀 Running Clean Standalone Prisma Database Seeder...');
  const start = Date.now();

  try {
    // Step 1: Hubs
    console.log('📦 1/15 Seeding Hubs...');
    for (const data of HUBS) {
      await prisma.hub.upsert({ where: { id: requireSeedId(data.id, 'Hub') }, update: data, create: data });
    }

    // Step 2: Vehicle Types
    console.log('📦 2/15 Seeding Vehicle Types...');
    for (const data of VEHICLE_TYPES) {
      await prisma.vehicleType.upsert({ where: { id: requireSeedId(data.id, 'VehicleType') }, update: data, create: data });
    }

    // Step 3: Users
    console.log('📦 3/15 Seeding Users...');
    for (const data of USERS) {
      await prisma.user.upsert({ where: { id: requireSeedId(data.id, 'User') }, update: data, create: data });
    }

    // Step 4: Parking Spaces
    console.log('📦 4/15 Seeding Parking Spaces...');
    for (const data of PARKING_SPACES) {
      await prisma.parkingSpace.upsert({ where: { id: requireSeedId(data.id, 'ParkingSpace') }, update: data, create: data });
    }

    // Step 5: Charging Points
    console.log('📦 5/15 Seeding Charging Points...');
    for (const data of CHARGING_POINTS) {
      await prisma.chargingPoint.upsert({ where: { id: requireSeedId(data.id, 'ChargingPoint') }, update: data, create: data });
    }

    // Step 6: Vehicles
    console.log('📦 6/15 Seeding Vehicles...');
    for (const data of VEHICLES) {
      await prisma.vehicle.upsert({ where: { id: requireSeedId(data.id, 'Vehicle') }, update: data, create: data });
    }

    // Step 7: Smart Charging Policies
    console.log('📦 7/15 Seeding Smart Charging Policies...');
    for (const data of SMART_CHARGING_POLICIES) {
      await prisma.smartChargingPolicy.upsert({ where: { id: requireSeedId(data.id, 'SmartChargingPolicy') }, update: data, create: data });
    }

    // Step 8: Vehicle Reservations
    console.log('📦 8/15 Seeding Vehicle Reservations...');
    for (const data of VEHICLE_RESERVATIONS) {
      await prisma.vehicleReservation.upsert({ where: { id: requireSeedId(data.id, 'VehicleReservation') }, update: data, create: data });
    }

    // Step 9: Parking Reservations
    console.log('📦 9/15 Seeding Parking Reservations...');
    for (const data of PARKING_RESERVATIONS) {
      await prisma.parkingReservation.upsert({ where: { id: requireSeedId(data.id, 'ParkingReservation') }, update: data, create: data });
    }

    // Step 10: Parking Sessions
    console.log('📦 10/15 Seeding Parking Sessions...');
    for (const data of PARKING_SESSIONS) {
      await prisma.parkingSession.upsert({ where: { id: requireSeedId(data.id, 'ParkingSession') }, update: data, create: data });
    }

    // Step 11: Charging Reservations
    console.log('📦 11/15 Seeding Charging Reservations...');
    await prisma.chargingReservation.deleteMany({
      where: { source: 'MY_EV', status: ReservationStatus.PENDING },
    });
    for (const data of CHARGING_RESERVATIONS) {
      await prisma.chargingReservation.upsert({ where: { id: requireSeedId(data.id, 'ChargingReservation') }, update: data, create: data });
    }

    // Step 12: Trips
    console.log('📦 12/15 Seeding Trips...');
    for (const data of TRIPS) {
      await prisma.trip.upsert({ where: { id: requireSeedId(data.id, 'Trip') }, update: data, create: data });
    }

    // Step 13: Dispatch Orders & Order Items
    console.log('📦 13/15 Seeding Dispatch Orders & Items...');
    for (const data of DISPATCH_ORDERS) {
      await prisma.dispatchOrder.upsert({ where: { id: requireSeedId(data.id, 'DispatchOrder') }, update: data, create: data });
    }
    for (const data of DISPATCH_ORDER_ITEMS) {
      await prisma.dispatchOrderItem.upsert({ where: { id: requireSeedId(data.id, 'DispatchOrderItem') }, update: data, create: data });
    }

    // Step 14: Incidents
    console.log('📦 14/15 Seeding Incidents...');
    for (const data of INCIDENTS) {
      await prisma.incident.upsert({ where: { id: requireSeedId(data.id, 'Incident') }, update: data, create: data });
    }

    // Step 15: Maintenance Tasks & Teams
    console.log('📦 15/15 Seeding Maintenance Tasks & Teams...');
    for (const data of MAINTENANCE_TASKS) {
      await prisma.maintenanceTask.upsert({ where: { id: requireSeedId(data.id, 'MaintenanceTask') }, update: data, create: data });
    }
    for (const data of MAINTENANCE_TEAMS) {
      await prisma.maintenanceTeam.upsert({ where: { id: requireSeedId(data.id, 'MaintenanceTeam') }, update: data, create: data });
    }

    const elapsed = ((Date.now() - start) / 1000).toFixed(2);
    console.log(`\n✨ Database Seeding Completed Successfully in ${elapsed}s! (Zero Legacy Dependencies)`);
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
