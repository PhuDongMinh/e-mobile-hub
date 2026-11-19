import {
  ChargingPointStatus,
  ChargingSessionStatus,
  ParkingReservationOrigin,
  ParkingSessionStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import state, { AppState } from '../../../state/memory/state.js';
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
  ActiveFleetChargingRecord,
  CancelOrExpireChargingParams,
  ChargingReservationRecord,
  CreateBundledChargingParams,
  ExpiredMyEvHoldRecord,
  IChargingRepository,
  ListChargingReservationsFilter,
  ListChargingReservationsResult,
  PlugInCombinedParams,
  RescheduleCombinedParams,
  StopCombinedParams,
} from './charging.repo.js';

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

const ACTIVE_CHARGING_RESERVATION_STATUSES: ReservationStatus[] = [
  ReservationStatus.PENDING,
  ReservationStatus.CONFIRMED,
  ReservationStatus.CHECKED_IN,
];

export class ChargingMockRepository implements IChargingRepository {
  async listAllChargers(hubId?: string): Promise<ChargingPoint[]> {
    const live = getLiveState();
    const resolvedId = hubId ? normalizeHubId(hubId) : undefined;
    return (live.chargingPoints || []).filter(
      (c) => !hubId || c.hubId === resolvedId || c.hubId === hubId
    );
  }

  async listChargersByHub(hubId: string): Promise<ChargingPoint[]> {
    const live = getLiveState();
    const resolvedId = normalizeHubId(hubId);
    return (live.chargingPoints || []).filter(
      (c) => c.hubId === resolvedId || c.hubId === hubId
    );
  }

  async findChargerById(chargerId: string): Promise<ChargingPoint | null> {
    const live = getLiveState();
    return (
      (live.chargingPoints || []).find(
        (c) => c.id === chargerId || c.code === chargerId
      ) || null
    );
  }

  async findChargerByParkingSpaceId(parkingSpaceId: string): Promise<ChargingPoint | null> {
    const live = getLiveState();
    return (
      (live.chargingPoints || []).find((c) => c.parkingSpaceId === parkingSpaceId) || null
    );
  }

  async updateChargerStatus(
    chargerId: string,
    status: ChargingPointStatus
  ): Promise<ChargingPoint | null> {
    const live = getLiveState();
    const charger = (live.chargingPoints || []).find(
      (c) => c.id === chargerId || c.code === chargerId
    );
    if (!charger) return null;
    charger.status = status;
    charger.updatedAt = new Date();
    return charger;
  }

  async findParkingSpaceById(spaceId: string): Promise<ParkingSpace | null> {
    const live = getLiveState();
    return (live.parkingSpaces || []).find((s) => s.id === spaceId) || null;
  }

  async updateParkingSpaceStatus(
    spaceId: string,
    status: ParkingSpaceStatus
  ): Promise<ParkingSpace | null> {
    const live = getLiveState();
    const space = (live.parkingSpaces || []).find((s) => s.id === spaceId);
    if (!space) return null;
    space.status = status;
    space.updatedAt = new Date();
    return space;
  }

  async findHubById(hubId: string): Promise<Hub | null> {
    const live = getLiveState();
    const resolvedId = normalizeHubId(hubId);
    return live.hubs.find((h) => h.id === resolvedId || h.id === hubId) || null;
  }

  async listHubs(): Promise<Hub[]> {
    const live = getLiveState();
    return live.hubs || [];
  }

  async findOverlappingReservationsForCharger(
    chargingPointId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ChargingReservation[]> {
    const live = getLiveState();
    const reqStart = startTime.getTime();
    const reqEnd = endTime.getTime();

    return (live.chargingReservations || []).filter((r) => {
      if (r.chargingPointId !== chargingPointId) return false;
      const code = r.bookingCode ?? r.id;
      if (excludeBookingCode && code.toUpperCase() === excludeBookingCode.toUpperCase()) return false;
      if (!ACTIVE_CHARGING_RESERVATION_STATUSES.includes(r.status)) return false;
      if (r.status === ReservationStatus.PENDING && r.source === 'HUB_VEHICLE') return false;
      const rStart = new Date(r.startTime).getTime();
      const rEnd = new Date(r.endTime).getTime();
      return rStart < reqEnd && rEnd > reqStart;
    });
  }

  async findConflictingChargerIdsForHub(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<Set<string>> {
    const live = getLiveState();
    const resolvedId = normalizeHubId(hubId);
    const reqStart = startTime.getTime();
    const reqEnd = endTime.getTime();
    const busy = new Set<string>();

    for (const r of live.chargingReservations || []) {
      if (r.hubId !== resolvedId && r.hubId !== hubId) continue;
      const code = r.bookingCode ?? r.id;
      if (excludeBookingCode && code.toUpperCase() === excludeBookingCode.toUpperCase()) continue;
      if (!ACTIVE_CHARGING_RESERVATION_STATUSES.includes(r.status)) continue;
      if (r.status === ReservationStatus.PENDING && r.source === 'HUB_VEHICLE') continue;
      const rStart = new Date(r.startTime).getTime();
      const rEnd = new Date(r.endTime).getTime();
      if (rStart < reqEnd && rEnd > reqStart) {
        busy.add(r.chargingPointId);
      }
    }
    return busy;
  }

  async findOverlappingParkingForSpace(
    parkingSpaceId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ParkingReservation[]> {
    const live = getLiveState();
    const reqStart = startTime.getTime();
    const reqEnd = endTime.getTime();

    return (live.parkingReservations || []).filter((r) => {
      if (r.parkingSpaceId !== parkingSpaceId) return false;
      const code = r.bookingCode ?? r.id;
      if (excludeBookingCode && code.toUpperCase() === excludeBookingCode.toUpperCase()) return false;
      if (!ACTIVE_CHARGING_RESERVATION_STATUSES.includes(r.status)) return false;
      const rStart = new Date(r.startTime).getTime();
      const rEnd = new Date(r.endTime).getTime();
      return rStart < reqEnd && rEnd > reqStart;
    });
  }

  async findActiveReservationByContext(
    query: ActiveChargingContextQuery
  ): Promise<ChargingReservation | null> {
    const live = getLiveState();
    return (
      (live.chargingReservations || []).find((r) => {
        if (!ACTIVE_CHARGING_RESERVATION_STATUSES.includes(r.status)) return false;
        if (query.userId && r.userId !== query.userId) return false;
        if (query.parkingReservationId && r.parkingReservationId === query.parkingReservationId) {
          return true;
        }
        if (query.vehicleId && r.vehicleId === query.vehicleId) {
          return true;
        }
        return false;
      }) || null
    );
  }

  async findActiveReservationsByHub(hubId: string): Promise<ChargingReservation[]> {
    const live = getLiveState();
    const resolvedId = normalizeHubId(hubId);
    return (live.chargingReservations || []).filter(
      (r) =>
        (r.hubId === resolvedId || r.hubId === hubId) &&
        ACTIVE_CHARGING_RESERVATION_STATUSES.includes(r.status)
    );
  }

  async findExpiredMyEvHolds(graceCutoff: Date): Promise<ExpiredMyEvHoldRecord[]> {
    const live = getLiveState();
    const cutoffMs = graceCutoff.getTime();
    return (live.chargingReservations || [])
      .filter(
        (r) =>
          (r.source ?? 'MY_EV') === 'MY_EV' &&
          r.status === ReservationStatus.CONFIRMED &&
          !r.cancelledAt &&
          new Date(r.startTime).getTime() <= cutoffMs
      )
      .map((r) => ({
        reservation: r,
        linkedParking: r.parkingReservationId
          ? ((live.parkingReservations || []).find((p) => p.id === r.parkingReservationId) ?? null)
          : null,
      }));
  }

  async findActiveFleetChargingWithDetails(
    hubId?: string
  ): Promise<ActiveFleetChargingRecord[]> {
    const live = getLiveState();
    const resolvedId = hubId ? normalizeHubId(hubId) : undefined;
    return (live.chargingReservations || [])
      .filter(
        (r) =>
          (!hubId || r.hubId === resolvedId || r.hubId === hubId) &&
          r.source === 'HUB_VEHICLE' &&
          r.status === ReservationStatus.CHECKED_IN
      )
      .map((r) => {
        const charger = (live.chargingPoints || []).find((c) => c.id === r.chargingPointId) ?? null;
        const space = charger?.parkingSpaceId
          ? ((live.parkingSpaces || []).find((s) => s.id === charger.parkingSpaceId) ?? null)
          : null;
        return {
          reservation: r,
          session:
            (live.chargingSessions || []).find((s) => s.chargingReservationId === r.id) ?? null,
          charger,
          space,
          vehicle: r.vehicleId
            ? ((live.vehicles || []).find((v) => v.id === r.vehicleId) ?? null)
            : null,
        };
      });
  }

  async findActiveReservationsByParkingReservationId(
    parkingReservationId: string
  ): Promise<ChargingReservation[]> {
    const live = getLiveState();
    return (live.chargingReservations || []).filter(
      (r) =>
        r.parkingReservationId === parkingReservationId &&
        ACTIVE_CHARGING_RESERVATION_STATUSES.includes(r.status)
    );
  }

  async findReservationByIdOrCode(idOrCode: string): Promise<ChargingReservation | null> {
    const live = getLiveState();
    const target = idOrCode.trim().toUpperCase();

    const direct = (live.chargingReservations || []).find(
      (r) =>
        (r.bookingCode && r.bookingCode.toUpperCase() === target) ||
        r.id.toUpperCase() === target
    );
    if (direct) return direct;

    const session = (live.chargingSessions || []).find(
      (s) => s.id.toUpperCase() === target
    );
    if (!session) return null;

    return (
      (live.chargingReservations || []).find(
        (r) => r.id === session.chargingReservationId
      ) || null
    );
  }

  private insertReservationMock(reservation: ChargingReservation): ChargingReservation {
    const live = getLiveState();
    if (!live.chargingReservations) {
      live.chargingReservations = [];
    }
    live.chargingReservations.push(reservation);
    return reservation;
  }

  async updateReservation(
    id: string,
    updates: Partial<ChargingReservation>
  ): Promise<ChargingReservation | null> {
    const live = getLiveState();
    const list = live.chargingReservations || [];
    const index = list.findIndex((r) => r.id === id);
    if (index === -1) return null;
    const existing = list[index];
    if (!existing) return null;

    const updated: ChargingReservation = {
      ...existing,
      ...updates,
      updatedAt: new Date(),
    };
    list[index] = updated;
    return updated;
  }

  async listReservations(
    filter?: ListChargingReservationsFilter
  ): Promise<ListChargingReservationsResult> {
    const live = getLiveState();
    let reservations = live.chargingReservations || [];
    if (filter?.userId) {
      reservations = reservations.filter((r) => r.userId === filter.userId);
    }
    if (filter?.hubId) {
      const resolvedId = normalizeHubId(filter.hubId);
      reservations = reservations.filter(
        (r) => r.hubId === resolvedId || r.hubId === filter.hubId
      );
    }
    if (filter?.statuses && filter.statuses.length > 0) {
      reservations = reservations.filter((r) => filter.statuses!.includes(r.status));
    } else if (filter?.status) {
      reservations = reservations.filter((r) => r.status === filter.status);
    }
    if (filter?.excludeStatuses && filter.excludeStatuses.length > 0) {
      reservations = reservations.filter((r) => !filter.excludeStatuses!.includes(r.status));
    }
    if (filter?.source) {
      reservations = reservations.filter((r) => r.source === filter.source);
    }

    const mapped: ChargingReservationRecord[] = reservations
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((r) => {
        const session =
          (live.chargingSessions || []).find((s) => s.chargingReservationId === r.id) ?? null;
        const hub = (live.hubs || []).find((h) => h.id === r.hubId) ?? null;
        const charger = (live.chargingPoints || []).find((c) => c.id === r.chargingPointId) ?? null;
        const linkedParking = r.parkingReservationId
          ? ((live.parkingReservations || []).find((p) => p.id === r.parkingReservationId) ?? null)
          : null;
        const slotId = linkedParking?.parkingSpaceId ?? charger?.parkingSpaceId ?? null;
        const space = slotId
          ? ((live.parkingSpaces || []).find((s) => s.id === slotId) ?? null)
          : null;
        const vehicle = r.vehicleId
          ? ((live.vehicles || []).find((v) => v.id === r.vehicleId) ?? null)
          : null;
        return {
          ...r,
          session,
          hub,
          charger,
          space,
          linkedParking,
          vehicle,
        };
      });

    const filteredByFlow = filter?.flowStatus
      ? mapped.filter((r) => {
          const target = filter.flowStatus!.trim().toUpperCase();
          if (r.session) return r.session.status === target;
          if (r.status === ReservationStatus.EXPIRED) return target === 'EXPIRED';
          if (r.status === ReservationStatus.CANCELLED) return target === 'CANCELLED';
          if (r.status === ReservationStatus.COMPLETED) return target === ChargingSessionStatus.COMPLETED;
          if (r.status === ReservationStatus.PENDING) return target === 'PENDING';
          return target === 'CONFIRMED';
        })
      : mapped;

    const total = filteredByFlow.length;
    const isPaginated = filter?.page !== undefined && filter?.limit !== undefined;
    const items = isPaginated
      ? filteredByFlow.slice((filter.page! - 1) * filter.limit!, filter.page! * filter.limit!)
      : filteredByFlow;

    return { items, total };
  }

  async findSessionByReservationId(
    chargingReservationId: string
  ): Promise<ChargingSession | null> {
    const live = getLiveState();
    return (
      (live.chargingSessions || []).find(
        (s) => s.chargingReservationId === chargingReservationId
      ) || null
    );
  }

  private insertSessionMock(session: ChargingSession): ChargingSession {
    const live = getLiveState();
    if (!live.chargingSessions) {
      live.chargingSessions = [];
    }
    live.chargingSessions.push(session);
    return session;
  }

  async updateSession(
    id: string,
    updates: Partial<ChargingSession>
  ): Promise<ChargingSession | null> {
    const live = getLiveState();
    const list = live.chargingSessions || [];
    const index = list.findIndex((s) => s.id === id);
    if (index === -1) return null;
    const existing = list[index];
    if (!existing) return null;

    const updated: ChargingSession = {
      ...existing,
      ...updates,
      updatedAt: new Date(),
    };
    list[index] = updated;
    return updated;
  }

  async createBundledReservationsTx(
    params: CreateBundledChargingParams
  ): Promise<ChargingReservation> {
    const live = getLiveState();
    if (params.newParkingReservation) {
      live.parkingReservations.push({
        ...params.newParkingReservation,
        chargingRequested: true,
        origin: params.newParkingReservation.origin ?? ParkingReservationOrigin.CHARGING_BUNDLE,
      });
    } else if (params.attachToExistingParkingReservationId) {
      const pRes = live.parkingReservations.find(
        (r) => r.id === params.attachToExistingParkingReservationId
      );
      if (pRes) pRes.chargingRequested = true;
    }

    this.insertReservationMock(params.chargingReservation);

    if (params.markHardwareReserved) {
      await this.updateParkingSpaceStatus(params.parkingSpaceId, ParkingSpaceStatus.RESERVED);
      await this.updateChargerStatus(params.chargingPointId, ChargingPointStatus.RESERVED);
    }

    return params.chargingReservation;
  }

  async plugInCombinedTx(params: PlugInCombinedParams): Promise<ChargingSession> {
    const live = getLiveState();
    if (params.autoCheckInParkingReservationId && params.newParkingSession) {
      const pRes = live.parkingReservations.find(
        (r) => r.id === params.autoCheckInParkingReservationId
      );
      if (pRes) pRes.status = ReservationStatus.CHECKED_IN;
      if (!live.parkingSessions) live.parkingSessions = [];
      live.parkingSessions.push({
        ...params.newParkingSession,
        status: ParkingSessionStatus.PARKED,
      });
    }

    if (params.parkingSpaceId) {
      await this.updateParkingSpaceStatus(params.parkingSpaceId, ParkingSpaceStatus.OCCUPIED);
    }

    await this.updateReservation(params.chargingReservationId, {
      status: ReservationStatus.CHECKED_IN,
    });
    const session = this.insertSessionMock(params.newChargingSession);
    await this.updateChargerStatus(params.chargingPointId, ChargingPointStatus.CHARGING);
    return session;
  }

  async stopCombinedTx(params: StopCombinedParams): Promise<void> {
    const live = getLiveState();
    await this.updateSession(params.chargingSessionId, {
      status: ChargingSessionStatus.COMPLETED,
      endedAt: params.endedAt,
      ...(params.finalBattery !== undefined
        ? { currentBattery: params.finalBattery, finalBattery: params.finalBattery }
        : {}),
      totalEnergyKwh: params.totalEnergyKwh,
    });
    await this.updateReservation(params.chargingReservationId, {
      status: ReservationStatus.COMPLETED,
    });

    if (params.parkingReservationId) {
      const pRes = live.parkingReservations.find((r) => r.id === params.parkingReservationId);
      if (pRes) {
        pRes.chargingRequested = false;
        if (params.closeParkingToo) pRes.status = ReservationStatus.COMPLETED;
      }
    }
    if (params.closeParkingToo && params.parkingSessionId) {
      const pSess = (live.parkingSessions || []).find((s) => s.id === params.parkingSessionId);
      if (pSess) {
        pSess.status = ParkingSessionStatus.COMPLETED;
        pSess.checkOutAt = params.endedAt;
      }
    }
    if (params.parkingSpaceId) {
      await this.updateParkingSpaceStatus(params.parkingSpaceId, params.nextParkingStatus);
    }
    await this.updateChargerStatus(params.chargingPointId, params.nextChargerStatus);
  }

  async cancelOrExpireChargingTx(params: CancelOrExpireChargingParams): Promise<void> {
    const live = getLiveState();
    await this.updateReservation(params.chargingReservationId, {
      status: params.targetStatus,
      ...(params.cancelledAt !== undefined ? { cancelledAt: params.cancelledAt } : {}),
    });
    if (params.parkingReservationId) {
      const pRes = live.parkingReservations.find((r) => r.id === params.parkingReservationId);
      if (pRes) {
        pRes.chargingRequested = false;
        if (params.cancelOrExpireParkingToo) {
          pRes.status = params.targetStatus;
          if (params.cancelledAt !== undefined) pRes.cancelledAt = params.cancelledAt;
        }
      }
    }
    if (params.cancelOrExpireParkingToo && params.parkingSpaceId && params.nextParkingStatus) {
      await this.updateParkingSpaceStatus(params.parkingSpaceId, params.nextParkingStatus);
    }
    await this.updateChargerStatus(params.chargingPointId, params.nextChargerStatus);
  }

  async rescheduleCombinedTx(params: RescheduleCombinedParams): Promise<void> {
    const live = getLiveState();
    const pRes = live.parkingReservations.find((r) => r.id === params.parkingReservationId);
    if (pRes) {
      Object.assign(pRes, {
        ...(params.parkingUpdates.parkingSpaceId !== undefined
          ? { parkingSpaceId: params.parkingUpdates.parkingSpaceId }
          : {}),
        startTime: params.parkingUpdates.startTime,
        endTime: params.parkingUpdates.endTime,
        ...(params.parkingUpdates.timezoneOffset !== undefined
          ? { timezoneOffset: params.parkingUpdates.timezoneOffset }
          : {}),
        updatedAt: new Date(),
      });
    }

    if (params.chargingReservationId && params.chargingUpdates) {
      await this.updateReservation(params.chargingReservationId, {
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
      });
    }

    if (params.oldHardwareRelease) {
      await this.updateParkingSpaceStatus(
        params.oldHardwareRelease.parkingSpaceId,
        params.oldHardwareRelease.nextParkingStatus
      );
      if (
        params.oldHardwareRelease.chargingPointId &&
        params.oldHardwareRelease.nextChargerStatus
      ) {
        await this.updateChargerStatus(
          params.oldHardwareRelease.chargingPointId,
          params.oldHardwareRelease.nextChargerStatus
        );
      }
    }

    if (params.newHardwareReserve) {
      await this.updateParkingSpaceStatus(
        params.newHardwareReserve.parkingSpaceId,
        ParkingSpaceStatus.RESERVED
      );
      if (params.newHardwareReserve.chargingPointId) {
        await this.updateChargerStatus(
          params.newHardwareReserve.chargingPointId,
          ChargingPointStatus.RESERVED
        );
      }
    }
  }

  async findVehicleById(vehicleId: string): Promise<Vehicle | null> {
    const live = getLiveState();
    const trimmed = vehicleId.trim();
    return (
      (live.vehicles || []).find((v) => v.id === trimmed || v.code === trimmed) || null
    );
  }

  private patchVehicleMock(
    vehicleId: string,
    updates: Partial<Vehicle>
  ): Vehicle | null {
    const live = getLiveState();
    const vehicle = (live.vehicles || []).find(
      (v) => v.id === vehicleId || v.code === vehicleId
    );
    if (!vehicle) return null;
    Object.assign(vehicle, updates, { updatedAt: new Date() });
    return vehicle;
  }

  async countActiveChargingSessions(hubId?: string): Promise<number> {
    const live = getLiveState();
    return (live.chargingSessions || []).filter((s) => {
      if (s.status !== ChargingSessionStatus.CHARGING) return false;
      if (!hubId) return true;
      const res = (live.chargingReservations || []).find(
        (r) => r.id === s.chargingReservationId
      );
      return res?.hubId === hubId;
    }).length;
  }

  async createFleetRequestTx(params: {
    reservation: ChargingReservation;
    vehicleId: string;
    batterySoc: number;
    hubId: string;
  }): Promise<ChargingReservation> {
    this.patchVehicleMock(params.vehicleId, {
      status: VehicleStatus.UNAVAILABLE,
      currentBatterySoc: params.batterySoc,
      currentHubId: params.hubId,
    });
    return this.insertReservationMock(params.reservation);
  }

  async plugInFleetTx(params: {
    chargingReservationId: string;
    chargingPointId: string;
    parkingSpaceId?: string | null | undefined;
    vehicleId: string;
    newChargingSession: ChargingSession;
  }): Promise<ChargingSession> {
    await this.updateReservation(params.chargingReservationId, {
      chargingPointId: params.chargingPointId,
      status: ReservationStatus.CHECKED_IN,
    });
    const created = this.insertSessionMock(params.newChargingSession);
    this.patchVehicleMock(params.vehicleId, {
      status: VehicleStatus.CHARGING,
      ...(params.parkingSpaceId !== undefined
        ? { currentParkingSpaceId: params.parkingSpaceId }
        : {}),
    });
    if (params.parkingSpaceId) {
      await this.updateParkingSpaceStatus(params.parkingSpaceId, ParkingSpaceStatus.OCCUPIED);
    }
    await this.updateChargerStatus(params.chargingPointId, ChargingPointStatus.CHARGING);
    return created;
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
    await this.updateSession(params.chargingSessionId, {
      status: ChargingSessionStatus.COMPLETED,
      endedAt: params.endedAt,
      currentBattery: params.finalBattery,
      finalBattery: params.finalBattery,
      totalEnergyKwh: params.totalEnergyKwh,
    });
    await this.updateReservation(params.chargingReservationId, {
      status: ReservationStatus.COMPLETED,
    });
    this.patchVehicleMock(params.vehicleId, {
      status: params.nextVehicleStatus,
      currentBatterySoc: params.finalBattery,
      currentParkingSpaceId:
        params.nextVehicleParkingSpaceId !== undefined ? params.nextVehicleParkingSpaceId : null,
    });
    if (params.parkingSpaceId) {
      await this.updateParkingSpaceStatus(params.parkingSpaceId, params.nextParkingStatus);
    }
    await this.updateChargerStatus(params.chargingPointId, params.nextChargerStatus);
  }
}

export const chargingMockRepository = new ChargingMockRepository();
export default chargingMockRepository;
