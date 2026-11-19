import {
  HubStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  SpaceAllocationType,
  TripStatus,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { ReservationErrorCode, TripErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import prisma from '../../../../core/database/prisma.js';
import { isPrismaRecordNotFound } from '../../../../core/database/prisma-errors.js';
import { BadRequestError, ConflictError } from '../../../../core/errors/app.error.js';
import {
  Hub as PrismaHub,
  ParkingSpace as PrismaParkingSpace,
  Prisma,
  Trip as PrismaTrip,
  Vehicle as PrismaVehicle,
  VehicleReservation as PrismaVehicleReservation,
  VehicleType as PrismaVehicleType,
} from '../../../../generated/prisma/index.js';
import { Hub } from '../../../hubs/hub.model.js';
import { normalizeHubId } from '../../../hubs/repository/hubs.prisma.repo.js';
import { ParkingSpace } from '../../../parking/parking.model.js';
import { Vehicle, VehicleReservation, VehicleType } from '../../../vehicles/vehicle.model.js';
import { Trip } from '../trip.model.js';
import { ConfirmReturnTxParams, ITripRepository, TripRecord } from './trips.repo.js';

function toHubModel(row: PrismaHub): Hub {
  return {
    id: row.id,
    name: row.name,
    latitude: row.latitude,
    longitude: row.longitude,
    address: row.address ?? null,
    totalParkingCapacity: row.totalParkingCapacity,
    status: row.status as HubStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toVehicleTypeModel(row: PrismaVehicleType): VehicleType {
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

function toVehicleModel(row: PrismaVehicle): Vehicle {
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

function toParkingSpaceModel(row: PrismaParkingSpace): ParkingSpace {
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

function toVehicleReservationModel(row: PrismaVehicleReservation): VehicleReservation {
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

type DetailedTripRow = PrismaTrip & {
  vehicle?: (PrismaVehicle & { vehicleType?: PrismaVehicleType | null }) | null;
  startHub?: PrismaHub | null;
  endHub?: PrismaHub | null;
  endParkingSpace?: PrismaParkingSpace | null;
  reservation?: (PrismaVehicleReservation & { destinationHub?: PrismaHub | null }) | null;
};

function toTripModel(row: PrismaTrip): Trip {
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

function toTripRecord(row: DetailedTripRow): TripRecord {
  return {
    ...toTripModel(row),
    vehicle: row.vehicle
      ? {
          ...toVehicleModel(row.vehicle),
          vehicleType: row.vehicle.vehicleType ? toVehicleTypeModel(row.vehicle.vehicleType) : null,
        }
      : null,
    startHub: row.startHub ? toHubModel(row.startHub) : null,
    endHub: row.endHub ? toHubModel(row.endHub) : null,
    endParkingSpace: row.endParkingSpace ? toParkingSpaceModel(row.endParkingSpace) : null,
    reservation: row.reservation
      ? {
          ...toVehicleReservationModel(row.reservation),
          destinationHub: row.reservation.destinationHub
            ? toHubModel(row.reservation.destinationHub)
            : null,
        }
      : null,
  };
}

const TRIP_INCLUDE = {
  vehicle: {
    include: { vehicleType: true },
  },
  startHub: true,
  endHub: true,
  endParkingSpace: true,
  reservation: {
    include: { destinationHub: true },
  },
} as const;

export class TripPrismaRepository implements ITripRepository {
  async findAll(): Promise<Trip[]> {
    const rows = await prisma.trip.findMany({ orderBy: { createdAt: 'desc' } });
    return rows.map(toTripModel);
  }

  async findById(id: string): Promise<Trip | null> {
    const row = await prisma.trip.findUnique({ where: { id } });
    return row ? toTripModel(row) : null;
  }

  async findByUserId(userId: string): Promise<Trip[]> {
    const rows = await prisma.trip.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toTripModel);
  }

  async findActiveByUserId(userId: string): Promise<TripRecord | null> {
    const row = await prisma.trip.findFirst({
      where: { userId, status: TripStatus.ONGOING },
      include: TRIP_INCLUDE,
      orderBy: { startTime: 'desc' },
    });
    return row ? toTripRecord(row) : null;
  }

  async findByReservationId(reservationId: string): Promise<Trip | null> {
    const row = await prisma.trip.findUnique({ where: { reservationId } });
    return row ? toTripModel(row) : null;
  }

  async findByIdDetailed(tripId: string): Promise<TripRecord | null> {
    const row = await prisma.trip.findUnique({
      where: { id: tripId },
      include: TRIP_INCLUDE,
    });
    return row ? toTripRecord(row) : null;
  }

  async listDetailed(
    filter: { userId?: string; status?: TripStatus } = {}
  ): Promise<TripRecord[]> {
    const where: Prisma.TripWhereInput = {};
    if (filter.userId !== undefined) where.userId = filter.userId;
    if (filter.status !== undefined) where.status = filter.status;

    const rows = await prisma.trip.findMany({
      where,
      include: TRIP_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toTripRecord);
  }

  async findHubById(hubId: string): Promise<Hub | null> {
    const row = await prisma.hub.findUnique({ where: { id: normalizeHubId(hubId) } });
    return row ? toHubModel(row) : null;
  }

  async listActiveHubs(): Promise<Hub[]> {
    const rows = await prisma.hub.findMany({
      where: { status: HubStatus.ACTIVE },
      orderBy: { id: 'asc' },
    });
    return rows.map(toHubModel);
  }

  async findAvailableReturnSpaces(hubId: string): Promise<ParkingSpace[]> {
    const resolvedHubId = normalizeHubId(hubId);
    const rows = await prisma.parkingSpace.findMany({
      where: {
        hubId: resolvedHubId,
        status: ParkingSpaceStatus.AVAILABLE,
        allocationType: {
          in: [SpaceAllocationType.SHARED_ONLY, SpaceAllocationType.FLEXIBLE],
        },
        parkedVehicle: { is: null },
      },
      orderBy: [{ allocationType: 'asc' }, { slotNumber: 'asc' }],
    });
    return rows.map(toParkingSpaceModel);
  }

  async confirmReturnTx(params: ConfirmReturnTxParams): Promise<{
    trip: TripRecord;
    assignedSpace: ParkingSpace;
  }> {
    return prisma.$transaction(async (tx) => {
      const returnHubId = normalizeHubId(params.returnHubId);
      const candidates = await tx.parkingSpace.findMany({
        where: {
          hubId: returnHubId,
          status: ParkingSpaceStatus.AVAILABLE,
          allocationType: {
            in: [SpaceAllocationType.SHARED_ONLY, SpaceAllocationType.FLEXIBLE],
          },
          parkedVehicle: { is: null },
        },
        orderBy: [{ allocationType: 'asc' }, { slotNumber: 'asc' }],
      });

      const preferred = params.preferredSpaceId
        ? candidates.find(
            (p) => p.id === params.preferredSpaceId || p.slotNumber === params.preferredSpaceId
          )
        : undefined;
      const chosenSpace = preferred ?? candidates[0];

      if (!chosenSpace) {
        throw new BadRequestError(
          `No available parking spaces at hub '${returnHubId}'`,
          TripErrorCode.NO_PARKING_AVAILABLE
        );
      }

      const claimedSpace = await tx.parkingSpace.updateMany({
        where: {
          id: chosenSpace.id,
          status: ParkingSpaceStatus.AVAILABLE,
        },
        data: { status: ParkingSpaceStatus.OCCUPIED },
      });
      if (claimedSpace.count === 0) {
        throw new ConflictError(
          'Selected parking bay was taken just before return completed. Please try again.',
          TripErrorCode.NO_PARKING_AVAILABLE
        );
      }

      const claimedTrip = await tx.trip.updateMany({
        where: { id: params.tripId, status: TripStatus.ONGOING },
        data: { status: TripStatus.COMPLETED },
      });
      if (claimedTrip.count === 0) {
        throw new ConflictError(
          'Trip is no longer in ONGOING status.',
          TripErrorCode.TRIP_NOT_ONGOING
        );
      }

      const existingVehicle = await tx.vehicle.findUnique({
        where: { id: params.vehicleId },
        select: { totalDistanceKm: true },
      });
      if (!existingVehicle) {
        throw new BadRequestError(
          `Vehicle '${params.vehicleId}' not found`,
          ReservationErrorCode.VEHICLE_NOT_AVAILABLE
        );
      }

      await tx.vehicle.update({
        where: { id: params.vehicleId },
        data: {
          status: VehicleStatus.AVAILABLE,
          currentHubId: returnHubId,
          currentParkingSpaceId: chosenSpace.id,
          currentBatterySoc: params.endBatterySoc,
          totalDistanceKm: Number(
            (existingVehicle.totalDistanceKm + params.distanceKm).toFixed(2)
          ),
        },
      });

      await tx.vehicleReservation.updateMany({
        where: {
          id: params.reservationId,
          status: { not: ReservationStatus.COMPLETED },
        },
        data: { status: ReservationStatus.COMPLETED },
      });

      const updatedTrip = await tx.trip.update({
        where: { id: params.tripId },
        data: {
          status: TripStatus.COMPLETED,
          endHubId: returnHubId,
          endParkingSpaceId: chosenSpace.id,
          endTime: params.endTime,
          distanceKm: params.distanceKm,
          endBatterySoc: params.endBatterySoc,
        },
        include: TRIP_INCLUDE,
      });

      return {
        trip: toTripRecord(updatedTrip),
        assignedSpace: {
          ...toParkingSpaceModel(chosenSpace),
          status: ParkingSpaceStatus.OCCUPIED,
        },
      };
    });
  }

  async create(data: Partial<Trip>): Promise<Trip> {
    const created = await prisma.trip.create({
      data: {
        ...(data.id !== undefined ? { id: data.id } : {}),
        userId: data.userId!,
        vehicleId: data.vehicleId!,
        reservationId: data.reservationId!,
        startHubId: data.startHubId!,
        startParkingSpaceId: data.startParkingSpaceId!,
        startTime: data.startTime ?? new Date(),
        startBatterySoc: data.startBatterySoc ?? 100,
        endHubId: data.endHubId ?? null,
        endParkingSpaceId: data.endParkingSpaceId ?? null,
        endTime: data.endTime ?? null,
        endBatterySoc: data.endBatterySoc ?? null,
        distanceKm: data.distanceKm ?? 0,
        status: data.status ?? TripStatus.ONGOING,
      },
    });
    return toTripModel(created);
  }

  async update(id: string, data: Partial<Trip>): Promise<Trip | null> {
    try {
      const updated = await prisma.trip.update({
        where: { id },
        data: {
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.endHubId !== undefined ? { endHubId: data.endHubId } : {}),
          ...(data.endParkingSpaceId !== undefined
            ? { endParkingSpaceId: data.endParkingSpaceId }
            : {}),
          ...(data.endTime !== undefined ? { endTime: data.endTime } : {}),
          ...(data.endBatterySoc !== undefined ? { endBatterySoc: data.endBatterySoc } : {}),
          ...(data.distanceKm !== undefined ? { distanceKm: data.distanceKm } : {}),
        },
      });
      return toTripModel(updated);
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return null;
      throw error;
    }
  }

  async delete(id: string): Promise<boolean> {
    try {
      await prisma.trip.delete({ where: { id } });
      return true;
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return false;
      throw error;
    }
  }
}
