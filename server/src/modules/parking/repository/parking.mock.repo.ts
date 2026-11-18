import {
  ChargingPointStatus,
  ParkingReservationOrigin,
  ParkingSpaceStatus,
  ReservationStatus,
  SpaceAllocationType,
} from '@e-mobile-hub/shared/domain/enum';
import state, { AppState } from '../../../state/memory/state.js';
import { Hub } from '../../hubs/hub.model.js';
import { User } from '../../users/user.model.js';
import { ParkingSpace, ParkingReservation, ParkingSession } from '../parking.model.js';
import { IParkingRepository, ListParkingReservationsFilter } from './parking.repo.js';

function getLiveState(): AppState {
  if (typeof globalThis !== 'undefined' && (globalThis as any).__EMH_STATE__) {
    return (globalThis as any).__EMH_STATE__;
  }
  return state;
}

const HUB_ID_ALIASES: Record<string, string> = {
  hub_001: 'hub-1',
  hub_002: 'hub-2',
  hub_003: 'hub-3',
  HUB_CAMPUS_CORE: 'hub-1',
  HUB_DORM_B: 'hub-2',
  HUB_METRO_STATION: 'hub-3',
  '00000001-0000-4000-8000-000000000001': 'hub-1',
  '00000001-0000-4000-8000-000000000002': 'hub-2',
  '00000001-0000-4000-8000-000000000003': 'hub-3',
};

function normalizeHubId(id: string): string {
  return HUB_ID_ALIASES[id] || id;
}

export class ParkingMockRepository implements IParkingRepository {
  async findHubById(hubId: string): Promise<Hub | null> {
    const live = getLiveState();
    const resolvedId = normalizeHubId(hubId);
    return live.hubs.find((h) => h.id === resolvedId || h.id === hubId) || null;
  }

  async listHubs(): Promise<Hub[]> {
    const live = getLiveState();
    return live.hubs || [];
  }

  async findParkingSpaceById(spaceId: string): Promise<ParkingSpace | null> {
    const live = getLiveState();
    return live.parkingSpaces.find((s) => s.id === spaceId || s.id.toLowerCase() === spaceId.toLowerCase()) || null;
  }

  async findParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]> {
    const live = getLiveState();
    const resolvedId = normalizeHubId(hubId);
    return live.parkingSpaces.filter((s) => s.hubId === resolvedId || s.hubId === hubId);
  }

  async findEligibleParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]> {
    const live = getLiveState();
    const resolvedId = normalizeHubId(hubId);
    const chargerSpaceIds = new Set(
      (live.chargingPoints || [])
        .map((c) => c.parkingSpaceId)
        .filter((id): id is string => Boolean(id))
    );
    return live.parkingSpaces.filter(
      (s) =>
        (s.hubId === resolvedId || s.hubId === hubId) &&
        s.status !== ParkingSpaceStatus.MAINTENANCE &&
        !chargerSpaceIds.has(s.id) &&
        (s.allocationType === SpaceAllocationType.PRIVATE_ONLY || s.allocationType === SpaceAllocationType.FLEXIBLE)
    );
  }

  async findChargingEligibleSpacesByHubId(hubId: string): Promise<ParkingSpace[]> {
    const live = getLiveState();
    const resolvedId = normalizeHubId(hubId);
    const usableSpaceIds = new Set(
      (live.chargingPoints || [])
        .filter(
          (c) =>
            c.parkingSpaceId &&
            c.status !== ChargingPointStatus.FAULTED &&
            c.status !== ChargingPointStatus.MAINTENANCE &&
            c.status !== ChargingPointStatus.OFFLINE
        )
        .map((c) => c.parkingSpaceId as string)
    );
    return live.parkingSpaces.filter(
      (s) =>
        (s.hubId === resolvedId || s.hubId === hubId) &&
        s.status !== ParkingSpaceStatus.MAINTENANCE &&
        usableSpaceIds.has(s.id) &&
        (s.allocationType === SpaceAllocationType.PRIVATE_ONLY || s.allocationType === SpaceAllocationType.FLEXIBLE)
    );
  }

  async findConflictingReservations(
    slotId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ParkingReservation[]> {
    const live = getLiveState();
    const activeStatuses = [
      ReservationStatus.PENDING,
      ReservationStatus.CONFIRMED,
      ReservationStatus.CHECKED_IN,
    ];

    return live.parkingReservations.filter((r) => {
      if (r.parkingSpaceId !== slotId) return false;
      const code = r.bookingCode ?? r.id;
      if (excludeBookingCode && code.toUpperCase() === excludeBookingCode.toUpperCase()) return false;
      if (!activeStatuses.includes(r.status)) return false;

      const rStart = new Date(r.startTime).getTime();
      const rEnd = new Date(r.endTime).getTime();
      const reqStart = startTime.getTime();
      const reqEnd = endTime.getTime();

      return rStart < reqEnd && reqStart < rEnd;
    });
  }

  async findReservationByCode(bookingCode: string): Promise<ParkingReservation | null> {
    const live = getLiveState();
    const target = bookingCode.trim().toUpperCase();
    return (
      live.parkingReservations.find(
        (r) => (r.bookingCode && r.bookingCode.toUpperCase() === target) || r.id.toUpperCase() === target
      ) || null
    );
  }

  async findReservationById(id: string): Promise<ParkingReservation | null> {
    const live = getLiveState();
    return live.parkingReservations.find((r) => r.id === id) || null;
  }

  async listReservations(filter?: ListParkingReservationsFilter): Promise<ParkingReservation[]> {
    const live = getLiveState();
    return (live.parkingReservations || []).filter((r) => {
      if (filter?.userId && r.userId !== filter.userId) return false;
      if (filter?.hubId && r.hubId !== filter.hubId) return false;
      if (filter?.status && r.status !== filter.status) return false;
      const origin = r.origin ?? ParkingReservationOrigin.DIRECT_PARKING;
      if (filter?.origin && origin !== filter.origin) return false;
      return true;
    });
  }

  async createReservation(reservation: ParkingReservation): Promise<ParkingReservation> {
    const live = getLiveState();
    live.parkingReservations.push(reservation);
    return reservation;
  }

  async updateReservation(id: string, updates: Partial<ParkingReservation>): Promise<ParkingReservation | null> {
    const live = getLiveState();
    const index = live.parkingReservations.findIndex((r) => r.id === id);
    if (index === -1) return null;

    const existing = live.parkingReservations[index];
    if (!existing) return null;

    const updated: ParkingReservation = {
      ...existing,
      ...updates,
      updatedAt: new Date(),
    };
    live.parkingReservations[index] = updated;
    return updated;
  }

  async updateParkingSpaceStatus(spaceId: string, status: ParkingSpaceStatus): Promise<ParkingSpace | null> {
    const live = getLiveState();
    const space = live.parkingSpaces.find((s) => s.id === spaceId);
    if (!space) return null;

    space.status = status;
    space.updatedAt = new Date();
    return space;
  }

  async findActiveOverlappingReservationsByHub(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ParkingReservation[]> {
    const live = getLiveState();
    const resolvedId = normalizeHubId(hubId);
    const activeStatuses = [
      ReservationStatus.PENDING,
      ReservationStatus.CONFIRMED,
      ReservationStatus.CHECKED_IN,
    ];
    const chargerSpaceIds = new Set(
      (live.chargingPoints || [])
        .map((c) => c.parkingSpaceId)
        .filter((id): id is string => Boolean(id))
    );
    const startMs = startTime.getTime();
    const endMs = endTime.getTime();

    return live.parkingReservations.filter((r) => {
      if (r.hubId !== resolvedId && r.hubId !== hubId) return false;
      if (r.chargingRequested || chargerSpaceIds.has(r.parkingSpaceId)) return false;
      const code = r.bookingCode ?? r.id;
      if (excludeBookingCode && code.toUpperCase() === excludeBookingCode.toUpperCase()) return false;
      if (!activeStatuses.includes(r.status)) return false;

      const rStart = new Date(r.startTime).getTime();
      const rEnd = new Date(r.endTime).getTime();
      return rStart < endMs && rEnd > startMs;
    });
  }

  async getUserNoShowInfo(userId: string, since: Date): Promise<{ count: number; latestExpiredAt?: Date | undefined }> {
    const live = getLiveState();
    const sinceMs = since.getTime();
    let count = 0;
    let latestMs = 0;

    for (const r of live.parkingReservations || []) {
      if (r.userId === userId && r.status === ReservationStatus.EXPIRED) {
        const expiredTime = new Date(r.updatedAt || r.endTime).getTime();
        if (expiredTime >= sinceMs) {
          count++;
          if (expiredTime > latestMs) latestMs = expiredTime;
        }
      }
    }

    for (const c of live.chargingReservations || []) {
      if (c.userId === userId && c.status === ReservationStatus.EXPIRED) {
        const expiredTime = new Date(c.updatedAt || c.endTime).getTime();
        if (expiredTime >= sinceMs) {
          count++;
          if (expiredTime > latestMs) latestMs = expiredTime;
        }
      }
    }

    return {
      count,
      latestExpiredAt: latestMs > 0 ? new Date(latestMs) : undefined,
    };
  }

  async findExpiredReservations(graceCutoff: Date): Promise<ParkingReservation[]> {
    const live = getLiveState();
    const cutoffMs = graceCutoff.getTime();

    return live.parkingReservations.filter((r) => {
      if (r.status !== ReservationStatus.CONFIRMED) return false;
      if (r.cancelledAt) return false;
      const startMs = new Date(r.startTime).getTime();
      return startMs <= cutoffMs;
    });
  }

  async findUpcomingConfirmedReservationsBySlotId(slotId: string, now: Date): Promise<ParkingReservation[]> {
    const live = getLiveState();
    const nowMs = now.getTime();

    return live.parkingReservations.filter((r) => {
      if (r.parkingSpaceId !== slotId) return false;
      if (r.status !== ReservationStatus.CONFIRMED) return false;
      if (r.cancelledAt) return false;
      const endMs = new Date(r.endTime).getTime();
      return endMs > nowMs;
    });
  }

  async findUserById(userId: string): Promise<User | null> {
    const live = getLiveState();
    return live.users.find((u) => u.id === userId) || null;
  }

  async updateUserBlockedUntil(userId: string, blockedUntil: Date | null): Promise<boolean> {
    const live = getLiveState();
    const user = live.users.find((u) => u.id === userId);
    if (!user) return false;
    user.blockedUntil = blockedUntil;
    user.updatedAt = new Date();
    return true;
  }

  async findSessionByReservationId(parkingReservationId: string): Promise<ParkingSession | null> {
    const live = getLiveState();
    return (live.parkingSessions || []).find((s) => s.parkingReservationId === parkingReservationId) || null;
  }

  async createSession(session: ParkingSession): Promise<ParkingSession> {
    const live = getLiveState();
    if (!live.parkingSessions) {
      live.parkingSessions = [];
    }
    live.parkingSessions.push(session);
    return session;
  }

  async updateSession(id: string, updates: Partial<ParkingSession>): Promise<ParkingSession | null> {
    const live = getLiveState();
    if (!live.parkingSessions) return null;
    const index = live.parkingSessions.findIndex((s) => s.id === id);
    if (index === -1) return null;
    const existing = live.parkingSessions[index];
    if (!existing) return null;

    const updated: ParkingSession = {
      ...existing,
      ...updates,
      updatedAt: new Date(),
    };
    live.parkingSessions[index] = updated;
    return updated;
  }
}

export const parkingMockRepository = new ParkingMockRepository();
export default parkingMockRepository;
