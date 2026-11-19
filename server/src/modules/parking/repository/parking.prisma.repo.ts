import {
  ChargingPointStatus,
  Hub as PrismaHub,
  ParkingReservation as PrismaParkingReservation,
  ParkingSession as PrismaParkingSession,
  ParkingSpace as PrismaParkingSpace,
  Prisma,
  User as PrismaUser,
} from '../../../generated/prisma/index.js';
import {
  HubStatus,
  ParkingReservationOrigin,
  ParkingSessionStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  Role,
  SpaceAllocationType,
  UserStatus,
  VehicleCategory,
} from '@e-mobile-hub/shared/domain/enum';
import {
  ChargingErrorCode,
  ParkingErrorCode,
} from '@e-mobile-hub/shared/domain/error-codes';
import prisma from '../../../core/database/prisma.js';
import { isPrismaRecordNotFound } from '../../../core/database/prisma-errors.js';
import { BadRequestError, ConflictError } from '../../../core/errors/app.error.js';
import { addMinutes, isAfter, isBefore } from '../../../core/utils/time.util.js';
import { Hub } from '../../hubs/hub.model.js';
import { User } from '../../users/user.model.js';
import {
  ParkingReservation,
  ParkingSession,
  ParkingSpace,
} from '../parking.model.js';
import {
  CancelOrEndParkingTxParams,
  CheckInParkingTxParams,
  CreatePlainReservationTxParams,
  IParkingRepository,
  ListParkingReservationsFilter,
  ListParkingReservationsResult,
  ParkingReservationRecord,
  ReallocateFaultedReservationTxParams,
  SweepExpiredParkingTxParams,
} from './parking.repo.js';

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

function toParkingReservationModel(row: PrismaParkingReservation): ParkingReservation {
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

function toParkingSessionModel(row: PrismaParkingSession): ParkingSession {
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

function toUserModel(row: PrismaUser): User {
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

const ACTIVE_RESERVATION_STATUSES: ReservationStatus[] = [
  ReservationStatus.PENDING,
  ReservationStatus.CONFIRMED,
  ReservationStatus.CHECKED_IN,
];

function buildExcludeFilter(excludeBookingCode?: string): Prisma.ParkingReservationWhereInput {
  if (!excludeBookingCode) return {};
  const trimmed = excludeBookingCode.trim();
  return {
    NOT: {
      OR: [
        { bookingCode: { equals: trimmed, mode: 'insensitive' } },
        { id: trimmed },
      ],
    },
  };
}

const PLAIN_ELIGIBLE_CHARGER_OR: Prisma.ParkingSpaceWhereInput[] = [
  { chargingPoint: { is: null } },
  {
    chargingPoint: {
      is: {
        status: {
          in: [
            ChargingPointStatus.MAINTENANCE,
            ChargingPointStatus.FAULTED,
            ChargingPointStatus.OFFLINE,
          ],
        },
      },
    },
  },
];

function buildPlainEligibleSpaceWhere(hubId: string): Prisma.ParkingSpaceWhereInput {
  return {
    hubId,
    status: { not: ParkingSpaceStatus.MAINTENANCE },
    OR: PLAIN_ELIGIBLE_CHARGER_OR,
    allocationType: {
      in: [SpaceAllocationType.PRIVATE_ONLY, SpaceAllocationType.FLEXIBLE],
    },
  };
}

function buildOverlappingPlainQuotaWhere(
  hubId: string,
  startTime: Date,
  endTime: Date,
  excludeBookingCode?: string
): Prisma.ParkingReservationWhereInput {
  return {
    hubId,
    status: { in: ACTIVE_RESERVATION_STATUSES },
    chargingRequested: false,
    parkingSpace: {
      OR: PLAIN_ELIGIBLE_CHARGER_OR,
    },
    startTime: { lt: endTime },
    endTime: { gt: startTime },
    ...buildExcludeFilter(excludeBookingCode),
  };
}

async function computeNoShowAggregate(
  tx: Prisma.TransactionClient | typeof prisma,
  userId: string,
  since: Date
): Promise<{ count: number; latestExpiredAt?: Date | undefined }> {
  const [pkAgg, chAgg] = await Promise.all([
    tx.parkingReservation.aggregate({
      where: {
        userId,
        status: ReservationStatus.EXPIRED,
        updatedAt: { gte: since },
      },
      _count: { _all: true },
      _max: { updatedAt: true },
    }),
    tx.chargingReservation.aggregate({
      where: {
        userId,
        status: ReservationStatus.EXPIRED,
        updatedAt: { gte: since },
      },
      _count: { _all: true },
      _max: { updatedAt: true },
    }),
  ]);

  const pkLatest = pkAgg._max.updatedAt?.getTime() ?? 0;
  const chLatest = chAgg._max.updatedAt?.getTime() ?? 0;
  const latestMs = Math.max(pkLatest, chLatest);

  return {
    count: pkAgg._count._all + chAgg._count._all,
    latestExpiredAt: latestMs > 0 ? new Date(latestMs) : undefined,
  };
}

async function releaseSpaceAndMountedChargerTx(
  tx: Prisma.TransactionClient,
  spaceId: string,
  now: Date,
  arriveGraceMinutes: number
): Promise<void> {
  const space = await tx.parkingSpace.findUnique({ where: { id: spaceId } });
  if (!space || space.status === ParkingSpaceStatus.MAINTENANCE) {
    return;
  }

  const upcoming = await tx.parkingReservation.findMany({
    where: {
      parkingSpaceId: spaceId,
      status: ReservationStatus.CONFIRMED,
      cancelledAt: null,
      endTime: { gt: now },
    },
    select: { startTime: true },
    orderBy: { startTime: 'asc' },
  });

  const hasImmediateHold = upcoming.some((nextRes) => {
    const nextStart = new Date(nextRes.startTime);
    const nextArriveBy = addMinutes(nextStart, arriveGraceMinutes);
    return !isBefore(now, nextStart) && !isAfter(now, nextArriveBy);
  });

  const nextSpaceStatus = hasImmediateHold
    ? ParkingSpaceStatus.RESERVED
    : ParkingSpaceStatus.AVAILABLE;

  await tx.parkingSpace.update({
    where: { id: spaceId },
    data: { status: nextSpaceStatus },
  });

  const mountedCharger = await tx.chargingPoint.findUnique({
    where: { parkingSpaceId: spaceId },
    select: { id: true, status: true },
  });

  if (
    mountedCharger &&
    mountedCharger.status !== ChargingPointStatus.FAULTED &&
    mountedCharger.status !== ChargingPointStatus.MAINTENANCE &&
    mountedCharger.status !== ChargingPointStatus.OFFLINE
  ) {
    await tx.chargingPoint.update({
      where: { id: mountedCharger.id },
      data: {
        status: hasImmediateHold
          ? ChargingPointStatus.RESERVED
          : ChargingPointStatus.AVAILABLE,
      },
    });
  }
}

export class ParkingPrismaRepository implements IParkingRepository {
  async findHubById(hubId: string): Promise<Hub | null> {
    const row = await prisma.hub.findUnique({ where: { id: hubId } });
    return row ? toHubModel(row) : null;
  }

  async listHubs(): Promise<Hub[]> {
    const rows = await prisma.hub.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toHubModel);
  }

  async findParkingSpaceById(spaceId: string): Promise<ParkingSpace | null> {
    const trimmed = spaceId.trim();
    const row = await prisma.parkingSpace.findFirst({
      where: {
        OR: [
          { id: { equals: trimmed, mode: 'insensitive' } },
          { slotNumber: { equals: trimmed, mode: 'insensitive' } },
        ],
      },
    });
    return row ? toParkingSpaceModel(row) : null;
  }

  async listAllSpaces(hubId?: string): Promise<ParkingSpace[]> {
    const rows = await prisma.parkingSpace.findMany({
      ...(hubId ? { where: { hubId } } : {}),
      orderBy: [{ hubId: 'asc' }, { slotNumber: 'asc' }],
    });
    return rows.map(toParkingSpaceModel);
  }

  async findParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]> {
    const rows = await prisma.parkingSpace.findMany({
      where: { hubId },
      orderBy: { slotNumber: 'asc' },
    });
    return rows.map(toParkingSpaceModel);
  }

  async findEligibleParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]> {
    const rows = await prisma.parkingSpace.findMany({
      where: buildPlainEligibleSpaceWhere(hubId),
      orderBy: { slotNumber: 'asc' },
    });
    return rows.map(toParkingSpaceModel);
  }

  async countEligibleParkingSpacesByHubId(hubId: string): Promise<number> {
    return prisma.parkingSpace.count({
      where: buildPlainEligibleSpaceWhere(hubId),
    });
  }

  async findChargingEligibleSpacesByHubId(hubId: string): Promise<ParkingSpace[]> {
    const rows = await prisma.parkingSpace.findMany({
      where: {
        hubId,
        status: { not: ParkingSpaceStatus.MAINTENANCE },
        allocationType: {
          in: [SpaceAllocationType.PRIVATE_ONLY, SpaceAllocationType.FLEXIBLE],
        },
        chargingPoint: {
          is: {
            status: {
              notIn: [
                ChargingPointStatus.FAULTED,
                ChargingPointStatus.MAINTENANCE,
                ChargingPointStatus.OFFLINE,
              ],
            },
          },
        },
      },
      orderBy: { slotNumber: 'asc' },
    });
    return rows.map(toParkingSpaceModel);
  }

  async findConflictingReservations(
    slotId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ParkingReservation[]> {
    const rows = await prisma.parkingReservation.findMany({
      where: {
        parkingSpaceId: slotId,
        status: { in: ACTIVE_RESERVATION_STATUSES },
        startTime: { lt: endTime },
        endTime: { gt: startTime },
        ...buildExcludeFilter(excludeBookingCode),
      },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toParkingReservationModel);
  }

  async findConflictingSpaceIdsForHub(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<Set<string>> {
    const rows = await prisma.parkingReservation.findMany({
      where: {
        hubId,
        status: { in: ACTIVE_RESERVATION_STATUSES },
        startTime: { lt: endTime },
        endTime: { gt: startTime },
        ...buildExcludeFilter(excludeBookingCode),
      },
      select: { parkingSpaceId: true },
      distinct: ['parkingSpaceId'],
    });
    return new Set(rows.map((r) => r.parkingSpaceId));
  }

  async findReservationByCode(bookingCode: string): Promise<ParkingReservation | null> {
    const trimmed = bookingCode.trim();
    const row = await prisma.parkingReservation.findFirst({
      where: {
        OR: [
          { bookingCode: { equals: trimmed, mode: 'insensitive' } },
          { id: trimmed },
        ],
      },
    });
    return row ? toParkingReservationModel(row) : null;
  }

  async findReservationById(id: string): Promise<ParkingReservation | null> {
    const row = await prisma.parkingReservation.findUnique({ where: { id } });
    return row ? toParkingReservationModel(row) : null;
  }

  async listReservations(
    filter?: ListParkingReservationsFilter
  ): Promise<ListParkingReservationsResult> {
    const statusWhere: Prisma.ParkingReservationWhereInput =
      filter?.statuses && filter.statuses.length > 0
        ? { status: { in: filter.statuses } }
        : filter?.status !== undefined
          ? { status: filter.status }
          : {};

    const where: Prisma.ParkingReservationWhereInput = {
      ...(filter?.userId !== undefined ? { userId: filter.userId } : {}),
      ...(filter?.hubId !== undefined ? { hubId: filter.hubId } : {}),
      ...(filter?.origin !== undefined ? { origin: filter.origin } : {}),
      ...statusWhere,
    };

    const include = {
      hub: true,
      parkingSpace: true,
      session: true,
      chargingReservations: {
        where: { status: { in: ACTIVE_RESERVATION_STATUSES } },
        select: { id: true, bookingCode: true },
        orderBy: { createdAt: 'asc' as const },
        take: 1,
      },
    };

    const isPaginated = filter?.page !== undefined && filter?.limit !== undefined;
    const skip = isPaginated ? (filter.page! - 1) * filter.limit! : undefined;
    const take = isPaginated ? filter.limit! : undefined;

    const [rows, total] = isPaginated
      ? await Promise.all([
          prisma.parkingReservation.findMany({
            where,
            include,
            orderBy: { startTime: 'desc' },
            skip: skip!,
            take: take!,
          }),
          prisma.parkingReservation.count({ where }),
        ])
      : [
          await prisma.parkingReservation.findMany({
            where,
            include,
            orderBy: { startTime: 'desc' },
          }),
          0,
        ];

    const items: ParkingReservationRecord[] = rows.map((row) => {
      const activeCharging = row.chargingReservations[0];
      return {
        ...toParkingReservationModel(row),
        hub: row.hub ? toHubModel(row.hub) : null,
        parkingSpace: row.parkingSpace ? toParkingSpaceModel(row.parkingSpace) : null,
        session: row.session ? toParkingSessionModel(row.session) : null,
        activeChargingBookingCode: activeCharging
          ? (activeCharging.bookingCode ?? activeCharging.id)
          : null,
      };
    });

    return {
      items,
      total: isPaginated ? total : items.length,
    };
  }

  async updateReservation(
    id: string,
    updates: Partial<ParkingReservation>
  ): Promise<ParkingReservation | null> {
    try {
      const updated = await prisma.parkingReservation.update({
        where: { id },
        data: {
          ...(updates.bookingCode !== undefined ? { bookingCode: updates.bookingCode } : {}),
          ...(updates.parkingSpaceId !== undefined ? { parkingSpaceId: updates.parkingSpaceId } : {}),
          ...(updates.vehicleCategory !== undefined ? { vehicleCategory: updates.vehicleCategory } : {}),
          ...(updates.status !== undefined ? { status: updates.status } : {}),
          ...(updates.chargingRequested !== undefined ? { chargingRequested: updates.chargingRequested } : {}),
          ...(updates.origin !== undefined ? { origin: updates.origin } : {}),
          ...(updates.startTime !== undefined ? { startTime: updates.startTime } : {}),
          ...(updates.endTime !== undefined ? { endTime: updates.endTime } : {}),
          ...(updates.cancelledAt !== undefined ? { cancelledAt: updates.cancelledAt } : {}),
          ...(updates.timezoneOffset !== undefined ? { timezoneOffset: updates.timezoneOffset } : {}),
        },
      });
      return toParkingReservationModel(updated);
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return null;
      throw error;
    }
  }

  async updateParkingSpaceStatus(
    spaceId: string,
    status: ParkingSpaceStatus
  ): Promise<ParkingSpace | null> {
    try {
      const updated = await prisma.parkingSpace.update({
        where: { id: spaceId },
        data: { status },
      });
      return toParkingSpaceModel(updated);
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return null;
      throw error;
    }
  }

  async countActiveOverlappingPlainReservations(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<number> {
    return prisma.parkingReservation.count({
      where: buildOverlappingPlainQuotaWhere(hubId, startTime, endTime, excludeBookingCode),
    });
  }

  async getUserNoShowInfo(
    userId: string,
    since: Date
  ): Promise<{ count: number; latestExpiredAt?: Date | undefined }> {
    return computeNoShowAggregate(prisma, userId, since);
  }

  async findExpiredReservations(graceCutoff: Date): Promise<ParkingReservation[]> {
    const rows = await prisma.parkingReservation.findMany({
      where: {
        status: ReservationStatus.CONFIRMED,
        cancelledAt: null,
        startTime: { lte: graceCutoff },
      },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toParkingReservationModel);
  }

  async findUpcomingConfirmedReservationsBySlotId(
    slotId: string,
    now: Date
  ): Promise<ParkingReservation[]> {
    const rows = await prisma.parkingReservation.findMany({
      where: {
        parkingSpaceId: slotId,
        status: ReservationStatus.CONFIRMED,
        cancelledAt: null,
        endTime: { gt: now },
      },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toParkingReservationModel);
  }

  async findUserById(userId: string): Promise<User | null> {
    const row = await prisma.user.findUnique({ where: { id: userId } });
    return row ? toUserModel(row) : null;
  }

  async updateUserBlockedUntil(userId: string, blockedUntil: Date | null): Promise<boolean> {
    try {
      await prisma.user.update({
        where: { id: userId },
        data: { blockedUntil },
      });
      return true;
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return false;
      throw error;
    }
  }

  async findSessionByReservationId(parkingReservationId: string): Promise<ParkingSession | null> {
    const row = await prisma.parkingSession.findUnique({
      where: { parkingReservationId },
    });
    return row ? toParkingSessionModel(row) : null;
  }

  async updateSession(
    id: string,
    updates: Partial<ParkingSession>
  ): Promise<ParkingSession | null> {
    try {
      const updated = await prisma.parkingSession.update({
        where: { id },
        data: {
          ...(updates.checkInAt !== undefined ? { checkInAt: updates.checkInAt } : {}),
          ...(updates.checkOutAt !== undefined ? { checkOutAt: updates.checkOutAt } : {}),
          ...(updates.status !== undefined ? { status: updates.status } : {}),
        },
      });
      return toParkingSessionModel(updated);
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return null;
      throw error;
    }
  }

  async createPlainReservationTx(
    params: CreatePlainReservationTxParams
  ): Promise<ParkingReservation> {
    return prisma.$transaction(async (tx) => {
      const r = params.reservation;

      // Serialize concurrent inserts per hub so overlapping-slot and advance-quota checks cannot phantom-race
      await tx.$queryRaw`SELECT id FROM "hubs" WHERE id = ${r.hubId} FOR UPDATE`;

      const overlappingSlot = await tx.parkingReservation.findFirst({
        where: {
          parkingSpaceId: r.parkingSpaceId,
          status: { in: ACTIVE_RESERVATION_STATUSES },
          startTime: { lt: r.endTime },
          endTime: { gt: r.startTime },
        },
        select: { id: true },
      });
      if (overlappingSlot) {
        throw new ConflictError(
          'Selected parking space was just booked for this time window',
          ParkingErrorCode.PARKING_SCHEDULE_CONFLICT
        );
      }

      const activeQuotaCount = await tx.parkingReservation.count({
        where: buildOverlappingPlainQuotaWhere(r.hubId, r.startTime, r.endTime),
      });
      if (activeQuotaCount >= params.maxAdvanceQuota) {
        throw new ConflictError(
          `Advance booking quota reached for this time window (${activeQuotaCount}/${params.maxAdvanceQuota} slots reserved). Remaining slots are reserved for walk-in parking.`,
          ParkingErrorCode.PARKING_ADVANCE_QUOTA_EXCEEDED
        );
      }

      const created = await tx.parkingReservation.create({
        data: {
          id: r.id,
          bookingCode: r.bookingCode ?? null,
          userId: r.userId,
          hubId: r.hubId,
          parkingSpaceId: r.parkingSpaceId,
          vehicleCategory: r.vehicleCategory,
          status: r.status,
          chargingRequested: r.chargingRequested ?? false,
          origin: r.origin ?? ParkingReservationOrigin.DIRECT_PARKING,
          startTime: r.startTime,
          endTime: r.endTime,
          cancelledAt: r.cancelledAt ?? null,
          timezoneOffset: r.timezoneOffset ?? null,
        },
      });

      if (params.markSpaceReserved) {
        await tx.parkingSpace.updateMany({
          where: { id: r.parkingSpaceId, status: ParkingSpaceStatus.AVAILABLE },
          data: { status: ParkingSpaceStatus.RESERVED },
        });
      }

      return toParkingReservationModel(created);
    });
  }

  async checkInParkingTx(params: CheckInParkingTxParams): Promise<ParkingReservation> {
    return prisma.$transaction(async (tx) => {
      const updatedCount = await tx.parkingReservation.updateMany({
        where: {
          id: params.reservationId,
          status: ReservationStatus.CONFIRMED,
        },
        data: { status: ReservationStatus.CHECKED_IN },
      });

      if (updatedCount.count === 0) {
        throw new BadRequestError(
          'Reservation can no longer be checked in',
          ParkingErrorCode.PARKING_CANNOT_CHECKIN
        );
      }

      await tx.parkingSession.create({
        data: {
          id: params.session.id,
          parkingReservationId: params.session.parkingReservationId,
          checkInAt: params.session.checkInAt,
          checkOutAt: params.session.checkOutAt ?? null,
          status: params.session.status,
        },
      });

      await tx.parkingSpace.update({
        where: { id: params.parkingSpaceId },
        data: { status: ParkingSpaceStatus.OCCUPIED },
      });

      await tx.chargingPoint.updateMany({
        where: {
          parkingSpaceId: params.parkingSpaceId,
          status: {
            notIn: [
              ChargingPointStatus.FAULTED,
              ChargingPointStatus.MAINTENANCE,
              ChargingPointStatus.OFFLINE,
              ChargingPointStatus.CHARGING,
            ],
          },
        },
        data: { status: ChargingPointStatus.OCCUPIED },
      });

      const refreshed = await tx.parkingReservation.findUniqueOrThrow({
        where: { id: params.reservationId },
      });
      return toParkingReservationModel(refreshed);
    });
  }

  async cancelOrEndParkingTx(params: CancelOrEndParkingTxParams): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const linkedCharging = await tx.chargingReservation.findMany({
        where: {
          parkingReservationId: params.reservationId,
          status: { in: ACTIVE_RESERVATION_STATUSES },
        },
        include: {
          chargingPoint: {
            select: { id: true, status: true, parkingSpaceId: true },
          },
        },
      });

      if (
        linkedCharging.some((c) => c.status === ReservationStatus.CHECKED_IN) ||
        (params.targetStatus === ReservationStatus.COMPLETED && linkedCharging.length > 0)
      ) {
        throw new ConflictError(
          'Cannot end parking while an associated charging reservation or session is still active. Please cancel or stop charging first.',
          ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
        );
      }

      const cas = await tx.parkingReservation.updateMany({
        where: {
          id: params.reservationId,
          status: params.expectedStatus,
        },
        data: {
          status: params.targetStatus,
          chargingRequested: false,
          ...(params.cancelledAt !== undefined ? { cancelledAt: params.cancelledAt } : {}),
        },
      });

      if (cas.count === 0) {
        throw new BadRequestError(
          params.targetStatus === ReservationStatus.CANCELLED
            ? 'Reservation cannot be cancelled in its current state'
            : 'Parking session cannot be ended in its current state',
          params.targetStatus === ReservationStatus.CANCELLED
            ? ParkingErrorCode.PARKING_CANNOT_CANCEL
            : ParkingErrorCode.PARKING_CANNOT_CHECKIN
        );
      }

      for (const hold of linkedCharging) {
        await tx.chargingReservation.update({
          where: { id: hold.id },
          data: {
            status: ReservationStatus.CANCELLED,
            cancelledAt: params.now,
          },
        });

        const charger = hold.chargingPoint;
        if (
          charger &&
          charger.status !== ChargingPointStatus.FAULTED &&
          charger.status !== ChargingPointStatus.MAINTENANCE &&
          charger.status !== ChargingPointStatus.OFFLINE
        ) {
          await tx.chargingPoint.update({
            where: { id: charger.id },
            data: { status: ChargingPointStatus.AVAILABLE },
          });
        }
        if (charger?.parkingSpaceId && charger.parkingSpaceId !== params.parkingSpaceId) {
          await releaseSpaceAndMountedChargerTx(
            tx,
            charger.parkingSpaceId,
            params.now,
            params.arriveGraceMinutes
          );
        }
      }

      if (params.parkingSessionId) {
        await tx.parkingSession.update({
          where: { id: params.parkingSessionId },
          data: {
            checkOutAt: params.checkOutAt ?? params.now,
            status: ParkingSessionStatus.COMPLETED,
          },
        });
      }

      await releaseSpaceAndMountedChargerTx(
        tx,
        params.parkingSpaceId,
        params.now,
        params.arriveGraceMinutes
      );
    });
  }

  async sweepExpiredParkingReservationTx(
    params: SweepExpiredParkingTxParams
  ): Promise<{ swept: boolean }> {
    return prisma.$transaction(async (tx) => {
      const cas = await tx.parkingReservation.updateMany({
        where: {
          id: params.reservationId,
          status: ReservationStatus.CONFIRMED,
          cancelledAt: null,
        },
        data: {
          status: ReservationStatus.EXPIRED,
          chargingRequested: false,
        },
      });

      if (cas.count === 0) {
        return { swept: false };
      }

      const linkedCharging = await tx.chargingReservation.findMany({
        where: {
          parkingReservationId: params.reservationId,
          status: { in: ACTIVE_RESERVATION_STATUSES },
        },
      });

      for (const hold of linkedCharging) {
        if (hold.status !== ReservationStatus.CHECKED_IN) {
          await tx.chargingReservation.update({
            where: { id: hold.id },
            data: { status: ReservationStatus.EXPIRED },
          });
        }
      }

      await releaseSpaceAndMountedChargerTx(
        tx,
        params.parkingSpaceId,
        params.now,
        params.arriveGraceMinutes
      );

      const { count } = await computeNoShowAggregate(tx, params.userId, params.noShowSince);
      if (count >= params.maxNoShowsAllowed) {
        await tx.user.update({
          where: { id: params.userId },
          data: { blockedUntil: params.penaltyEnd },
        });
      }

      return { swept: true };
    });
  }

  async reallocateFaultedReservationTx(
    params: ReallocateFaultedReservationTxParams
  ): Promise<void> {
    await prisma.$transaction(async (tx) => {
      if (params.activeChargingId) {
        await tx.chargingReservation.update({
          where: { id: params.activeChargingId },
          data: {
            status: ReservationStatus.CANCELLED,
            cancelledAt: params.now,
          },
        });
      }

      await tx.parkingReservation.update({
        where: { id: params.parkingReservationId },
        data: {
          ...(params.newParkingSpaceId !== undefined
            ? { parkingSpaceId: params.newParkingSpaceId }
            : {}),
          ...(params.cancelReservation
            ? { status: ReservationStatus.CANCELLED, cancelledAt: params.now }
            : {}),
          ...(params.clearChargingRequested ? { chargingRequested: false } : {}),
        },
      });

      if (params.markNewSpaceReserved && params.newParkingSpaceId) {
        await tx.parkingSpace.update({
          where: { id: params.newParkingSpaceId },
          data: { status: ParkingSpaceStatus.RESERVED },
        });
      }
    });
  }
}
