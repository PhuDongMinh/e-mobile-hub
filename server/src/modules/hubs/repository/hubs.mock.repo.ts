import crypto from 'crypto';
import { HubStatus } from '@e-mobile-hub/shared/domain/enum';
import state from '../../../state/memory/state.js';
import { ChargingPoint, ChargingReservation } from '../../charging/charging.model.js';
import { ParkingReservation, ParkingSpace } from '../../parking/parking.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import { Hub } from '../hub.model.js';
import { IHubRepository } from './hubs.repo.js';

const HUB_ID_ALIASES: Record<string, string> = {
  hub_001: 'hub-1',
  hub_002: 'hub-2',
  hub_003: 'hub-3',
  'hub-001': 'hub-1',
  'hub-002': 'hub-2',
  'hub-003': 'hub-3',
  'HUB-01': 'hub-1',
  'HUB-02': 'hub-2',
  'HUB-03': 'hub-3',
  'HUB-001': 'hub-1',
  'HUB-002': 'hub-2',
  'HUB-003': 'hub-3',
  '00000001-0000-4000-8000-000000000001': 'hub-1',
  '00000001-0000-4000-8000-000000000002': 'hub-2',
  '00000001-0000-4000-8000-000000000003': 'hub-3',
};

export function normalizeHubId(id: string): string {
  return HUB_ID_ALIASES[id] || id;
}

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_]/g, ' ')
    .trim();
}

export class HubMockRepository implements IHubRepository {
  async findAll(): Promise<Hub[]> {
    return state.hubs;
  }

  async findById(id: string): Promise<Hub | null> {
    const resolvedId = normalizeHubId(id);
    return state.hubs.find((h) => h.id === resolvedId || h.id === id) || null;
  }

  async findByNameSearch(keyword: string): Promise<Hub[]> {
    const normalizedKeyword = normalizeSearchText(keyword);
    if (!normalizedKeyword) {
      return state.hubs;
    }

    const nameMatches = state.hubs.filter((hub) => {
      const nameNorm = normalizeSearchText(hub.name);
      const idNorm = normalizeSearchText(hub.id);
      return (
        nameNorm.includes(normalizedKeyword) ||
        normalizedKeyword.includes(nameNorm) ||
        idNorm === normalizedKeyword
      );
    });

    if (nameMatches.length > 0) {
      return nameMatches;
    }

    return state.hubs.filter((hub) => {
      const addrNorm = normalizeSearchText(hub.address || '');
      return addrNorm.includes(normalizedKeyword);
    });
  }

  async getVehiclesByHubId(hubId: string): Promise<Vehicle[]> {
    const resolvedId = normalizeHubId(hubId);
    return state.vehicles.filter((v) => v.currentHubId === resolvedId);
  }

  async getVehicleTypes(): Promise<VehicleType[]> {
    return state.vehicleTypes || [];
  }

  async getParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]> {
    const resolvedId = normalizeHubId(hubId);
    return (state.parkingSpaces || []).filter((p) => p.hubId === resolvedId);
  }

  async getParkingReservationsByHubId(hubId: string): Promise<ParkingReservation[]> {
    const resolvedId = normalizeHubId(hubId);
    return (state.parkingReservations || []).filter((r) => r.hubId === resolvedId);
  }

  async getChargingPointsByHubId(hubId: string): Promise<ChargingPoint[]> {
    const resolvedId = normalizeHubId(hubId);
    return (state.chargingPoints || []).filter((c) => c.hubId === resolvedId);
  }

  async getChargingReservationsByHubId(hubId: string): Promise<ChargingReservation[]> {
    const resolvedId = normalizeHubId(hubId);
    return (state.chargingReservations || []).filter((r) => r.hubId === resolvedId);
  }

  async updateVehicleAtHub(
    hubId: string,
    vehicleId: string,
    data: Partial<Vehicle>
  ): Promise<Vehicle | null> {
    const resolvedHubId = normalizeHubId(hubId);
    const index = state.vehicles.findIndex(
      (v) =>
        v.currentHubId === resolvedHubId &&
        (v.id === vehicleId || v.code === vehicleId)
    );
    if (index === -1) return null;

    const existing = state.vehicles[index];
    if (!existing) return null;

    state.vehicles[index] = {
      ...existing,
      ...data,
      id: existing.id,
      updatedAt: new Date(),
    };
    return state.vehicles[index];
  }

  async updateParkingSpaceAtHub(
    hubId: string,
    spaceId: string,
    data: Partial<ParkingSpace>
  ): Promise<ParkingSpace | null> {
    const resolvedHubId = normalizeHubId(hubId);
    const index = (state.parkingSpaces || []).findIndex(
      (p) =>
        p.hubId === resolvedHubId &&
        (p.id === spaceId || p.slotNumber === spaceId)
    );
    if (index === -1) return null;

    const existing = state.parkingSpaces[index];
    if (!existing) return null;

    state.parkingSpaces[index] = {
      ...existing,
      ...data,
      id: existing.id,
      updatedAt: new Date(),
    };
    return state.parkingSpaces[index];
  }

  async updateChargingPointAtHub(
    hubId: string,
    pointId: string,
    data: Partial<ChargingPoint>
  ): Promise<ChargingPoint | null> {
    const resolvedHubId = normalizeHubId(hubId);
    const index = (state.chargingPoints || []).findIndex(
      (c) =>
        c.hubId === resolvedHubId &&
        (c.id === pointId || c.code === pointId)
    );
    if (index === -1) return null;

    const existing = state.chargingPoints[index];
    if (!existing) return null;

    state.chargingPoints[index] = {
      ...existing,
      ...data,
      id: existing.id,
      updatedAt: new Date(),
    };
    return state.chargingPoints[index];
  }

  async create(data: Partial<Hub>): Promise<Hub> {
    const newHub: Hub = {
      id: data.id || crypto.randomUUID(),
      name: data.name!,
      latitude: data.latitude ?? 10.8805,
      longitude: data.longitude ?? 106.8054,
      address: data.address ?? null,
      totalParkingCapacity: data.totalParkingCapacity ?? 20,
      status: data.status ?? HubStatus.ACTIVE,
      createdAt: data.createdAt || new Date(),
      updatedAt: data.updatedAt || new Date(),
    };
    state.hubs.push(newHub);
    return newHub;
  }

  async update(id: string, data: Partial<Hub>): Promise<Hub | null> {
    const resolvedId = normalizeHubId(id);
    const index = state.hubs.findIndex((h) => h.id === resolvedId);
    if (index === -1) return null;

    const existing = state.hubs[index];
    if (!existing) return null;

    state.hubs[index] = {
      ...existing,
      ...data,
      id: existing.id,
      updatedAt: new Date(),
    };
    return state.hubs[index];
  }

  async findActiveHubs(search?: string): Promise<Hub[]> {
    const base = state.hubs.filter((h) => h.status === HubStatus.ACTIVE);
    if (!search) return base;
    const matched = await this.findByNameSearch(search);
    return matched.filter((h) => h.status === HubStatus.ACTIVE);
  }

  async getVehiclesForHubs(hubIds: string[]): Promise<Vehicle[]> {
    const set = new Set(hubIds);
    return state.vehicles.filter((v) => v.currentHubId && set.has(v.currentHubId));
  }

  async getParkingSpacesForHubs(hubIds: string[]): Promise<ParkingSpace[]> {
    const set = new Set(hubIds);
    return state.parkingSpaces.filter((p) => set.has(p.hubId));
  }

  async getChargingPointsForHubs(hubIds: string[]): Promise<ChargingPoint[]> {
    const set = new Set(hubIds);
    return state.chargingPoints.filter((c) => set.has(c.hubId));
  }

  async getOverlappingParkingReservations(
    hubIds: string[],
    startTime: Date,
    endTime: Date
  ): Promise<ParkingReservation[]> {
    const set = new Set(hubIds);
    return state.parkingReservations.filter(
      (r) =>
        set.has(r.hubId) &&
        !r.cancelledAt &&
        r.startTime < endTime &&
        r.endTime > startTime
    );
  }

  async getOverlappingChargingReservations(
    hubIds: string[],
    startTime: Date,
    endTime: Date
  ): Promise<ChargingReservation[]> {
    const set = new Set(hubIds);
    return state.chargingReservations.filter(
      (r) =>
        set.has(r.hubId) &&
        !r.cancelledAt &&
        r.startTime < endTime &&
        r.endTime > startTime
    );
  }

  async delete(id: string): Promise<boolean> {
    const resolvedId = normalizeHubId(id);
    const index = state.hubs.findIndex((h) => h.id === resolvedId);
    if (index === -1) return false;

    state.hubs.splice(index, 1);
    return true;
  }
}

export const hubMockRepository = new HubMockRepository();
export { HubMockRepository as HubsMockRepository, hubMockRepository as hubsMockRepo };
export default hubMockRepository;
