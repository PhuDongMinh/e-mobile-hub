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
import prisma from '../../../core/database/prisma.js';
import { Hub } from '../../hubs/hub.model.js';
import { User } from '../../users/user.model.js';
import {
  ParkingReservation,
  ParkingSession,
  ParkingSpace,
} from '../parking.model.js';
import {
  IParkingRepository,
  ListParkingReservationsFilter,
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

  async findParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]> {
    const rows = await prisma.parkingSpace.findMany({
      where: { hubId },
      orderBy: { slotNumber: 'asc' },
    });
    return rows.map(toParkingSpaceModel);
  }

  async findEligibleParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]> {
    const rows = await prisma.parkingSpace.findMany({
      where: {
        hubId,
        status: { not: ParkingSpaceStatus.MAINTENANCE },
        chargingPoint: { is: null },
        allocationType: {
          in: [SpaceAllocationType.PRIVATE_ONLY, SpaceAllocationType.FLEXIBLE],
        },
      },
      orderBy: { slotNumber: 'asc' },
    });
    return rows.map(toParkingSpaceModel);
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
  ): Promise<ParkingReservation[]> {
    const rows = await prisma.parkingReservation.findMany({
      where: {
        ...(filter?.userId !== undefined ? { userId: filter.userId } : {}),
        ...(filter?.hubId !== undefined ? { hubId: filter.hubId } : {}),
        ...(filter?.status !== undefined ? { status: filter.status } : {}),
        ...(filter?.origin !== undefined ? { origin: filter.origin } : {}),
      },
      orderBy: { startTime: 'desc' },
    });
    return rows.map(toParkingReservationModel);
  }

  async createReservation(reservation: ParkingReservation): Promise<ParkingReservation> {
    const created = await prisma.parkingReservation.create({
      data: {
        id: reservation.id,
        bookingCode: reservation.bookingCode ?? null,
        userId: reservation.userId,
        hubId: reservation.hubId,
        parkingSpaceId: reservation.parkingSpaceId,
        vehicleCategory: reservation.vehicleCategory,
        status: reservation.status,
        chargingRequested: reservation.chargingRequested ?? false,
        origin: reservation.origin ?? ParkingReservationOrigin.DIRECT_PARKING,
        startTime: reservation.startTime,
        endTime: reservation.endTime,
        cancelledAt: reservation.cancelledAt ?? null,
        timezoneOffset: reservation.timezoneOffset ?? null,
      },
    });
    return toParkingReservationModel(created);
  }

  async updateReservation(
    id: string,
    updates: Partial<ParkingReservation>
  ): Promise<ParkingReservation | null> {
    const existing = await prisma.parkingReservation.findUnique({ where: { id } });
    if (!existing) return null;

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

  async findActiveOverlappingReservationsByHub(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ParkingReservation[]> {
    const rows = await prisma.parkingReservation.findMany({
      where: {
        hubId,
        status: { in: ACTIVE_RESERVATION_STATUSES },
        chargingRequested: false,
        parkingSpace: {
          chargingPoint: { is: null },
        },
        startTime: { lt: endTime },
        endTime: { gt: startTime },
        ...buildExcludeFilter(excludeBookingCode),
      },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toParkingReservationModel);
  }

  async getUserNoShowInfo(
    userId: string,
    since: Date
  ): Promise<{ count: number; latestExpiredAt?: Date | undefined }> {
    const [expiredParking, expiredCharging] = await Promise.all([
      prisma.parkingReservation.findMany({
        where: {
          userId,
          status: ReservationStatus.EXPIRED,
          updatedAt: { gte: since },
        },
        select: { updatedAt: true },
      }),
      prisma.chargingReservation.findMany({
        where: {
          userId,
          status: ReservationStatus.EXPIRED,
          updatedAt: { gte: since },
        },
        select: { updatedAt: true },
      }),
    ]);

    const all = [...expiredParking, ...expiredCharging];
    let latestMs = 0;
    for (const row of all) {
      const ms = row.updatedAt.getTime();
      if (ms > latestMs) latestMs = ms;
    }

    return {
      count: all.length,
      latestExpiredAt: latestMs > 0 ? new Date(latestMs) : undefined,
    };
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
    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) return false;

    await prisma.user.update({
      where: { id: userId },
      data: { blockedUntil },
    });
    return true;
  }

  async findSessionByReservationId(parkingReservationId: string): Promise<ParkingSession | null> {
    const row = await prisma.parkingSession.findUnique({
      where: { parkingReservationId },
    });
    return row ? toParkingSessionModel(row) : null;
  }

  async createSession(session: ParkingSession): Promise<ParkingSession> {
    const created = await prisma.parkingSession.create({
      data: {
        id: session.id,
        parkingReservationId: session.parkingReservationId,
        checkInAt: session.checkInAt,
        checkOutAt: session.checkOutAt ?? null,
        status: session.status,
      },
    });
    return toParkingSessionModel(created);
  }

  async updateSession(
    id: string,
    updates: Partial<ParkingSession>
  ): Promise<ParkingSession | null> {
    const existing = await prisma.parkingSession.findUnique({ where: { id } });
    if (!existing) return null;

    const updated = await prisma.parkingSession.update({
      where: { id },
      data: {
        ...(updates.checkInAt !== undefined ? { checkInAt: updates.checkInAt } : {}),
        ...(updates.checkOutAt !== undefined ? { checkOutAt: updates.checkOutAt } : {}),
        ...(updates.status !== undefined ? { status: updates.status } : {}),
      },
    });
    return toParkingSessionModel(updated);
  }
}
