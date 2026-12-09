import { Prisma } from '../../../generated/prisma/index.js';
import {
  ChargingPointStatus,
  ChargingSessionStatus,
  DispatchOrderStatus,
  ParkingReservationOrigin,
  ParkingSessionStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { ChargingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import prisma from '../../../core/database/prisma.js';
import { isPrismaRecordNotFound } from '../../../core/database/prisma-errors.js';
import {
  assertChargerFree,
  assertSpaceFree,
  assertSpaceVacant,
  lockSlots,
} from '../../../core/database/slot-guard.js';
import {
  toChargingPointModel,
  toChargingReservationModel,
  toChargingSessionModel,
  toHubModel,
  toParkingReservationModel,
  toParkingSpaceModel,
  toVehicleModel,
  toVehicleTypeModel,
} from '../../../core/database/prisma-mappers.js';
import { ConflictError } from '../../../core/errors/app.error.js';
import { Hub } from '../../hubs/hub.model.js';
import { ParkingReservation, ParkingSpace } from '../../parking/parking.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import {
  ChargingPoint,
  ChargingReservation,
  ChargingSession,
} from '../charging.model.js';
import {
  ActiveChargingContextQuery,
  ActiveChargingForRebalanceRecord,
  ActiveFleetChargingRecord,
  CancelOrExpireChargingParams,
  ChargingReservationRecord,
  CreateBundledChargingParams,
  ExpiredMyEvHoldRecord,
  IChargingRepository,
  ListChargingReservationsFilter,
  ListChargingReservationsResult,
  PlugInCombinedParams,
  PowerAllocationCheckpointUpdate,
  RescheduleCombinedParams,
  StopCombinedParams,
} from './charging.repo.js';
import { systemClock } from '../../../core/time/system-clock.js';

const ACTIVE_CHARGING_RESERVATION_STATUSES: ReservationStatus[] = [
  ReservationStatus.PENDING,
  ReservationStatus.CONFIRMED,
  ReservationStatus.CHECKED_IN,
];

function buildExcludeChargingFilter(excludeBookingCode?: string): Prisma.ChargingReservationWhereInput {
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

function buildExcludeParkingFilter(excludeBookingCode?: string): Prisma.ParkingReservationWhereInput {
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

function buildFlowStatusWhere(flowStatus: string): Prisma.ChargingReservationWhereInput {
  const upper = flowStatus.trim().toUpperCase();
  switch (upper) {
    case ChargingSessionStatus.CHARGING:
      return { session: { is: { status: ChargingSessionStatus.CHARGING } } };
    case ChargingSessionStatus.COMPLETED:
      return {
        OR: [
          { session: { is: { status: ChargingSessionStatus.COMPLETED } } },
          {
            AND: [
              { session: { is: null } },
              { status: ReservationStatus.COMPLETED },
            ],
          },
        ],
      };
    case 'CONFIRMED':
      return {
        session: { is: null },
        status: {
          notIn: [
            ReservationStatus.EXPIRED,
            ReservationStatus.CANCELLED,
            ReservationStatus.COMPLETED,
            ReservationStatus.PENDING,
          ],
        },
      };
    case ReservationStatus.EXPIRED:
    case ReservationStatus.CANCELLED:
    case ReservationStatus.PENDING:
      return {
        session: { is: null },
        status: upper as ReservationStatus,
      };
    default:
      return { id: '__never_match__' };
  }
}

export class ChargingPrismaRepository implements IChargingRepository {
  async listAllChargers(hubId?: string): Promise<ChargingPoint[]> {
    // CHANGED: Derive live `busy` flag from active charging sessions or in-window confirmed/checked-in reservations
    const now = systemClock.now();
    const [rows, activeReservations] = await Promise.all([
      prisma.chargingPoint.findMany({
        ...(hubId ? { where: { hubId } } : {}),
        orderBy: [{ hubId: 'asc' }, { code: 'asc' }],
      }),
      prisma.chargingReservation.findMany({
        where: {
          ...(hubId ? { hubId } : {}),
          cancelledAt: null,
          OR: [
            { status: 'CHECKED_IN' },
            { session: { is: { status: 'CHARGING', endedAt: null } } },
            { status: 'CONFIRMED', startTime: { lte: now }, endTime: { gte: now } },
          ],
        },
        select: { chargingPointId: true },
      }),
    ]);
    const busyPointIds = new Set(activeReservations.map((r) => r.chargingPointId));
    return rows.map((row) => ({
      ...toChargingPointModel(row),
      busy: busyPointIds.has(row.id),
    }));
  }

  async listChargersByHub(hubId: string): Promise<ChargingPoint[]> {
    const rows = await prisma.chargingPoint.findMany({
      where: { hubId },
      orderBy: { code: 'asc' },
    });
    return rows.map(toChargingPointModel);
  }

  async findChargerById(chargerId: string): Promise<ChargingPoint | null> {
    const trimmed = chargerId.trim();
    const row = await prisma.chargingPoint.findFirst({
      where: {
        OR: [{ id: trimmed }, { code: trimmed }],
      },
    });
    return row ? toChargingPointModel(row) : null;
  }

  async findChargerByParkingSpaceId(parkingSpaceId: string): Promise<ChargingPoint | null> {
    const row = await prisma.chargingPoint.findUnique({
      where: { parkingSpaceId },
    });
    return row ? toChargingPointModel(row) : null;
  }

  async updateChargerStatus(
    chargerId: string,
    status: ChargingPointStatus
  ): Promise<ChargingPoint | null> {
    const trimmed = chargerId.trim();
    try {
      const updated = await prisma.chargingPoint.update({
        where: { id: trimmed },
        data: { status },
      });
      return toChargingPointModel(updated);
    } catch (error) {
      if (!isPrismaRecordNotFound(error)) throw error;
      const byCode = await prisma.chargingPoint.findFirst({
        where: { code: trimmed },
        select: { id: true },
      });
      if (!byCode) return null;
      const updated = await prisma.chargingPoint.update({
        where: { id: byCode.id },
        data: { status },
      });
      return toChargingPointModel(updated);
    }
  }

  async findParkingSpaceById(spaceId: string): Promise<ParkingSpace | null> {
    const row = await prisma.parkingSpace.findUnique({ where: { id: spaceId } });
    return row ? toParkingSpaceModel(row) : null;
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

  async findHubById(hubId: string): Promise<Hub | null> {
    const row = await prisma.hub.findUnique({ where: { id: hubId } });
    return row ? toHubModel(row) : null;
  }

  async listHubs(): Promise<Hub[]> {
    const rows = await prisma.hub.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toHubModel);
  }

  async findOverlappingReservationsForCharger(
    chargingPointId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string,
    options?: { ignoreFleetPending?: boolean }
  ): Promise<ChargingReservation[]> {
    const statusFilter: Prisma.ChargingReservationWhereInput = options?.ignoreFleetPending
      ? {
          OR: [
            { status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN] } },
            { status: ReservationStatus.PENDING, source: { not: 'HUB_VEHICLE' } },
          ],
        }
      : {
          status: { in: ACTIVE_CHARGING_RESERVATION_STATUSES },
        };

    const rows = await prisma.chargingReservation.findMany({
      where: {
        chargingPointId,
        ...statusFilter,
        startTime: { lt: endTime },
        endTime: { gt: startTime },
        ...buildExcludeChargingFilter(excludeBookingCode),
      },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toChargingReservationModel);
  }

  async findConflictingChargerIdsForHub(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<Set<string>> {
    const rows = await prisma.chargingReservation.findMany({
      where: {
        hubId,
        status: { in: ACTIVE_CHARGING_RESERVATION_STATUSES },
        startTime: { lt: endTime },
        endTime: { gt: startTime },
        ...buildExcludeChargingFilter(excludeBookingCode),
      },
      select: { chargingPointId: true },
      distinct: ['chargingPointId'],
    });
    return new Set(rows.map((r) => r.chargingPointId));
  }

  async findOverlappingParkingForSpace(
    parkingSpaceId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ParkingReservation[]> {
    const rows = await prisma.parkingReservation.findMany({
      where: {
        parkingSpaceId,
        status: { in: ACTIVE_CHARGING_RESERVATION_STATUSES },
        startTime: { lt: endTime },
        endTime: { gt: startTime },
        ...buildExcludeParkingFilter(excludeBookingCode),
      },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toParkingReservationModel);
  }

  async findActiveReservationByContext(
    query: ActiveChargingContextQuery
  ): Promise<ChargingReservation | null> {
    const orConditions: Prisma.ChargingReservationWhereInput[] = [];
    if (query.parkingReservationId) {
      orConditions.push({ parkingReservationId: query.parkingReservationId });
    }
    if (query.vehicleId) {
      orConditions.push({ vehicleId: query.vehicleId });
    }

    if (orConditions.length === 0) return null;

    const row = await prisma.chargingReservation.findFirst({
      where: {
        status: { in: ACTIVE_CHARGING_RESERVATION_STATUSES },
        ...(query.userId ? { userId: query.userId } : {}),
        OR: orConditions,
      },
      orderBy: { createdAt: 'desc' },
    });
    return row ? toChargingReservationModel(row) : null;
  }

  async findActiveReservationsByHub(hubId: string): Promise<ChargingReservation[]> {
    const rows = await prisma.chargingReservation.findMany({
      where: {
        hubId,
        status: { in: ACTIVE_CHARGING_RESERVATION_STATUSES },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toChargingReservationModel);
  }

  async findExpiredMyEvHolds(graceCutoff: Date): Promise<ExpiredMyEvHoldRecord[]> {
    const rows = await prisma.chargingReservation.findMany({
      where: {
        source: 'MY_EV',
        status: ReservationStatus.CONFIRMED,
        cancelledAt: null,
        startTime: { lte: graceCutoff },
      },
      include: { parkingReservation: true },
      orderBy: { startTime: 'asc' },
    });
    return rows.map((row) => ({
      reservation: toChargingReservationModel(row),
      linkedParking: row.parkingReservation
        ? toParkingReservationModel(row.parkingReservation)
        : null,
    }));
  }

  async findActiveFleetChargingWithDetails(
    hubId?: string
  ): Promise<ActiveFleetChargingRecord[]> {
    const rows = await prisma.chargingReservation.findMany({
      where: {
        ...(hubId ? { hubId } : {}),
        source: 'HUB_VEHICLE',
        status: ReservationStatus.CHECKED_IN,
      },
      include: {
        session: true,
        vehicle: {
          include: { vehicleType: true },
        },
        chargingPoint: {
          include: { parkingSpace: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row) => ({
      reservation: toChargingReservationModel(row),
      session: row.session ? toChargingSessionModel(row.session) : null,
      charger: row.chargingPoint ? toChargingPointModel(row.chargingPoint) : null,
      space: row.chargingPoint?.parkingSpace
        ? toParkingSpaceModel(row.chargingPoint.parkingSpace)
        : null,
      vehicle: row.vehicle ? toVehicleModel(row.vehicle) : null,
      vehicleType: row.vehicle?.vehicleType ? toVehicleTypeModel(row.vehicle.vehicleType) : null,
    }));
  }

  async findActiveReservationsByParkingReservationId(
    parkingReservationId: string
  ): Promise<ChargingReservation[]> {
    const rows = await prisma.chargingReservation.findMany({
      where: {
        parkingReservationId,
        status: { in: ACTIVE_CHARGING_RESERVATION_STATUSES },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toChargingReservationModel);
  }

  async findReservationByIdOrCode(idOrCode: string): Promise<ChargingReservation | null> {
    const trimmed = idOrCode.trim();
    const direct = await prisma.chargingReservation.findFirst({
      where: {
        OR: [
          { bookingCode: { equals: trimmed, mode: 'insensitive' } },
          { id: trimmed },
        ],
      },
    });
    if (direct) return toChargingReservationModel(direct);

    const session = await prisma.chargingSession.findUnique({
      where: { id: trimmed },
      include: { reservation: true },
    });
    return session?.reservation ? toChargingReservationModel(session.reservation) : null;
  }

  async updateReservation(
    id: string,
    updates: Partial<ChargingReservation>
  ): Promise<ChargingReservation | null> {
    try {
      const updated = await prisma.chargingReservation.update({
        where: { id },
        data: {
          ...(updates.bookingCode !== undefined ? { bookingCode: updates.bookingCode } : {}),
          ...(updates.chargingPointId !== undefined ? { chargingPointId: updates.chargingPointId } : {}),
          ...(updates.appliedPolicyId !== undefined ? { appliedPolicyId: updates.appliedPolicyId } : {}),
          ...(updates.status !== undefined ? { status: updates.status } : {}),
          ...(updates.startTime !== undefined ? { startTime: updates.startTime } : {}),
          ...(updates.endTime !== undefined ? { endTime: updates.endTime } : {}),
          ...(updates.cancelledAt !== undefined ? { cancelledAt: updates.cancelledAt } : {}),
          ...(updates.timezoneOffset !== undefined ? { timezoneOffset: updates.timezoneOffset } : {}),
        },
      });
      return toChargingReservationModel(updated);
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return null;
      throw error;
    }
  }

  async listReservations(
    filter?: ListChargingReservationsFilter
  ): Promise<ListChargingReservationsResult> {
    const andConditions: Prisma.ChargingReservationWhereInput[] = [];
    if (filter?.userId !== undefined) andConditions.push({ userId: filter.userId });
    if (filter?.hubId !== undefined) andConditions.push({ hubId: filter.hubId });
    if (filter?.source !== undefined) andConditions.push({ source: filter.source });
    if (filter?.statuses && filter.statuses.length > 0) {
      andConditions.push({ status: { in: filter.statuses } });
    } else if (filter?.status !== undefined) {
      andConditions.push({ status: filter.status });
    }
    if (filter?.excludeStatuses && filter.excludeStatuses.length > 0) {
      andConditions.push({ status: { notIn: filter.excludeStatuses } });
    }
    if (filter?.flowStatus) {
      andConditions.push(buildFlowStatusWhere(filter.flowStatus));
    }

    const where: Prisma.ChargingReservationWhereInput =
      andConditions.length > 0 ? { AND: andConditions } : {};

    const include = {
      session: true,
      hub: true,
      vehicle: true,
      chargingPoint: {
        include: { parkingSpace: true },
      },
      parkingReservation: {
        include: { parkingSpace: true },
      },
    };

    const isPaginated = filter?.page !== undefined && filter?.limit !== undefined;
    const skip = isPaginated ? (filter.page! - 1) * filter.limit! : undefined;
    const take = isPaginated ? filter.limit! : undefined;

    const [rows, total] = isPaginated
      ? await Promise.all([
          prisma.chargingReservation.findMany({
            where,
            include,
            orderBy: { createdAt: 'desc' },
            skip: skip!,
            take: take!,
          }),
          prisma.chargingReservation.count({ where }),
        ])
      : [
          await prisma.chargingReservation.findMany({
            where,
            include,
            orderBy: { createdAt: 'desc' },
          }),
          0,
        ];

    const items: ChargingReservationRecord[] = rows.map((row) => {
      const spaceRow = row.parkingReservation?.parkingSpace ?? row.chargingPoint?.parkingSpace;
      return {
        ...toChargingReservationModel(row),
        session: row.session ? toChargingSessionModel(row.session) : null,
        hub: row.hub ? toHubModel(row.hub) : null,
        charger: row.chargingPoint ? toChargingPointModel(row.chargingPoint) : null,
        space: spaceRow ? toParkingSpaceModel(spaceRow) : null,
        linkedParking: row.parkingReservation
          ? toParkingReservationModel(row.parkingReservation)
          : null,
        vehicle: row.vehicle ? toVehicleModel(row.vehicle) : null,
      };
    });

    return {
      items,
      total: isPaginated ? total : items.length,
    };
  }

  async findSessionByReservationId(
    chargingReservationId: string
  ): Promise<ChargingSession | null> {
    const row = await prisma.chargingSession.findUnique({
      where: { chargingReservationId },
    });
    return row ? toChargingSessionModel(row) : null;
  }

  async updateSession(
    id: string,
    updates: Partial<ChargingSession>
  ): Promise<ChargingSession | null> {
    try {
      const updated = await prisma.chargingSession.update({
        where: { id },
        data: {
          ...(updates.startedAt !== undefined ? { startedAt: updates.startedAt } : {}),
          ...(updates.endedAt !== undefined ? { endedAt: updates.endedAt } : {}),
          ...(updates.currentBattery !== undefined ? { currentBattery: updates.currentBattery } : {}),
          ...(updates.finalBattery !== undefined ? { finalBattery: updates.finalBattery } : {}),
          ...(updates.totalEnergyKwh !== undefined ? { totalEnergyKwh: updates.totalEnergyKwh } : {}),
          ...(updates.status !== undefined ? { status: updates.status } : {}),
        },
      });
      return toChargingSessionModel(updated);
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return null;
      throw error;
    }
  }

  async createBundledReservationsTx(
    params: CreateBundledChargingParams
  ): Promise<ChargingReservation> {
    try {
      return await prisma.$transaction(async (tx) => {
        const {
          parkingSpaceId,
          chargingPointId,
          newParkingReservation,
          attachToExistingParkingReservationId,
          chargingReservation,
          markHardwareReserved,
        } = params;

        const pStart = newParkingReservation?.startTime ?? chargingReservation.startTime;
        const pEnd = newParkingReservation?.endTime ?? chargingReservation.endTime;

        await lockSlots(tx, {
          parkingReservationId: attachToExistingParkingReservationId,
          parkingSpaceIds: [parkingSpaceId],
          chargingPointIds: [chargingPointId],
        });
        await assertSpaceFree(
          tx,
          {
            parkingSpaceId,
            startTime: pStart,
            endTime: pEnd,
            excludeReservationId: attachToExistingParkingReservationId,
          },
          'Selected charging bay already has an overlapping parking reservation in this time window.',
          ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
        );
        await assertChargerFree(
          tx,
          {
            chargingPointId,
            startTime: chargingReservation.startTime,
            endTime: chargingReservation.endTime,
          },
          'Selected charger is already reserved in this time window.'
        );

        if (newParkingReservation) {
          await tx.parkingReservation.create({
            data: {
              id: newParkingReservation.id,
              bookingCode: newParkingReservation.bookingCode ?? null,
              userId: newParkingReservation.userId,
              hubId: newParkingReservation.hubId,
              parkingSpaceId: newParkingReservation.parkingSpaceId,
              vehicleCategory: newParkingReservation.vehicleCategory,
              status: newParkingReservation.status,
              chargingRequested: true,
              origin: newParkingReservation.origin ?? ParkingReservationOrigin.CHARGING_BUNDLE,
              startTime: newParkingReservation.startTime,
              endTime: newParkingReservation.endTime,
              cancelledAt: newParkingReservation.cancelledAt ?? null,
              timezoneOffset: newParkingReservation.timezoneOffset ?? null,
            },
          });
        } else if (attachToExistingParkingReservationId) {
          await tx.parkingReservation.update({
            where: { id: attachToExistingParkingReservationId },
            data: { chargingRequested: true },
          });
        }

        const created = await tx.chargingReservation.create({
          data: {
            id: chargingReservation.id,
            bookingCode: chargingReservation.bookingCode ?? null,
            userId: chargingReservation.userId ?? null,
            vehicleId: chargingReservation.vehicleId ?? null,
            parkingReservationId: chargingReservation.parkingReservationId ?? null,
            hubId: chargingReservation.hubId,
            chargingPointId: chargingReservation.chargingPointId,
            appliedPolicyId: chargingReservation.appliedPolicyId ?? null,
            source: String(chargingReservation.source ?? 'MY_EV'),
            vehicleLabel: chargingReservation.vehicleLabel ?? null,
            port: chargingReservation.port ?? null,
            batteryStart: chargingReservation.batteryStart ?? null,
            targetBattery: chargingReservation.targetBattery ?? null,
            isForced: Boolean(chargingReservation.isForced),
            allocatedPowerKw: chargingReservation.allocatedPowerKw,
            status: chargingReservation.status,
            startTime: chargingReservation.startTime,
            endTime: chargingReservation.endTime,
            cancelledAt: chargingReservation.cancelledAt ?? null,
            timezoneOffset: chargingReservation.timezoneOffset ?? null,
          },
        });

        if (markHardwareReserved) {
          await tx.parkingSpace.update({
            where: { id: parkingSpaceId },
            data: { status: ParkingSpaceStatus.RESERVED },
          });
          await tx.chargingPoint.update({
            where: { id: chargingPointId },
            data: { status: ChargingPointStatus.RESERVED },
          });
        }

        return toChargingReservationModel(created);
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictError(
          'An active charging request already exists for this parking reservation.',
          ChargingErrorCode.ACTIVE_SESSION_EXISTS
        );
      }
      throw error;
    }
  }

  async plugInCombinedTx(params: PlugInCombinedParams): Promise<ChargingSession> {
    return prisma.$transaction(async (tx) => {
      await lockSlots(tx, {
        parkingReservationId: params.autoCheckInParkingReservationId,
        parkingSpaceIds: [params.parkingSpaceId],
        chargingPointIds: [params.chargingPointId],
      });
      if (params.autoCheckInParkingReservationId && params.parkingSpaceId) {
        await assertSpaceVacant(tx, params.parkingSpaceId, params.autoCheckInParkingReservationId);
      }

      if (params.autoCheckInParkingReservationId && params.newParkingSession) {
        await tx.parkingReservation.update({
          where: { id: params.autoCheckInParkingReservationId },
          data: { status: ReservationStatus.CHECKED_IN },
        });
        await tx.parkingSession.create({
          data: {
            id: params.newParkingSession.id,
            parkingReservationId: params.newParkingSession.parkingReservationId,
            checkInAt: params.newParkingSession.checkInAt,
            checkOutAt: null,
            status: ParkingSessionStatus.PARKED,
          },
        });
      }

      if (params.parkingSpaceId) {
        await tx.parkingSpace.update({
          where: { id: params.parkingSpaceId },
          data: { status: ParkingSpaceStatus.OCCUPIED },
        });
      }

      await tx.chargingReservation.update({
        where: { id: params.chargingReservationId },
        data: { status: ReservationStatus.CHECKED_IN },
      });

      const createdSession = await tx.chargingSession.create({
        data: {
          id: params.newChargingSession.id,
          chargingReservationId: params.newChargingSession.chargingReservationId,
          startedAt: params.newChargingSession.startedAt,
          endedAt: null,
          currentBattery: params.newChargingSession.currentBattery ?? null,
          finalBattery: null,
          totalEnergyKwh: params.newChargingSession.totalEnergyKwh,
          status: ChargingSessionStatus.CHARGING,
        },
      });

      await tx.chargingPoint.update({
        where: { id: params.chargingPointId },
        data: { status: ChargingPointStatus.CHARGING },
      });

      return toChargingSessionModel(createdSession);
    });
  }

  async stopCombinedTx(params: StopCombinedParams): Promise<void> {
    await prisma.$transaction(async (tx) => {
      await tx.chargingSession.update({
        where: { id: params.chargingSessionId },
        data: {
          status: ChargingSessionStatus.COMPLETED,
          endedAt: params.endedAt,
          ...(params.finalBattery !== undefined
            ? { currentBattery: params.finalBattery, finalBattery: params.finalBattery }
            : {}),
          totalEnergyKwh: params.totalEnergyKwh,
        },
      });

      await tx.chargingReservation.update({
        where: { id: params.chargingReservationId },
        data: { status: ReservationStatus.COMPLETED },
      });

      if (params.parkingReservationId) {
        await tx.parkingReservation.update({
          where: { id: params.parkingReservationId },
          data: {
            chargingRequested: false,
            ...(params.closeParkingToo ? { status: ReservationStatus.COMPLETED } : {}),
          },
        });
      }

      if (params.closeParkingToo && params.parkingSessionId) {
        await tx.parkingSession.update({
          where: { id: params.parkingSessionId },
          data: {
            status: ParkingSessionStatus.COMPLETED,
            checkOutAt: params.endedAt,
          },
        });
      }

      if (params.parkingSpaceId) {
        await tx.parkingSpace.update({
          where: { id: params.parkingSpaceId },
          data: { status: params.nextParkingStatus },
        });
      }

      await tx.chargingPoint.update({
        where: { id: params.chargingPointId },
        data: { status: params.nextChargerStatus },
      });
    });
  }

  async cancelOrExpireChargingTx(params: CancelOrExpireChargingParams): Promise<void> {
    await prisma.$transaction(async (tx) => {
      await tx.chargingReservation.update({
        where: { id: params.chargingReservationId },
        data: {
          status: params.targetStatus,
          ...(params.cancelledAt !== undefined ? { cancelledAt: params.cancelledAt } : {}),
        },
      });

      if (params.parkingReservationId) {
        await tx.parkingReservation.update({
          where: { id: params.parkingReservationId },
          data: {
            chargingRequested: false,
            ...(params.cancelOrExpireParkingToo
              ? {
                  status: params.targetStatus,
                  ...(params.cancelledAt !== undefined ? { cancelledAt: params.cancelledAt } : {}),
                }
              : {}),
          },
        });
      }

      if (params.cancelOrExpireParkingToo && params.parkingSpaceId && params.nextParkingStatus) {
        await tx.parkingSpace.update({
          where: { id: params.parkingSpaceId },
          data: { status: params.nextParkingStatus },
        });
      }

      await tx.chargingPoint.update({
        where: { id: params.chargingPointId },
        data: { status: params.nextChargerStatus },
      });
    });
  }

  async rescheduleCombinedTx(params: RescheduleCombinedParams): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const { parkingReservationId, parkingUpdates, chargingUpdates } = params;
      await lockSlots(tx, { parkingReservationId });
      const current = await tx.parkingReservation.findUniqueOrThrow({
        where: { id: parkingReservationId },
        select: { parkingSpaceId: true },
      });
      const parkingSpaceId = parkingUpdates.parkingSpaceId ?? current.parkingSpaceId;
      const mounted = await tx.chargingPoint.findUnique({
        where: { parkingSpaceId },
        select: { id: true },
      });
      const chargingPointId = chargingUpdates?.chargingPointId ?? mounted?.id;
      await lockSlots(tx, {
        parkingSpaceIds: [parkingSpaceId, params.oldHardwareRelease?.parkingSpaceId],
        chargingPointIds: [chargingPointId, params.oldHardwareRelease?.chargingPointId],
      });
      await assertSpaceFree(
        tx,
        {
          parkingSpaceId,
          startTime: parkingUpdates.startTime,
          endTime: parkingUpdates.endTime,
          excludeReservationId: parkingReservationId,
        },
        'Selected charging bay was just booked for the requested schedule.',
        ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
      );
      if (chargingPointId) {
        await assertChargerFree(
          tx,
          {
            chargingPointId,
            startTime: chargingUpdates?.startTime ?? parkingUpdates.startTime,
            endTime: chargingUpdates?.endTime ?? parkingUpdates.endTime,
            excludeParkingReservationId: parkingReservationId,
          },
          'Selected charger was just booked for the requested schedule.'
        );
      }

      await tx.parkingReservation.update({
        where: { id: params.parkingReservationId },
        data: {
          ...(params.parkingUpdates.parkingSpaceId !== undefined
            ? { parkingSpaceId: params.parkingUpdates.parkingSpaceId }
            : {}),
          startTime: params.parkingUpdates.startTime,
          endTime: params.parkingUpdates.endTime,
          ...(params.parkingUpdates.timezoneOffset !== undefined
            ? { timezoneOffset: params.parkingUpdates.timezoneOffset }
            : {}),
        },
      });

      if (params.chargingReservationId && params.chargingUpdates) {
        await tx.chargingReservation.update({
          where: { id: params.chargingReservationId },
          data: {
            chargingPointId: params.chargingUpdates.chargingPointId,
            ...(params.chargingUpdates.port !== undefined
              ? { port: params.chargingUpdates.port }
              : {}),
            ...(params.chargingUpdates.allocatedPowerKw !== undefined
              ? { allocatedPowerKw: params.chargingUpdates.allocatedPowerKw }
              : {}),
            startTime: params.chargingUpdates.startTime,
            endTime: params.chargingUpdates.endTime,
            ...(params.chargingUpdates.timezoneOffset !== undefined
              ? { timezoneOffset: params.chargingUpdates.timezoneOffset }
              : {}),
          },
        });
      }

      if (params.oldHardwareRelease) {
        await tx.parkingSpace.update({
          where: { id: params.oldHardwareRelease.parkingSpaceId },
          data: { status: params.oldHardwareRelease.nextParkingStatus },
        });
        if (
          params.oldHardwareRelease.chargingPointId &&
          params.oldHardwareRelease.nextChargerStatus
        ) {
          await tx.chargingPoint.update({
            where: { id: params.oldHardwareRelease.chargingPointId },
            data: { status: params.oldHardwareRelease.nextChargerStatus },
          });
        }
      }

      if (params.newHardwareReserve) {
        await tx.parkingSpace.update({
          where: { id: params.newHardwareReserve.parkingSpaceId },
          data: { status: ParkingSpaceStatus.RESERVED },
        });
        if (params.newHardwareReserve.chargingPointId) {
          await tx.chargingPoint.update({
            where: { id: params.newHardwareReserve.chargingPointId },
            data: { status: ChargingPointStatus.RESERVED },
          });
        }
      }
    });
  }

  async findVehicleById(vehicleId: string): Promise<Vehicle | null> {
    const trimmed = vehicleId.trim();
    const row = await prisma.vehicle.findFirst({
      where: {
        OR: [{ id: trimmed }, { code: trimmed }],
      },
    });
    return row ? toVehicleModel(row) : null;
  }

  async findVehicleTypes(): Promise<VehicleType[]> {
    const rows = await prisma.vehicleType.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toVehicleTypeModel);
  }

  async findParkedVehiclesBySpaceIds(spaceIds: string[]): Promise<Map<string, Vehicle>> {
    const map = new Map<string, Vehicle>();
    if (spaceIds.length === 0) return map;
    const rows = await prisma.vehicle.findMany({
      where: { currentParkingSpaceId: { in: spaceIds } },
    });
    for (const row of rows) {
      if (row.currentParkingSpaceId) {
        map.set(row.currentParkingSpaceId, toVehicleModel(row));
      }
    }
    return map;
  }

  async findPendingDispatchVehicleIds(vehicleIds: string[]): Promise<Set<string>> {
    const set = new Set<string>();
    if (vehicleIds.length === 0) return set;
    const rows = await prisma.dispatchOrderItem.findMany({
      where: {
        vehicleId: { in: vehicleIds },
        dispatchOrder: { status: DispatchOrderStatus.PENDING },
      },
      select: { vehicleId: true },
    });
    for (const row of rows) {
      set.add(row.vehicleId);
    }
    return set;
  }

  async findActiveChargingForRebalance(
    hubId: string
  ): Promise<ActiveChargingForRebalanceRecord[]> {
    const rows = await prisma.chargingSession.findMany({
      where: {
        status: ChargingSessionStatus.CHARGING,
        reservation: { hubId },
      },
      include: {
        reservation: {
          include: {
            chargingPoint: { include: { parkingSpace: true } },
            parkingReservation: true,
            vehicle: { include: { vehicleType: true } },
          },
        },
      },
      orderBy: { startedAt: 'asc' },
    });

    return rows.map((row) => ({
      reservation: toChargingReservationModel(row.reservation),
      session: toChargingSessionModel(row),
      charger: row.reservation.chargingPoint
        ? toChargingPointModel(row.reservation.chargingPoint)
        : null,
      space: row.reservation.chargingPoint?.parkingSpace
        ? toParkingSpaceModel(row.reservation.chargingPoint.parkingSpace)
        : null,
      linkedParking: row.reservation.parkingReservation
        ? toParkingReservationModel(row.reservation.parkingReservation)
        : null,
      vehicle: row.reservation.vehicle ? toVehicleModel(row.reservation.vehicle) : null,
      vehicleType: row.reservation.vehicle?.vehicleType
        ? toVehicleTypeModel(row.reservation.vehicle.vehicleType)
        : null,
    }));
  }

  async findActiveChargingHubIds(): Promise<string[]> {
    const rows = await prisma.chargingReservation.findMany({
      where: {
        session: { is: { status: ChargingSessionStatus.CHARGING } },
      },
      distinct: ['hubId'],
      select: { hubId: true },
    });
    return rows.map((r) => r.hubId);
  }

  async applyPowerAllocationCheckpointsTx(
    updates: PowerAllocationCheckpointUpdate[]
  ): Promise<void> {
    if (updates.length === 0) return;
    await prisma.$transaction(async (tx) => {
      for (const u of updates) {
        await tx.chargingReservation.update({
          where: { id: u.reservationId },
          data: { allocatedPowerKw: u.allocatedPowerKw },
        });
        await tx.chargingSession.update({
          where: { id: u.sessionId },
          data: {
            totalEnergyKwh: u.totalEnergyKwh,
            ...(u.currentBattery !== null ? { currentBattery: u.currentBattery } : {}),
            updatedAt: u.updatedAt,
          },
        });
      }
    });
  }

  async countActiveChargingSessions(hubId?: string): Promise<number> {
    return prisma.chargingSession.count({
      where: {
        status: ChargingSessionStatus.CHARGING,
        ...(hubId ? { reservation: { hubId } } : {}),
      },
    });
  }

  async findVehicleDepartureDeadlines(
    vehicleIds: string[],
    _now?: Date
  ): Promise<Map<string, Date>> {
    const deadlines = new Map<string, Date>();
    if (vehicleIds.length === 0) return deadlines;

    const dispatchItems = await prisma.dispatchOrderItem.findMany({
      where: {
        vehicleId: { in: vehicleIds },
        dispatchOrder: { status: DispatchOrderStatus.PENDING },
      },
      include: {
        dispatchOrder: { select: { scheduledDeparture: true } },
      },
    });

    for (const item of dispatchItems) {
      const candidate = new Date(item.dispatchOrder.scheduledDeparture);
      if (!Number.isFinite(candidate.getTime())) continue;
      const existing = deadlines.get(item.vehicleId);
      if (!existing || candidate.getTime() < existing.getTime()) {
        deadlines.set(item.vehicleId, candidate);
      }
    }

    return deadlines;
  }

  async cancelFleetRequestTx(params: {
    chargingReservationId: string;
    vehicleId: string;
    nextVehicleStatus: VehicleStatus;
    cancelledAt: Date;
  }): Promise<void> {
    await prisma.$transaction(async (tx) => {
      await tx.chargingReservation.update({
        where: { id: params.chargingReservationId },
        data: {
          status: ReservationStatus.CANCELLED,
          cancelledAt: params.cancelledAt,
        },
      });
      await tx.vehicle.update({
        where: { id: params.vehicleId },
        data: { status: params.nextVehicleStatus },
      });
    });
  }

  async createFleetRequestTx(params: {
    reservation: ChargingReservation;
    vehicleId: string;
    batterySoc: number;
    hubId: string;
    nextVehicleStatus?: VehicleStatus | undefined;
  }): Promise<ChargingReservation> {
    return prisma.$transaction(async (tx) => {
      await tx.vehicle.update({
        where: { id: params.vehicleId },
        data: {
          status: params.nextVehicleStatus ?? VehicleStatus.UNAVAILABLE,
          currentBatterySoc: params.batterySoc,
          currentHubId: params.hubId,
        },
      });

      const r = params.reservation;
      const created = await tx.chargingReservation.create({
        data: {
          id: r.id,
          bookingCode: r.bookingCode ?? null,
          userId: r.userId ?? null,
          vehicleId: r.vehicleId ?? null,
          parkingReservationId: r.parkingReservationId ?? null,
          hubId: r.hubId,
          chargingPointId: r.chargingPointId,
          appliedPolicyId: r.appliedPolicyId ?? null,
          source: String(r.source ?? 'HUB_VEHICLE'),
          vehicleLabel: r.vehicleLabel ?? null,
          port: r.port ?? null,
          batteryStart: r.batteryStart ?? null,
          targetBattery: r.targetBattery ?? null,
          isForced: Boolean(r.isForced),
          allocatedPowerKw: r.allocatedPowerKw,
          status: r.status,
          startTime: r.startTime,
          endTime: r.endTime,
          cancelledAt: r.cancelledAt ?? null,
          timezoneOffset: r.timezoneOffset ?? null,
        },
      });

      return toChargingReservationModel(created);
    });
  }

  async plugInFleetTx(params: {
    chargingReservationId: string;
    chargingPointId: string;
    parkingSpaceId?: string | null | undefined;
    vehicleId: string;
    evictOccupantVehicleId?: string | null | undefined;
    windowEnd: Date;
    newChargingSession: ChargingSession;
  }): Promise<ChargingSession> {
    return prisma.$transaction(async (tx) => {
      await lockSlots(tx, {
        parkingSpaceIds: [params.parkingSpaceId],
        chargingPointIds: [params.chargingPointId],
      });
      const window = { startTime: params.newChargingSession.startedAt, endTime: params.windowEnd };
      if (params.parkingSpaceId) {
        await assertSpaceFree(
          tx,
          { parkingSpaceId: params.parkingSpaceId, ...window },
          'Charging bay was just booked by another user.',
          ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
        );
      }
      await assertChargerFree(
        tx,
        {
          chargingPointId: params.chargingPointId,
          ...window,
          excludeReservationId: params.chargingReservationId,
          ignoreFleetPending: true,
        },
        'Charger was just booked by another user.'
      );

      await tx.chargingReservation.update({
        where: { id: params.chargingReservationId },
        data: {
          chargingPointId: params.chargingPointId,
          status: ReservationStatus.CHECKED_IN,
        },
      });

      const created = await tx.chargingSession.create({
        data: {
          id: params.newChargingSession.id,
          chargingReservationId: params.newChargingSession.chargingReservationId,
          startedAt: params.newChargingSession.startedAt,
          endedAt: null,
          currentBattery: params.newChargingSession.currentBattery ?? null,
          finalBattery: null,
          totalEnergyKwh: 0,
          status: ChargingSessionStatus.CHARGING,
        },
      });

      if (params.parkingSpaceId) {
        const occupant = await tx.vehicle.findFirst({
          where: {
            currentParkingSpaceId: params.parkingSpaceId,
            id: { not: params.vehicleId },
          },
          select: { id: true, code: true, status: true },
        });
        if (occupant) {
          const canAutoSwap =
            params.evictOccupantVehicleId === occupant.id &&
            occupant.status !== VehicleStatus.CHARGING &&
            occupant.status !== VehicleStatus.IN_USE;
          if (!canAutoSwap) {
            throw new ConflictError(
              `Parking space '${params.parkingSpaceId}' is still physically occupied by vehicle ${occupant.code}.`,
              ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
            );
          }
          await tx.vehicle.update({
            where: { id: occupant.id },
            data: { currentParkingSpaceId: null },
          });
        }
      }

      const currentVehicle = await tx.vehicle.findUnique({
        where: { id: params.vehicleId },
        select: { currentParkingSpaceId: true },
      });
      const previousSpaceId = currentVehicle?.currentParkingSpaceId ?? null;

      await tx.vehicle.update({
        where: { id: params.vehicleId },
        data: {
          status: VehicleStatus.CHARGING,
          ...(params.parkingSpaceId !== undefined
            ? { currentParkingSpaceId: params.parkingSpaceId }
            : {}),
        },
      });

      if (previousSpaceId && previousSpaceId !== params.parkingSpaceId) {
        const prevSpace = await tx.parkingSpace.findUnique({
          where: { id: previousSpaceId },
          include: { chargingPoint: true },
        });
        if (prevSpace && prevSpace.status === ParkingSpaceStatus.OCCUPIED) {
          await tx.parkingSpace.update({
            where: { id: prevSpace.id },
            data: { status: ParkingSpaceStatus.AVAILABLE },
          });
        }
        if (
          prevSpace?.chargingPoint &&
          prevSpace.chargingPoint.id !== params.chargingPointId &&
          prevSpace.chargingPoint.status === ChargingPointStatus.OCCUPIED
        ) {
          await tx.chargingPoint.update({
            where: { id: prevSpace.chargingPoint.id },
            data: { status: ChargingPointStatus.AVAILABLE },
          });
        }
      }

      if (params.parkingSpaceId) {
        await tx.parkingSpace.update({
          where: { id: params.parkingSpaceId },
          data: { status: ParkingSpaceStatus.OCCUPIED },
        });
      }

      await tx.chargingPoint.update({
        where: { id: params.chargingPointId },
        data: { status: ChargingPointStatus.CHARGING },
      });

      return toChargingSessionModel(created);
    });
  }

  async clearChargingBayTx(params: {
    vehicleId?: string | null | undefined;
    chargingPointId: string;
    parkingSpaceId?: string | null | undefined;
    nextParkingStatus: ParkingSpaceStatus;
    nextChargerStatus: ChargingPointStatus;
  }): Promise<void> {
    await prisma.$transaction(async (tx) => {
      if (params.vehicleId) {
        await tx.vehicle.update({
          where: { id: params.vehicleId },
          data: { currentParkingSpaceId: null },
        });
      }
      if (params.parkingSpaceId) {
        await tx.parkingSpace.update({
          where: { id: params.parkingSpaceId },
          data: { status: params.nextParkingStatus },
        });
      }
      await tx.chargingPoint.update({
        where: { id: params.chargingPointId },
        data: { status: params.nextChargerStatus },
      });
    });
  }

  async stopFleetTx(params: {
    chargingReservationId: string;
    chargingSessionId: string;
    chargingPointId: string;
    parkingSpaceId?: string | null | undefined;
    vehicleId: string;
    endedAt: Date;
    finalBattery: number;
    totalEnergyKwh: number;
    nextVehicleStatus: VehicleStatus;
    nextVehicleParkingSpaceId?: string | null | undefined;
    nextParkingStatus: ParkingSpaceStatus;
    nextChargerStatus: ChargingPointStatus;
  }): Promise<void> {
    await prisma.$transaction(async (tx) => {
      await tx.chargingSession.update({
        where: { id: params.chargingSessionId },
        data: {
          status: ChargingSessionStatus.COMPLETED,
          endedAt: params.endedAt,
          currentBattery: params.finalBattery,
          finalBattery: params.finalBattery,
          totalEnergyKwh: params.totalEnergyKwh,
        },
      });

      await tx.chargingReservation.update({
        where: { id: params.chargingReservationId },
        data: { status: ReservationStatus.COMPLETED },
      });

      await tx.vehicle.update({
        where: { id: params.vehicleId },
        data: {
          status: params.nextVehicleStatus,
          currentBatterySoc: params.finalBattery,
          currentParkingSpaceId:
            params.nextVehicleParkingSpaceId !== undefined ? params.nextVehicleParkingSpaceId : null,
        },
      });

      if (params.parkingSpaceId) {
        await tx.parkingSpace.update({
          where: { id: params.parkingSpaceId },
          data: { status: params.nextParkingStatus },
        });
      }

      await tx.chargingPoint.update({
        where: { id: params.chargingPointId },
        data: { status: params.nextChargerStatus },
      });
    });
  }
}
