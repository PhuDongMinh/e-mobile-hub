import {
  ChargingPointStatus,
  ChargingSessionStatus,
  HubStatus,
  ParkingReservationOrigin,
  ParkingSessionStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  Role,
  SpaceAllocationType,
  TripStatus,
  UserStatus,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import type {
  ChargingPoint as PrismaChargingPoint,
  ChargingReservation as PrismaChargingReservation,
  ChargingSession as PrismaChargingSession,
  Hub as PrismaHub,
  ParkingReservation as PrismaParkingReservation,
  ParkingSession as PrismaParkingSession,
  ParkingSpace as PrismaParkingSpace,
  Trip as PrismaTrip,
  User as PrismaUser,
  Vehicle as PrismaVehicle,
  VehicleReservation as PrismaVehicleReservation,
  VehicleType as PrismaVehicleType,
} from '../../generated/prisma/index.js';
import type { Trip } from '../../modules/bookings/trips/trip.model.js';
import type {
  ChargingPoint,
  ChargingReservation,
  ChargingSession,
} from '../../modules/charging/charging.model.js';
import type { Hub } from '../../modules/hubs/hub.model.js';
import type {
  ParkingReservation,
  ParkingSession,
  ParkingSpace,
} from '../../modules/parking/parking.model.js';
import type { User } from '../../modules/users/user.model.js';
import type { Vehicle, VehicleReservation, VehicleType } from '../../modules/vehicles/vehicle.model.js';

/**
 * Shared Prisma-to-domain row mappers reused across PostgreSQL repositories
 * so nullable normalization and enum narrowing stay consistent in one place.
 */
export function toHubModel(row: PrismaHub): Hub {
  return {
    id: row.id,
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    address: row.address ?? null,
    totalParkingCapacity: row.totalParkingCapacity,
    maxHubPowerKw: row.maxHubPowerKw,
    status: row.status as HubStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toUserModel(row: PrismaUser): User {
  return {
    id: row.id,
    email: row.email,
    phoneNumber: row.phoneNumber ?? null,
    passwordHash: row.passwordHash,
    fullName: row.fullName,
    studentId: row.studentId ?? null,
    role: row.role as Role,
    managedHubId: row.managedHubId ?? null,
    status: row.status as UserStatus,
    blockedUntil: row.blockedUntil ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toVehicleTypeModel(row: PrismaVehicleType): VehicleType {
  return {
    id: row.id,
    name: row.name,
    category: row.category as VehicleCategory,
    batteryCapacityKwh: row.batteryCapacityKwh,
    maxRangeKm: row.maxRangeKm,
    maxChargingPowerKw: row.maxChargingPowerKw,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toVehicleModel(row: PrismaVehicle): Vehicle {
  return {
    id: row.id,
    vehicleTypeId: row.vehicleTypeId,
    code: row.code,
    plateNumber: row.plateNumber ?? null,
    currentHubId: row.currentHubId ?? null,
    currentParkingSpaceId: row.currentParkingSpaceId ?? null,
    status: row.status as VehicleStatus,
    currentBatterySoc: row.currentBatterySoc,
    totalDistanceKm: row.totalDistanceKm,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toParkingSpaceModel(row: PrismaParkingSpace): ParkingSpace {
  return {
    id: row.id,
    hubId: row.hubId,
    slotNumber: row.slotNumber,
    allocationType: row.allocationType as SpaceAllocationType,
    allowedVehicleType: row.allowedVehicleType as VehicleCategory,
    status: row.status as ParkingSpaceStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toParkingReservationModel(row: PrismaParkingReservation): ParkingReservation {
  return {
    id: row.id,
    bookingCode: row.bookingCode ?? null,
    userId: row.userId,
    hubId: row.hubId,
    parkingSpaceId: row.parkingSpaceId,
    vehicleCategory: row.vehicleCategory as VehicleCategory,
    status: row.status as ReservationStatus,
    chargingRequested: row.chargingRequested,
    origin: row.origin as ParkingReservationOrigin,
    startTime: row.startTime,
    endTime: row.endTime,
    cancelledAt: row.cancelledAt ?? null,
    timezoneOffset: row.timezoneOffset ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toParkingSessionModel(row: PrismaParkingSession): ParkingSession {
  return {
    id: row.id,
    parkingReservationId: row.parkingReservationId,
    checkInAt: row.checkInAt,
    checkOutAt: row.checkOutAt ?? null,
    status: row.status as ParkingSessionStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toChargingPointModel(row: PrismaChargingPoint): ChargingPoint {
  return {
    id: row.id,
    hubId: row.hubId,
    parkingSpaceId: row.parkingSpaceId ?? null,
    code: row.code,
    model: row.model ?? null,
    maxPowerKw: row.maxPowerKw,
    status: row.status as ChargingPointStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toChargingReservationModel(row: PrismaChargingReservation): ChargingReservation {
  return {
    id: row.id,
    bookingCode: row.bookingCode ?? null,
    userId: row.userId ?? null,
    vehicleId: row.vehicleId ?? null,
    parkingReservationId: row.parkingReservationId ?? null,
    hubId: row.hubId,
    chargingPointId: row.chargingPointId,
    appliedPolicyId: row.appliedPolicyId ?? null,
    source: row.source,
    vehicleLabel: row.vehicleLabel ?? null,
    port: row.port ?? null,
    batteryStart: row.batteryStart ?? null,
    targetBattery: row.targetBattery ?? null,
    isForced: row.isForced,
    allocatedPowerKw: row.allocatedPowerKw,
    status: row.status as ReservationStatus,
    startTime: row.startTime,
    endTime: row.endTime,
    cancelledAt: row.cancelledAt ?? null,
    timezoneOffset: row.timezoneOffset ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toChargingSessionModel(row: PrismaChargingSession): ChargingSession {
  return {
    id: row.id,
    chargingReservationId: row.chargingReservationId,
    startedAt: row.startedAt,
    endedAt: row.endedAt ?? null,
    currentBattery: row.currentBattery ?? null,
    finalBattery: row.finalBattery ?? null,
    totalEnergyKwh: row.totalEnergyKwh,
    status: row.status as ChargingSessionStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toVehicleReservationModel(row: PrismaVehicleReservation): VehicleReservation {
  return {
    id: row.id,
    userId: row.userId,
    vehicleId: row.vehicleId,
    pickupHubId: row.pickupHubId,
    destinationHubId: row.destinationHubId,
    status: row.status as ReservationStatus,
    startTime: row.startTime,
    endTime: row.endTime,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toTripModel(row: PrismaTrip): Trip {
  return {
    id: row.id,
    userId: row.userId,
    vehicleId: row.vehicleId,
    reservationId: row.reservationId,
    startHubId: row.startHubId,
    startParkingSpaceId: row.startParkingSpaceId,
    startTime: row.startTime,
    startBatterySoc: row.startBatterySoc,
    endHubId: row.endHubId ?? null,
    endParkingSpaceId: row.endParkingSpaceId ?? null,
    endTime: row.endTime ?? null,
    endBatterySoc: row.endBatterySoc ?? null,
    distanceKm: row.distanceKm,
    status: row.status as TripStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
