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
import prisma from '../../../core/database/prisma.js';
import { isPrismaRecordNotFound } from '../../../core/database/prisma-errors.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../../core/errors/app.error.js';
import {
  Hub as PrismaHub,
  ParkingSpace as PrismaParkingSpace,
  Prisma,
  Trip as PrismaTrip,
  Vehicle as PrismaVehicle,
  VehicleReservation as PrismaVehicleReservation,
  VehicleType as PrismaVehicleType,
} from '../../../generated/prisma/index.js';
import { Trip } from '../../bookings/trips/trip.model.js';
import { Hub } from '../../hubs/hub.model.js';
import { normalizeHubId } from '../../hubs/repository/hubs.prisma.repo.js';
import { ParkingSpace } from '../../parking/parking.model.js';
import { Vehicle, VehicleReservation, VehicleType } from '../vehicle.model.js';
import {
  IVehicleRepository,
  ListVehicleReservationsResult,
  VehicleFilter,
  VehicleRecord,
  VehicleReservationFilter,
  VehicleReservationRecord,
} from '../vehicles.repository.js';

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

function toVehicleRecord(
  row: PrismaVehicle & {
    vehicleType?: PrismaVehicleType | null;
    currentHub?: PrismaHub | null;
    currentParkingSpace?: PrismaParkingSpace | null;
  }
): VehicleRecord {
  return {
    ...toVehicleModel(row),
    vehicleType: row.vehicleType ? toVehicleTypeModel(row.vehicleType) : null,
    currentHub: row.currentHub ? toHubModel(row.currentHub) : null,
    currentParkingSpace: row.currentParkingSpace
      ? toParkingSpaceModel(row.currentParkingSpace)
      : null,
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

const RESERVATION_INCLUDE = {
  vehicle: {
    include: {
      vehicleType: true,
      currentHub: true,
      currentParkingSpace: true,
    },
  },
  pickupHub: true,
  destinationHub: true,
} as const;

export class VehiclePrismaRepository implements IVehicleRepository {
  async findAll(): Promise<Vehicle[]> {
    const rows = await prisma.vehicle.findMany({ orderBy: { code: 'asc' } });
    return rows.map(toVehicleModel);
  }

  async findMany(filter?: VehicleFilter): Promise<VehicleRecord[]> {
    const where: Prisma.VehicleWhereInput = {};
    if (filter?.hubId) where.currentHubId = normalizeHubId(filter.hubId);
    if (filter?.status) where.status = filter.status;
    if (filter?.category) {
      where.vehicleType = { category: filter.category };
    }

    const rows = await prisma.vehicle.findMany({
      where,
      include: {
        vehicleType: true,
        currentHub: true,
        currentParkingSpace: true,
      },
      orderBy: [{ currentBatterySoc: 'desc' }, { code: 'asc' }],
    });
    return rows.map(toVehicleRecord);
  }

  async findById(id: string): Promise<Vehicle | null> {
    const row = await prisma.vehicle.findUnique({ where: { id } });
    return row ? toVehicleModel(row) : null;
  }

  async findByIdOrCode(idOrCode: string): Promise<VehicleRecord | null> {
    const trimmed = idOrCode.trim();
    const row = await prisma.vehicle.findFirst({
      where: {
        OR: [
          { id: trimmed },
          { code: { equals: trimmed, mode: 'insensitive' } },
        ],
      },
      include: {
        vehicleType: true,
        currentHub: true,
        currentParkingSpace: true,
      },
    });
    return row ? toVehicleRecord(row) : null;
  }

  async findByHubId(hubId: string): Promise<Vehicle[]> {
    const rows = await prisma.vehicle.findMany({
      where: { currentHubId: normalizeHubId(hubId) },
      orderBy: { code: 'asc' },
    });
    return rows.map(toVehicleModel);
  }

  async findHubById(hubId: string): Promise<Hub | null> {
    const resolvedId = normalizeHubId(hubId);
    const row = await prisma.hub.findUnique({ where: { id: resolvedId } });
    return row ? toHubModel(row) : null;
  }

  async findVehicleTypeById(id: string): Promise<VehicleType | null> {
    const row = await prisma.vehicleType.findUnique({ where: { id } });
    return row ? toVehicleTypeModel(row) : null;
  }

  async expireStaleVehicleHolds(now: Date): Promise<number> {
    const staleHolds = await prisma.vehicleReservation.findMany({
      where: {
        status: ReservationStatus.CONFIRMED,
        endTime: { lte: now },
      },
      select: { id: true, vehicleId: true },
    });
    if (staleHolds.length === 0) return 0;

    return prisma.$transaction(async (tx) => {
      const holdIds = staleHolds.map((h) => h.id);
      const vehicleIds = [...new Set(staleHolds.map((h) => h.vehicleId))];

      await tx.vehicleReservation.updateMany({
        where: { id: { in: holdIds }, status: ReservationStatus.CONFIRMED },
        data: { status: ReservationStatus.EXPIRED },
      });

      await tx.vehicle.updateMany({
        where: { id: { in: vehicleIds }, status: VehicleStatus.RESERVED },
        data: { status: VehicleStatus.AVAILABLE },
      });

      return staleHolds.length;
    });
  }

  async findActiveHoldOrOngoingTripForUser(
    userId: string,
    now: Date
  ): Promise<{ activeHold: VehicleReservation | null; activeTrip: Trip | null }> {
    const [holdRow, tripRow] = await Promise.all([
      prisma.vehicleReservation.findFirst({
        where: {
          userId,
          status: ReservationStatus.CONFIRMED,
          endTime: { gt: now },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.trip.findFirst({
        where: {
          userId,
          status: TripStatus.ONGOING,
        },
        orderBy: { startTime: 'desc' },
      }),
    ]);

    return {
      activeHold: holdRow ? toVehicleReservationModel(holdRow) : null,
      activeTrip: tripRow ? toTripModel(tripRow) : null,
    };
  }

  async findReservationById(id: string): Promise<VehicleReservationRecord | null> {
    const row = await prisma.vehicleReservation.findUnique({
      where: { id },
      include: RESERVATION_INCLUDE,
    });
    if (!row) return null;
    return {
      ...toVehicleReservationModel(row),
      vehicle: row.vehicle ? toVehicleRecord(row.vehicle) : null,
      pickupHub: row.pickupHub ? toHubModel(row.pickupHub) : null,
      destinationHub: row.destinationHub ? toHubModel(row.destinationHub) : null,
    };
  }

  async findActiveHoldForVehicle(
    vehicleId: string,
    now: Date
  ): Promise<VehicleReservation | null> {
    const row = await prisma.vehicleReservation.findFirst({
      where: {
        vehicleId,
        status: ReservationStatus.CONFIRMED,
        endTime: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });
    return row ? toVehicleReservationModel(row) : null;
  }

  async listReservations(
    filter: VehicleReservationFilter
  ): Promise<ListVehicleReservationsResult> {
    const andConditions: Prisma.VehicleReservationWhereInput[] = [];
    if (filter.userId !== undefined) andConditions.push({ userId: filter.userId });
    if (filter.statuses && filter.statuses.length > 0) {
      andConditions.push({ status: { in: filter.statuses } });
    } else if (filter.status !== undefined) {
      andConditions.push({ status: filter.status });
    }

    const where: Prisma.VehicleReservationWhereInput =
      andConditions.length > 0 ? { AND: andConditions } : {};

    const isPaginated = filter.page !== undefined && filter.limit !== undefined;
    const skip = isPaginated ? (filter.page! - 1) * filter.limit! : undefined;
    const take = isPaginated ? filter.limit! : undefined;

    const [rows, total] = isPaginated
      ? await Promise.all([
          prisma.vehicleReservation.findMany({
            where,
            include: RESERVATION_INCLUDE,
            orderBy: { createdAt: 'desc' },
            skip: skip!,
            take: take!,
          }),
          prisma.vehicleReservation.count({ where }),
        ])
      : [
          await prisma.vehicleReservation.findMany({
            where,
            include: RESERVATION_INCLUDE,
            orderBy: { createdAt: 'desc' },
          }),
          0,
        ];

    const items: VehicleReservationRecord[] = rows.map((row) => ({
      ...toVehicleReservationModel(row),
      vehicle: row.vehicle ? toVehicleRecord(row.vehicle) : null,
      pickupHub: row.pickupHub ? toHubModel(row.pickupHub) : null,
      destinationHub: row.destinationHub ? toHubModel(row.destinationHub) : null,
    }));

    return {
      items,
      total: isPaginated ? total : items.length,
    };
  }

  async reserveVehicleTx(params: {
    userId: string;
    vehicleId: string;
    pickupHubId: string;
    destinationHubId: string;
    startTime: Date;
    endTime: Date;
  }): Promise<VehicleReservationRecord> {
    return prisma.$transaction(async (tx) => {
      const claimed = await tx.vehicle.updateMany({
        where: {
          id: params.vehicleId,
          currentHubId: params.pickupHubId,
          status: VehicleStatus.AVAILABLE,
        },
        data: {
          status: VehicleStatus.RESERVED,
        },
      });

      if (claimed.count === 0) {
        throw new ConflictError(
          'Vehicle is no longer available for reservation.',
          ReservationErrorCode.VEHICLE_NOT_AVAILABLE
        );
      }

      const created = await tx.vehicleReservation.create({
        data: {
          userId: params.userId,
          vehicleId: params.vehicleId,
          pickupHubId: params.pickupHubId,
          destinationHubId: params.destinationHubId,
          status: ReservationStatus.CONFIRMED,
          startTime: params.startTime,
          endTime: params.endTime,
        },
        include: RESERVATION_INCLUDE,
      });

      return {
        ...toVehicleReservationModel(created),
        vehicle: created.vehicle ? toVehicleRecord(created.vehicle) : null,
        pickupHub: created.pickupHub ? toHubModel(created.pickupHub) : null,
        destinationHub: created.destinationHub ? toHubModel(created.destinationHub) : null,
      };
    });
  }

  async cancelReservationTx(params: {
    reservationId: string;
    vehicleId: string;
    now: Date;
  }): Promise<VehicleReservation> {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.vehicleReservation.update({
        where: { id: params.reservationId },
        data: {
          status: ReservationStatus.CANCELLED,
        },
      });

      await tx.vehicle.updateMany({
        where: {
          id: params.vehicleId,
          status: VehicleStatus.RESERVED,
        },
        data: {
          status: VehicleStatus.AVAILABLE,
        },
      });

      return toVehicleReservationModel(updated);
    });
  }

  async pickupVehicleTx(params: {
    userId: string;
    vehicleId: string;
    existingReservationId?: string | undefined;
    pickupHubId: string;
    destinationHubId: string;
    currentParkingSpaceId: string | null;
    startBatterySoc: number;
    expectedVehicleStatuses: VehicleStatus[];
    now: Date;
  }): Promise<{ reservation: VehicleReservation; trip: Trip }> {
    return prisma.$transaction(async (tx) => {
      // 1. Resolve startParkingSpaceId (Trip.startParkingSpaceId is NOT NULL FK in PostgreSQL)
      let startParkingSpaceId = params.currentParkingSpaceId;
      if (!startParkingSpaceId) {
        const fallbackSpace = await tx.parkingSpace.findFirst({
          where: {
            hubId: params.pickupHubId,
          },
          orderBy: { slotNumber: 'asc' },
          select: { id: true },
        });
        if (!fallbackSpace) {
          throw new BadRequestError(
            `Hub '${params.pickupHubId}' has no parking space record for trip start tracking.`,
            TripErrorCode.NO_PARKING_AVAILABLE
          );
        }
        startParkingSpaceId = fallbackSpace.id;
      }

      // 2. Atomically claim vehicle into IN_USE (clearing hub/space link)
      const claimed = await tx.vehicle.updateMany({
        where: {
          id: params.vehicleId,
          status: { in: params.expectedVehicleStatuses },
        },
        data: {
          status: VehicleStatus.IN_USE,
          currentHubId: null,
          currentParkingSpaceId: null,
        },
      });

      if (claimed.count === 0) {
        throw new ConflictError(
          'Vehicle state changed before pickup completed.',
          ReservationErrorCode.VEHICLE_NOT_AVAILABLE
        );
      }

      // 3. Release previously occupied parking bay (only triggered at physical pickup!)
      if (params.currentParkingSpaceId) {
        await tx.parkingSpace.updateMany({
          where: {
            id: params.currentParkingSpaceId,
            status: { not: ParkingSpaceStatus.MAINTENANCE },
          },
          data: { status: ParkingSpaceStatus.AVAILABLE },
        });
      }

      // 4. Mark existing reservation CHECKED_IN or create a Walk-up VehicleReservation record
      let reservationRow: PrismaVehicleReservation;
      if (params.existingReservationId) {
        reservationRow = await tx.vehicleReservation.update({
          where: { id: params.existingReservationId },
          data: { status: ReservationStatus.CHECKED_IN },
        });
      } else {
        reservationRow = await tx.vehicleReservation.create({
          data: {
            userId: params.userId,
            vehicleId: params.vehicleId,
            pickupHubId: params.pickupHubId,
            destinationHubId: params.destinationHubId,
            status: ReservationStatus.CHECKED_IN,
            startTime: params.now,
            endTime: params.now,
          },
        });
      }

      // 5. Create ONGOING Trip session
      const tripRow = await tx.trip.create({
        data: {
          userId: params.userId,
          vehicleId: params.vehicleId,
          reservationId: reservationRow.id,
          startHubId: params.pickupHubId,
          startParkingSpaceId,
          startTime: params.now,
          startBatterySoc: params.startBatterySoc,
          endHubId: params.destinationHubId,
          status: TripStatus.ONGOING,
        },
      });

      return {
        reservation: toVehicleReservationModel(reservationRow),
        trip: toTripModel(tripRow),
      };
    });
  }

  async relocateVehiclesTx(params: {
    vehicleIds: string[];
    targetHubId: string;
  }): Promise<VehicleRecord[]> {
    return prisma.$transaction(async (tx) => {
      const vehicles = await tx.vehicle.findMany({
        where: {
          OR: [
            { id: { in: params.vehicleIds } },
            { code: { in: params.vehicleIds } },
          ],
        },
        include: { vehicleType: true },
      });

      if (vehicles.length !== params.vehicleIds.length) {
        const foundKeys = new Set<string>();
        for (const v of vehicles) {
          foundKeys.add(v.id);
          foundKeys.add(v.code);
        }
        const missing = params.vehicleIds.filter((id) => !foundKeys.has(id));
        throw new NotFoundError(
          `Vehicles not found: ${missing.join(', ')}`,
          ReservationErrorCode.VEHICLE_NOT_AVAILABLE
        );
      }

      const unavailable = vehicles.filter((v) => v.status !== VehicleStatus.AVAILABLE);
      if (unavailable.length > 0) {
        throw new ConflictError(
          `Vehicles unavailable for relocation: ${unavailable.map((v) => `${v.code} (${v.status})`).join(', ')}`,
          ReservationErrorCode.VEHICLE_NOT_AVAILABLE
        );
      }

      // Release old parking spaces cleanly
      const oldSpaceIds = vehicles
        .map((v) => v.currentParkingSpaceId)
        .filter((id): id is string => Boolean(id));
      if (oldSpaceIds.length > 0) {
        await tx.parkingSpace.updateMany({
          where: {
            id: { in: oldSpaceIds },
            status: { not: ParkingSpaceStatus.MAINTENANCE },
          },
          data: { status: ParkingSpaceStatus.AVAILABLE },
        });
      }

      // Allocate available SHARED_ONLY or FLEXIBLE bays at targetHub
      const freeTargetSpaces = await tx.parkingSpace.findMany({
        where: {
          hubId: params.targetHubId,
          status: ParkingSpaceStatus.AVAILABLE,
          allocationType: {
            in: [SpaceAllocationType.SHARED_ONLY, SpaceAllocationType.FLEXIBLE],
          },
          parkedVehicle: { is: null },
        },
        orderBy: { slotNumber: 'asc' },
      });

      const updatedRecords: VehicleRecord[] = [];
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i]!;
        const allocatedSpace = freeTargetSpaces[i] ?? null;

        if (allocatedSpace) {
          await tx.parkingSpace.update({
            where: { id: allocatedSpace.id },
            data: { status: ParkingSpaceStatus.OCCUPIED },
          });
        }

        const updated = await tx.vehicle.update({
          where: { id: v.id },
          data: {
            currentHubId: params.targetHubId,
            currentParkingSpaceId: allocatedSpace ? allocatedSpace.id : null,
          },
          include: {
            vehicleType: true,
            currentHub: true,
            currentParkingSpace: true,
          },
        });
        updatedRecords.push(toVehicleRecord(updated));
      }

      return updatedRecords;
    });
  }

  async create(data: Partial<Vehicle>): Promise<Vehicle> {
    const created = await prisma.vehicle.create({
      data: {
        ...(data.id !== undefined ? { id: data.id } : {}),
        vehicleTypeId: data.vehicleTypeId!,
        code: data.code!,
        plateNumber: data.plateNumber ?? null,
        currentHubId: data.currentHubId ?? null,
        currentParkingSpaceId: data.currentParkingSpaceId ?? null,
        status: data.status ?? VehicleStatus.AVAILABLE,
        currentBatterySoc: data.currentBatterySoc ?? 100,
        totalDistanceKm: data.totalDistanceKm ?? 0,
      },
    });
    return toVehicleModel(created);
  }

  async update(id: string, data: Partial<Vehicle>): Promise<Vehicle | null> {
    try {
      const updated = await prisma.vehicle.update({
        where: { id },
        data: {
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.currentBatterySoc !== undefined
            ? { currentBatterySoc: data.currentBatterySoc }
            : {}),
          ...(data.totalDistanceKm !== undefined
            ? { totalDistanceKm: data.totalDistanceKm }
            : {}),
          ...(data.currentHubId !== undefined ? { currentHubId: data.currentHubId } : {}),
          ...(data.currentParkingSpaceId !== undefined
            ? { currentParkingSpaceId: data.currentParkingSpaceId }
            : {}),
          ...(data.plateNumber !== undefined ? { plateNumber: data.plateNumber } : {}),
        },
      });
      return toVehicleModel(updated);
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return null;
      throw error;
    }
  }

  async delete(id: string): Promise<boolean> {
    try {
      await prisma.vehicle.delete({ where: { id } });
      return true;
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return false;
      throw error;
    }
  }
}
