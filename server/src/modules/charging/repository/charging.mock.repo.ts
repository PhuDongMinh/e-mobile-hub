import { ChargingPointStatus, ParkingSpaceStatus } from '@e-mobile-hub/shared/domain/enum';
import state, { AppState } from '../../../state/memory/state.js';
import { Hub } from '../../hubs/hub.model.js';
import { ChargingPoint, ChargingSession } from '../charging.model.js';
import { ParkingSpace } from '../../parking/parking.model.js';
import { IChargingRepository } from './charging.repo.js';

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

export class ChargingMockRepository implements IChargingRepository {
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
    return live.hubs;
  }

  async findActiveSessionByVehicle(
    vehicleLabel: string,
    bookingCode?: string | null
  ): Promise<ChargingSession | null> {
    const live = getLiveState();
    const activeStatuses = ['CONFIRMED', 'CHARGING'];
    return (
      (live.chargingSessions || []).find((s) => {
        if (!activeStatuses.includes(s.status)) return false;
        if (bookingCode && s.bookingCode === bookingCode) return true;
        if (vehicleLabel && s.vehicleLabel === vehicleLabel) return true;
        return false;
      }) || null
    );
  }

  async findActiveSessionsByHub(hubId: string): Promise<ChargingSession[]> {
    const live = getLiveState();
    const resolvedId = normalizeHubId(hubId);
    const activeStatuses = ['CONFIRMED', 'CHARGING'];
    return (live.chargingSessions || []).filter(
      (s) =>
        (s.hubId === resolvedId || s.hubId === hubId) &&
        activeStatuses.includes(s.status)
    );
  }

  async findActiveSessions(): Promise<ChargingSession[]> {
    const live = getLiveState();
    const activeStatuses = ['CONFIRMED', 'CHARGING'];
    return (live.chargingSessions || []).filter((s) =>
      activeStatuses.includes(s.status)
    );
  }

  async findSessionById(sessionId: string): Promise<ChargingSession | null> {
    const live = getLiveState();
    return (
      (live.chargingSessions || []).find((s) => s.id === sessionId) || null
    );
  }

  async createSession(session: ChargingSession): Promise<ChargingSession> {
    const live = getLiveState();
    if (!live.chargingSessions) {
      live.chargingSessions = [];
    }
    live.chargingSessions.push(session);
    return session;
  }

  async updateSession(session: ChargingSession): Promise<ChargingSession> {
    const live = getLiveState();
    if (!live.chargingSessions) {
      live.chargingSessions = [];
    }
    const index = live.chargingSessions.findIndex((s) => s.id === session.id);
    if (index !== -1) {
      session.updatedAt = new Date();
      live.chargingSessions[index] = session;
    }
    return session;
  }

  async listSessionsByUser(userId: string): Promise<ChargingSession[]> {
    const live = getLiveState();
    return (live.chargingSessions || []).filter((s) => s.userId === userId);
  }

  async listSessions(filter?: {
    userId?: string | undefined;
    hubId?: string | undefined;
    status?: any | undefined;
  }): Promise<ChargingSession[]> {
    const live = getLiveState();
    let sessions = live.chargingSessions || [];
    if (filter?.userId) {
      sessions = sessions.filter((s) => s.userId === filter.userId);
    }
    if (filter?.hubId) {
      const resolvedId = normalizeHubId(filter.hubId);
      sessions = sessions.filter((s) => s.hubId === resolvedId || s.hubId === filter.hubId);
    }
    if (filter?.status) {
      sessions = sessions.filter((s) => s.status === filter.status);
    }
    return sessions;
  }

  async listAllChargers(): Promise<ChargingPoint[]> {
    const live = getLiveState();
    return live.chargingPoints || [];
  }
}
