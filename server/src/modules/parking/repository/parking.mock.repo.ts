import {
  ChargingPointStatus,
  ParkingReservationOrigin,
  ParkingSessionStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  SpaceAllocationType,
} from '@e-mobile-hub/shared/domain/enum';
import { ChargingErrorCode, ParkingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { BadRequestError, ConflictError } from '../../../core/errors/app.error.js';
import { addMinutes, isAfter, isBefore } from '../../../core/utils/time.util.js';
import state, { AppState } from '../../../state/memory/state.js';
import { Hub } from '../../hubs/hub.model.js';
import { User } from '../../users/user.model.js';
import { ParkingSpace, ParkingReservation, ParkingSession } from '../parking.model.js';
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

  async listAllSpaces(hubId?: string): Promise<ParkingSpace[]> {
    const live = getLiveState();
    const resolvedId = hubId ? normalizeHubId(hubId) : undefined;
    return (live.parkingSpaces || []).filter(
      (s) => !hubId || s.hubId === resolvedId || s.hubId === hubId
    );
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

  async countEligibleParkingSpacesByHubId(hubId: string): Promise<number> {
    return (await this.findEligibleParkingSpacesByHubId(hubId)).length;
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

  async findConflictingSpaceIdsForHub(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<Set<string>> {
    const live = getLiveState();
    const resolvedId = normalizeHubId(hubId);
    const activeStatuses = [
      ReservationStatus.PENDING,
      ReservationStatus.CONFIRMED,
      ReservationStatus.CHECKED_IN,
    ];
    const reqStart = startTime.getTime();
    const reqEnd = endTime.getTime();
    const busy = new Set<string>();

    for (const r of live.parkingReservations || []) {
      if (r.hubId !== resolvedId && r.hubId !== hubId) continue;
      const code = r.bookingCode ?? r.id;
      if (excludeBookingCode && code.toUpperCase() === excludeBookingCode.toUpperCase()) continue;
      if (!activeStatuses.includes(r.status)) continue;
      const rStart = new Date(r.startTime).getTime();
      const rEnd = new Date(r.endTime).getTime();
      if (rStart < reqEnd && reqStart < rEnd) {
        busy.add(r.parkingSpaceId);
      }
    }
    return busy;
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

  async listReservations(
    filter?: ListParkingReservationsFilter
  ): Promise<ListParkingReservationsResult> {
    const live = getLiveState();
    const filtered = (live.parkingReservations || [])
      .filter((r) => {
        if (filter?.userId && r.userId !== filter.userId) return false;
        if (filter?.hubId && r.hubId !== filter.hubId) return false;
        if (filter?.statuses && filter.statuses.length > 0) {
          if (!filter.statuses.includes(r.status)) return false;
        } else if (filter?.status && r.status !== filter.status) {
          return false;
        }
        const origin = r.origin ?? ParkingReservationOrigin.DIRECT_PARKING;
        if (filter?.origin && origin !== filter.origin) return false;
        return true;
      })
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());

    const total = filtered.length;
    const isPaginated = filter?.page !== undefined && filter?.limit !== undefined;
    const sliced = isPaginated
      ? filtered.slice((filter.page! - 1) * filter.limit!, filter.page! * filter.limit!)
      : filtered;

    const activeStatuses = [
      ReservationStatus.PENDING,
      ReservationStatus.CONFIRMED,
      ReservationStatus.CHECKED_IN,
    ];

    const items: ParkingReservationRecord[] = sliced.map((r) => {
      const hub = (live.hubs || []).find((h) => h.id === r.hubId) ?? null;
      const parkingSpace = (live.parkingSpaces || []).find((s) => s.id === r.parkingSpaceId) ?? null;
      const session =
        (live.parkingSessions || []).find((s) => s.parkingReservationId === r.id) ?? null;
      const activeCh = (live.chargingReservations || []).find(
        (c) => c.parkingReservationId === r.id && activeStatuses.includes(c.status)
      );
      return {
        ...r,
        hub,
        parkingSpace,
        session,
        activeChargingBookingCode: activeCh ? (activeCh.bookingCode ?? activeCh.id) : null,
      };
    });

    return { items, total };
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

  async countActiveOverlappingPlainReservations(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<number> {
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
    }).length;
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

  private async releaseHardwareMock(
    spaceId: string,
    now: Date,
    arriveGraceMinutes: number
  ): Promise<void> {
    const space = await this.findParkingSpaceById(spaceId);
    if (!space || space.status === ParkingSpaceStatus.MAINTENANCE) return;
    const upcoming = await this.findUpcomingConfirmedReservationsBySlotId(spaceId, now);
    const hasImmediateHold = upcoming.some((nextRes) => {
      const nextStart = new Date(nextRes.startTime);
      const nextArriveBy = addMinutes(nextStart, arriveGraceMinutes);
      return !isBefore(now, nextStart) && !isAfter(now, nextArriveBy);
    });
    await this.updateParkingSpaceStatus(
      spaceId,
      hasImmediateHold ? ParkingSpaceStatus.RESERVED : ParkingSpaceStatus.AVAILABLE
    );
    const live = getLiveState();
    const charger = (live.chargingPoints || []).find((c) => c.parkingSpaceId === spaceId);
    if (
      charger &&
      charger.status !== ChargingPointStatus.FAULTED &&
      charger.status !== ChargingPointStatus.MAINTENANCE &&
      charger.status !== ChargingPointStatus.OFFLINE
    ) {
      charger.status = hasImmediateHold
        ? ChargingPointStatus.RESERVED
        : ChargingPointStatus.AVAILABLE;
    }
  }

  async createPlainReservationTx(
    params: CreatePlainReservationTxParams
  ): Promise<ParkingReservation> {
    const live = getLiveState();
    const r = params.reservation;
    const conflicts = await this.findConflictingReservations(
      r.parkingSpaceId,
      r.startTime,
      r.endTime
    );
    if (conflicts.length > 0) {
      throw new ConflictError(
        'Selected parking space was just booked for this time window',
        ParkingErrorCode.PARKING_SCHEDULE_CONFLICT
      );
    }
    const count = await this.countActiveOverlappingPlainReservations(
      r.hubId,
      r.startTime,
      r.endTime
    );
    if (count >= params.maxAdvanceQuota) {
      throw new ConflictError(
        `Advance booking quota reached (${count}/${params.maxAdvanceQuota})`,
        ParkingErrorCode.PARKING_ADVANCE_QUOTA_EXCEEDED
      );
    }
    live.parkingReservations.push(r);
    if (params.markSpaceReserved) {
      const space = await this.findParkingSpaceById(r.parkingSpaceId);
      if (space && space.status === ParkingSpaceStatus.AVAILABLE) {
        await this.updateParkingSpaceStatus(r.parkingSpaceId, ParkingSpaceStatus.RESERVED);
      }
    }
    return r;
  }

  async checkInParkingTx(params: CheckInParkingTxParams): Promise<ParkingReservation> {
    const live = getLiveState();
    const existing = live.parkingReservations.find((r) => r.id === params.reservationId);
    if (!existing || existing.status !== ReservationStatus.CONFIRMED) {
      throw new BadRequestError(
        'Reservation can no longer be checked in',
        ParkingErrorCode.PARKING_CANNOT_CHECKIN
      );
    }
    const updated = await this.updateReservation(params.reservationId, {
      status: ReservationStatus.CHECKED_IN,
    });
    if (!live.parkingSessions) live.parkingSessions = [];
    live.parkingSessions.push(params.session);
    await this.updateParkingSpaceStatus(params.parkingSpaceId, ParkingSpaceStatus.OCCUPIED);
    const charger = (live.chargingPoints || []).find(
      (c) => c.parkingSpaceId === params.parkingSpaceId
    );
    if (
      charger &&
      charger.status !== ChargingPointStatus.FAULTED &&
      charger.status !== ChargingPointStatus.MAINTENANCE &&
      charger.status !== ChargingPointStatus.OFFLINE &&
      charger.status !== ChargingPointStatus.CHARGING
    ) {
      charger.status = ChargingPointStatus.OCCUPIED;
    }
    return updated!;
  }

  async cancelOrEndParkingTx(params: CancelOrEndParkingTxParams): Promise<void> {
    const live = getLiveState();
    const activeStatuses = [
      ReservationStatus.PENDING,
      ReservationStatus.CONFIRMED,
      ReservationStatus.CHECKED_IN,
    ];
    const linkedCharging = (live.chargingReservations || []).filter(
      (c) =>
        c.parkingReservationId === params.reservationId && activeStatuses.includes(c.status)
    );
    if (
      linkedCharging.some((c) => c.status === ReservationStatus.CHECKED_IN) ||
      (params.targetStatus === ReservationStatus.COMPLETED && linkedCharging.length > 0)
    ) {
      throw new ConflictError(
        'Cannot end parking while an associated charging reservation or session is still active. Please cancel or stop charging first.',
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }
    const existing = live.parkingReservations.find((r) => r.id === params.reservationId);
    if (!existing || existing.status !== params.expectedStatus) {
      throw new BadRequestError(
        'Reservation state changed before transition',
        params.targetStatus === ReservationStatus.CANCELLED
          ? ParkingErrorCode.PARKING_CANNOT_CANCEL
          : ParkingErrorCode.PARKING_CANNOT_CHECKIN
      );
    }
    for (const hold of linkedCharging) {
      hold.status = ReservationStatus.CANCELLED;
      hold.cancelledAt = params.now;
      const charger = (live.chargingPoints || []).find((c) => c.id === hold.chargingPointId);
      if (
        charger &&
        charger.status !== ChargingPointStatus.FAULTED &&
        charger.status !== ChargingPointStatus.MAINTENANCE &&
        charger.status !== ChargingPointStatus.OFFLINE
      ) {
        charger.status = ChargingPointStatus.AVAILABLE;
      }
      if (charger?.parkingSpaceId && charger.parkingSpaceId !== params.parkingSpaceId) {
        await this.releaseHardwareMock(
          charger.parkingSpaceId,
          params.now,
          params.arriveGraceMinutes
        );
      }
    }
    await this.updateReservation(params.reservationId, {
      status: params.targetStatus,
      chargingRequested: false,
      ...(params.cancelledAt !== undefined ? { cancelledAt: params.cancelledAt } : {}),
    });
    if (params.parkingSessionId) {
      await this.updateSession(params.parkingSessionId, {
        checkOutAt: params.checkOutAt ?? params.now,
        status: ParkingSessionStatus.COMPLETED,
      });
    }
    await this.releaseHardwareMock(
      params.parkingSpaceId,
      params.now,
      params.arriveGraceMinutes
    );
  }

  async sweepExpiredParkingReservationTx(
    params: SweepExpiredParkingTxParams
  ): Promise<{ swept: boolean }> {
    const live = getLiveState();
    const res = live.parkingReservations.find((r) => r.id === params.reservationId);
    if (!res || res.status !== ReservationStatus.CONFIRMED || res.cancelledAt) {
      return { swept: false };
    }
    for (const c of live.chargingReservations || []) {
      if (
        c.parkingReservationId === params.reservationId &&
        (c.status === ReservationStatus.PENDING || c.status === ReservationStatus.CONFIRMED)
      ) {
        c.status = ReservationStatus.EXPIRED;
      }
    }
    await this.updateReservation(params.reservationId, {
      status: ReservationStatus.EXPIRED,
      chargingRequested: false,
    });
    await this.releaseHardwareMock(
      params.parkingSpaceId,
      params.now,
      params.arriveGraceMinutes
    );
    const { count } = await this.getUserNoShowInfo(params.userId, params.noShowSince);
    if (count >= params.maxNoShowsAllowed) {
      await this.updateUserBlockedUntil(params.userId, params.penaltyEnd);
    }
    return { swept: true };
  }

  async reallocateFaultedReservationTx(
    params: ReallocateFaultedReservationTxParams
  ): Promise<void> {
    const live = getLiveState();
    if (params.activeChargingId) {
      const ch = (live.chargingReservations || []).find((c) => c.id === params.activeChargingId);
      if (ch) {
        ch.status = ReservationStatus.CANCELLED;
        ch.cancelledAt = params.now;
      }
    }
    await this.updateReservation(params.parkingReservationId, {
      ...(params.newParkingSpaceId !== undefined
        ? { parkingSpaceId: params.newParkingSpaceId }
        : {}),
      ...(params.cancelReservation
        ? { status: ReservationStatus.CANCELLED, cancelledAt: params.now }
        : {}),
      ...(params.clearChargingRequested ? { chargingRequested: false } : {}),
    });
    if (params.markNewSpaceReserved && params.newParkingSpaceId) {
      await this.updateParkingSpaceStatus(params.newParkingSpaceId, ParkingSpaceStatus.RESERVED);
    }
  }
}

export const parkingMockRepository = new ParkingMockRepository();
export default parkingMockRepository;
