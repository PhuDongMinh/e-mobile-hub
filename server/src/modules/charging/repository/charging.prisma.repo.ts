import {
  ChargingPoint as PrismaChargingPoint,
  ChargingReservation as PrismaChargingReservation,
  ChargingSession as PrismaChargingSession,
  Hub as PrismaHub,
  ParkingReservation as PrismaParkingReservation,
  ParkingSpace as PrismaParkingSpace,
  Prisma,
  Vehicle as PrismaVehicle,
} from '../../../generated/prisma/index.js';
import {
  ChargingPointStatus,
  ChargingSessionStatus,
  HubStatus,
  ParkingReservationOrigin,
  ParkingSessionStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  SpaceAllocationType,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { ChargingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import prisma from '../../../core/database/prisma.js';
import { ConflictError } from '../../../core/errors/app.error.js';
import { Hub } from '../../hubs/hub.model.js';
import { ParkingReservation, ParkingSpace } from '../../parking/parking.model.js';
import { Vehicle } from '../../vehicles/vehicle.model.js';
import {
  ChargingPoint,
  ChargingReservation,
  ChargingSession,
} from '../charging.model.js';
import {
  ActiveChargingContextQuery,
  CancelOrExpireChargingParams,
  CreateBundledChargingParams,
  IChargingRepository,
  ListChargingReservationsFilter,
  PlugInCombinedParams,
  RescheduleCombinedParams,
  StopCombinedParams,
} from './charging.repo.js';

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

function toChargingPointModel(row: PrismaChargingPoint): ChargingPoint {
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

function toChargingReservationModel(row: PrismaChargingReservation): ChargingReservation {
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
    leaveBy: row.leaveBy ?? null,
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

function toChargingSessionModel(row: PrismaChargingSession): ChargingSession {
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

export class ChargingPrismaRepository implements IChargingRepository {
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
    const existing = await this.findChargerById(chargerId);
    if (!existing) return null;

    const updated = await prisma.chargingPoint.update({
      where: { id: existing.id },
      data: { status },
    });
    return toChargingPointModel(updated);
  }

  async listAllChargers(): Promise<ChargingPoint[]> {
    const rows = await prisma.chargingPoint.findMany({
      orderBy: [{ hubId: 'asc' }, { code: 'asc' }],
    });
    return rows.map(toChargingPointModel);
  }

  async findParkingSpaceById(spaceId: string): Promise<ParkingSpace | null> {
    const row = await prisma.parkingSpace.findUnique({ where: { id: spaceId } });
    return row ? toParkingSpaceModel(row) : null;
  }

  async updateParkingSpaceStatus(
    spaceId: string,
    status: ParkingSpaceStatus
  ): Promise<ParkingSpace | null> {
    const existing = await prisma.parkingSpace.findUnique({ where: { id: spaceId } });
    if (!existing) return null;

    const updated = await prisma.parkingSpace.update({
      where: { id: spaceId },
      data: { status },
    });
    return toParkingSpaceModel(updated);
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
    excludeBookingCode?: string
  ): Promise<ChargingReservation[]> {
    const rows = await prisma.chargingReservation.findMany({
      where: {
        chargingPointId,
        OR: [
          { status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN] } },
          { status: ReservationStatus.PENDING, source: { not: 'HUB_VEHICLE' } },
        ],
        startTime: { lt: endTime },
        endTime: { gt: startTime },
        ...buildExcludeChargingFilter(excludeBookingCode),
      },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toChargingReservationModel);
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

  async findActiveReservations(): Promise<ChargingReservation[]> {
    const rows = await prisma.chargingReservation.findMany({
      where: {
        status: { in: ACTIVE_CHARGING_RESERVATION_STATUSES },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toChargingReservationModel);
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

  async createReservation(
    reservation: ChargingReservation
  ): Promise<ChargingReservation> {
    const created = await prisma.chargingReservation.create({
      data: {
        id: reservation.id,
        bookingCode: reservation.bookingCode ?? null,
        userId: reservation.userId ?? null,
        vehicleId: reservation.vehicleId ?? null,
        parkingReservationId: reservation.parkingReservationId ?? null,
        hubId: reservation.hubId,
        chargingPointId: reservation.chargingPointId,
        appliedPolicyId: reservation.appliedPolicyId ?? null,
        source: String(reservation.source ?? 'MY_EV'),
        vehicleLabel: reservation.vehicleLabel ?? null,
        port: reservation.port ?? null,
        batteryStart: reservation.batteryStart ?? null,
        targetBattery: reservation.targetBattery ?? null,
        leaveBy: reservation.leaveBy ?? null,
        allocatedPowerKw: reservation.allocatedPowerKw,
        status: reservation.status,
        startTime: reservation.startTime,
        endTime: reservation.endTime,
        cancelledAt: reservation.cancelledAt ?? null,
        timezoneOffset: reservation.timezoneOffset ?? null,
      },
    });
    return toChargingReservationModel(created);
  }

  async updateReservation(
    id: string,
    updates: Partial<ChargingReservation>
  ): Promise<ChargingReservation | null> {
    const existing = await prisma.chargingReservation.findUnique({ where: { id } });
    if (!existing) return null;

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
  }

  async listReservations(
    filter?: ListChargingReservationsFilter
  ): Promise<ChargingReservation[]> {
    const rows = await prisma.chargingReservation.findMany({
      where: {
        ...(filter?.userId !== undefined ? { userId: filter.userId } : {}),
        ...(filter?.hubId !== undefined ? { hubId: filter.hubId } : {}),
        ...(filter?.status !== undefined ? { status: filter.status } : {}),
        ...(filter?.source !== undefined ? { source: filter.source } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toChargingReservationModel);
  }

  async findSessionByReservationId(
    chargingReservationId: string
  ): Promise<ChargingSession | null> {
    const row = await prisma.chargingSession.findUnique({
      where: { chargingReservationId },
    });
    return row ? toChargingSessionModel(row) : null;
  }

  async findSessionById(sessionId: string): Promise<ChargingSession | null> {
    const row = await prisma.chargingSession.findUnique({
      where: { id: sessionId },
    });
    return row ? toChargingSessionModel(row) : null;
  }

  async createSession(session: ChargingSession): Promise<ChargingSession> {
    const created = await prisma.chargingSession.create({
      data: {
        id: session.id,
        chargingReservationId: session.chargingReservationId,
        startedAt: session.startedAt,
        endedAt: session.endedAt ?? null,
        currentBattery: session.currentBattery ?? null,
        finalBattery: session.finalBattery ?? null,
        totalEnergyKwh: session.totalEnergyKwh,
        status: session.status,
      },
    });
    return toChargingSessionModel(created);
  }

  async updateSession(
    id: string,
    updates: Partial<ChargingSession>
  ): Promise<ChargingSession | null> {
    const existing = await prisma.chargingSession.findUnique({ where: { id } });
    if (!existing) return null;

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

        const existingParkingConflict = await tx.parkingReservation.findFirst({
          where: {
            parkingSpaceId,
            status: { in: ACTIVE_CHARGING_RESERVATION_STATUSES },
            startTime: { lt: pEnd },
            endTime: { gt: pStart },
            ...(attachToExistingParkingReservationId
              ? { NOT: { id: attachToExistingParkingReservationId } }
              : {}),
          },
        });
        if (existingParkingConflict) {
          throw new ConflictError(
            'Selected charging bay already has an overlapping parking reservation in this time window.',
            ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
          );
        }

        const existingChargingConflict = await tx.chargingReservation.findFirst({
          where: {
            chargingPointId,
            status: { in: ACTIVE_CHARGING_RESERVATION_STATUSES },
            startTime: { lt: chargingReservation.endTime },
            endTime: { gt: chargingReservation.startTime },
          },
        });
        if (existingChargingConflict) {
          throw new ConflictError(
            'Selected charger is already reserved in this time window.',
            ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
          );
        }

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
            leaveBy: chargingReservation.leaveBy ?? null,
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

  async updateVehicle(
    vehicleId: string,
    updates: Partial<Vehicle>
  ): Promise<Vehicle | null> {
    const existing = await this.findVehicleById(vehicleId);
    if (!existing) return null;

    const updated = await prisma.vehicle.update({
      where: { id: existing.id },
      data: {
        ...(updates.currentHubId !== undefined ? { currentHubId: updates.currentHubId } : {}),
        ...(updates.currentParkingSpaceId !== undefined
          ? { currentParkingSpaceId: updates.currentParkingSpaceId }
          : {}),
        ...(updates.status !== undefined ? { status: updates.status } : {}),
        ...(updates.currentBatterySoc !== undefined
          ? { currentBatterySoc: updates.currentBatterySoc }
          : {}),
      },
    });
    return toVehicleModel(updated);
  }

  async countActiveChargingSessions(hubId?: string): Promise<number> {
    return prisma.chargingSession.count({
      where: {
        status: ChargingSessionStatus.CHARGING,
        ...(hubId ? { reservation: { hubId } } : {}),
      },
    });
  }

  async createFleetRequestTx(params: {
    reservation: ChargingReservation;
    vehicleId: string;
    batterySoc: number;
    hubId: string;
  }): Promise<ChargingReservation> {
    return prisma.$transaction(async (tx) => {
      await tx.vehicle.update({
        where: { id: params.vehicleId },
        data: {
          status: VehicleStatus.UNAVAILABLE,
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
          leaveBy: r.leaveBy ?? null,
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
    newChargingSession: ChargingSession;
  }): Promise<ChargingSession> {
    return prisma.$transaction(async (tx) => {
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

      await tx.vehicle.update({
        where: { id: params.vehicleId },
        data: {
          status: VehicleStatus.CHARGING,
          ...(params.parkingSpaceId !== undefined
            ? { currentParkingSpaceId: params.parkingSpaceId }
            : {}),
        },
      });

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
