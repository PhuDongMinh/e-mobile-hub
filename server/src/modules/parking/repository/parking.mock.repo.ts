import { HubStatus, ParkingSpaceStatus, ReservationStatus, SpaceAllocationType } from '@e-mobile-hub/shared/domain/enum';
import state, { AppState } from '../../../state/memory/state.js';
import { Hub } from '../../hubs/hub.model.js';
import { User } from '../../users/user.model.js';
import { ParkingSpace, ParkingReservation } from '../parking.model.js';
import { IParkingRepository } from './parking.repo.js';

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
    return live.parkingSpaces.filter(
      (s) =>
        (s.hubId === resolvedId || s.hubId === hubId) &&
        s.status !== ParkingSpaceStatus.MAINTENANCE &&
        s.hasCharging !== true &&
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
      if (excludeBookingCode && r.bookingCode.toUpperCase() === excludeBookingCode.toUpperCase()) return false;
      if (!activeStatuses.includes(r.status)) return false;

      const rStart = new Date(r.startTime).getTime();
      const rEnd = new Date(r.endTime).getTime();
      const reqStart = startTime.getTime();
      const reqEnd = endTime.getTime();

      // Window intersection: rStart < reqEnd && reqStart < rEnd
      return rStart < reqEnd && reqStart < rEnd;
    });
  }

  async findReservationByCode(bookingCode: string): Promise<ParkingReservation | null> {
    const live = getLiveState();
    return live.parkingReservations.find((r) => r.bookingCode.toUpperCase() === bookingCode.toUpperCase()) || null;
  }

  async findReservationById(id: string): Promise<ParkingReservation | null> {
    const live = getLiveState();
    return live.parkingReservations.find((r) => r.id === id) || null;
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
    const slot = live.parkingSpaces.find((s) => s.id === spaceId);
    if (!slot) return null;
    slot.status = status;
    slot.updatedAt = new Date();
    return slot;
  }

  async findActiveOverlappingReservationsByHub(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ParkingReservation[]> {
    const live = getLiveState();
    const startMs = startTime.getTime();
    const endMs = endTime.getTime();

    return live.parkingReservations.filter((r) => {
      if (r.hubId !== hubId) return false;
      if (excludeBookingCode && r.bookingCode.toUpperCase() === excludeBookingCode.toUpperCase()) return false;
      if (r.status !== ReservationStatus.CONFIRMED && r.status !== ReservationStatus.CHECKED_IN) return false;
      if (r.cancelledAt) return false;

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
      if (r.checkInAt || r.cancelledAt) return false;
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
}

export const parkingMockRepository = new ParkingMockRepository();
