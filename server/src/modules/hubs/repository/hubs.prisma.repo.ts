import {
  ChargingPointStatus,
  HubStatus,
  ParkingReservationOrigin,
  ParkingSpaceStatus,
  ReservationStatus,
  SpaceAllocationType,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import prisma from '../../../core/database/prisma.js';
import {
  ChargingPoint as PrismaChargingPoint,
  ChargingReservation as PrismaChargingReservation,
  Hub as PrismaHub,
  ParkingReservation as PrismaParkingReservation,
  ParkingSpace as PrismaParkingSpace,
  Vehicle as PrismaVehicle,
  VehicleType as PrismaVehicleType,
} from '../../../generated/prisma/index.js';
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

const ACTIVE_RES_STATUSES: ReservationStatus[] = [
  ReservationStatus.PENDING,
  ReservationStatus.CONFIRMED,
  ReservationStatus.CHECKED_IN,
];

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[-_]/g, ' ')
    .trim();
}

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

function toVehicleTypeModel(row: PrismaVehicleType): VehicleType {
  return {
    id: row.id,
    name: row.name,
    category: row.category as VehicleCategory,
    batteryCapacityKwh: row.batteryCapacityKwh,
    maxRangeKm: row.maxRangeKm,
    maxChargingPowerKw: row.maxChargingPowerKw,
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

export class HubPrismaRepository implements IHubRepository {
  async findAll(): Promise<Hub[]> {
    const rows = await prisma.hub.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toHubModel);
  }

  async findById(id: string): Promise<Hub | null> {
    const resolvedId = normalizeHubId(id);
    const row = await prisma.hub.findUnique({ where: { id: resolvedId } });
    return row ? toHubModel(row) : null;
  }

  async findActiveHubs(search?: string): Promise<Hub[]> {
    const rows = await prisma.hub.findMany({
      where: { status: HubStatus.ACTIVE },
      orderBy: { id: 'asc' },
    });
    const hubs = rows.map(toHubModel);
    const normalizedKeyword = normalizeSearchText(search ?? '');
    if (!normalizedKeyword) return hubs;

    const nameMatches = hubs.filter((hub) => {
      const nameNorm = normalizeSearchText(hub.name);
      const idNorm = normalizeSearchText(hub.id);
      return (
        nameNorm.includes(normalizedKeyword) ||
        normalizedKeyword.includes(nameNorm) ||
        idNorm === normalizedKeyword
      );
    });
    if (nameMatches.length > 0) return nameMatches;

    return hubs.filter((hub) =>
      normalizeSearchText(hub.address ?? '').includes(normalizedKeyword)
    );
  }

  async findByNameSearch(keyword: string): Promise<Hub[]> {
    const hubs = await this.findAll();
    const normalizedKeyword = normalizeSearchText(keyword);
    if (!normalizedKeyword) return hubs;

    const nameMatches = hubs.filter((hub) => {
      const nameNorm = normalizeSearchText(hub.name);
      const idNorm = normalizeSearchText(hub.id);
      return (
        nameNorm.includes(normalizedKeyword) ||
        normalizedKeyword.includes(nameNorm) ||
        idNorm === normalizedKeyword
      );
    });
    if (nameMatches.length > 0) return nameMatches;

    return hubs.filter((hub) =>
      normalizeSearchText(hub.address ?? '').includes(normalizedKeyword)
    );
  }

  async getVehicleTypes(): Promise<VehicleType[]> {
    const rows = await prisma.vehicleType.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toVehicleTypeModel);
  }

  async getVehiclesByHubId(hubId: string): Promise<Vehicle[]> {
    const resolvedId = normalizeHubId(hubId);
    const rows = await prisma.vehicle.findMany({
      where: { currentHubId: resolvedId },
      orderBy: { code: 'asc' },
    });
    return rows.map(toVehicleModel);
  }

  async getVehiclesForHubs(hubIds: string[]): Promise<Vehicle[]> {
    if (hubIds.length === 0) return [];
    const rows = await prisma.vehicle.findMany({
      where: { currentHubId: { in: hubIds } },
      orderBy: { code: 'asc' },
    });
    return rows.map(toVehicleModel);
  }

  async getParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]> {
    const resolvedId = normalizeHubId(hubId);
    const rows = await prisma.parkingSpace.findMany({
      where: { hubId: resolvedId },
      orderBy: { slotNumber: 'asc' },
    });
    return rows.map(toParkingSpaceModel);
  }

  async getParkingSpacesForHubs(hubIds: string[]): Promise<ParkingSpace[]> {
    if (hubIds.length === 0) return [];
    const rows = await prisma.parkingSpace.findMany({
      where: { hubId: { in: hubIds } },
      orderBy: { slotNumber: 'asc' },
    });
    return rows.map(toParkingSpaceModel);
  }

  async getChargingPointsByHubId(hubId: string): Promise<ChargingPoint[]> {
    const resolvedId = normalizeHubId(hubId);
    const rows = await prisma.chargingPoint.findMany({
      where: { hubId: resolvedId },
      orderBy: { code: 'asc' },
    });
    return rows.map(toChargingPointModel);
  }

  async getChargingPointsForHubs(hubIds: string[]): Promise<ChargingPoint[]> {
    if (hubIds.length === 0) return [];
    const rows = await prisma.chargingPoint.findMany({
      where: { hubId: { in: hubIds } },
      orderBy: { code: 'asc' },
    });
    return rows.map(toChargingPointModel);
  }

  async getParkingReservationsByHubId(hubId: string): Promise<ParkingReservation[]> {
    const resolvedId = normalizeHubId(hubId);
    const rows = await prisma.parkingReservation.findMany({
      where: { hubId: resolvedId },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toParkingReservationModel);
  }

  async getChargingReservationsByHubId(hubId: string): Promise<ChargingReservation[]> {
    const resolvedId = normalizeHubId(hubId);
    const rows = await prisma.chargingReservation.findMany({
      where: { hubId: resolvedId },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toChargingReservationModel);
  }

  async getOverlappingParkingReservations(
    hubIds: string[],
    startTime: Date,
    endTime: Date
  ): Promise<ParkingReservation[]> {
    if (hubIds.length === 0) return [];
    const rows = await prisma.parkingReservation.findMany({
      where: {
        hubId: { in: hubIds },
        status: { in: ACTIVE_RES_STATUSES },
        cancelledAt: null,
        startTime: { lt: endTime },
        endTime: { gt: startTime },
      },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toParkingReservationModel);
  }

  async getOverlappingChargingReservations(
    hubIds: string[],
    startTime: Date,
    endTime: Date
  ): Promise<ChargingReservation[]> {
    if (hubIds.length === 0) return [];
    const rows = await prisma.chargingReservation.findMany({
      where: {
        hubId: { in: hubIds },
        status: { in: ACTIVE_RES_STATUSES },
        cancelledAt: null,
        startTime: { lt: endTime },
        endTime: { gt: startTime },
      },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toChargingReservationModel);
  }

  async updateVehicleAtHub(
    hubId: string,
    vehicleId: string,
    data: Partial<Vehicle>
  ): Promise<Vehicle | null> {
    const resolvedHubId = normalizeHubId(hubId);
    const existing = await prisma.vehicle.findFirst({
      where: {
        currentHubId: resolvedHubId,
        OR: [{ id: vehicleId }, { code: vehicleId }],
      },
    });
    if (!existing) return null;

    const updated = await prisma.vehicle.update({
      where: { id: existing.id },
      data: {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.currentBatterySoc !== undefined
          ? { currentBatterySoc: data.currentBatterySoc }
          : {}),
        ...(data.totalDistanceKm !== undefined
          ? { totalDistanceKm: data.totalDistanceKm }
          : {}),
        ...(data.plateNumber !== undefined ? { plateNumber: data.plateNumber } : {}),
        ...(data.currentHubId !== undefined ? { currentHubId: data.currentHubId } : {}),
        ...(data.currentParkingSpaceId !== undefined
          ? { currentParkingSpaceId: data.currentParkingSpaceId }
          : {}),
      },
    });
    return toVehicleModel(updated);
  }

  async updateParkingSpaceAtHub(
    hubId: string,
    spaceId: string,
    data: Partial<ParkingSpace>
  ): Promise<ParkingSpace | null> {
    const resolvedHubId = normalizeHubId(hubId);
    const existing = await prisma.parkingSpace.findFirst({
      where: {
        hubId: resolvedHubId,
        OR: [{ id: spaceId }, { slotNumber: spaceId }],
      },
    });
    if (!existing) return null;

    const updated = await prisma.parkingSpace.update({
      where: { id: existing.id },
      data: {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.allocationType !== undefined
          ? { allocationType: data.allocationType }
          : {}),
        ...(data.allowedVehicleType !== undefined
          ? { allowedVehicleType: data.allowedVehicleType }
          : {}),
        ...(data.slotNumber !== undefined ? { slotNumber: data.slotNumber } : {}),
      },
    });
    return toParkingSpaceModel(updated);
  }

  async updateChargingPointAtHub(
    hubId: string,
    pointId: string,
    data: Partial<ChargingPoint>
  ): Promise<ChargingPoint | null> {
    const resolvedHubId = normalizeHubId(hubId);
    const existing = await prisma.chargingPoint.findFirst({
      where: {
        hubId: resolvedHubId,
        OR: [{ id: pointId }, { code: pointId }],
      },
    });
    if (!existing) return null;

    const updated = await prisma.chargingPoint.update({
      where: { id: existing.id },
      data: {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.model !== undefined ? { model: data.model } : {}),
        ...(data.maxPowerKw !== undefined ? { maxPowerKw: data.maxPowerKw } : {}),
        ...(data.code !== undefined ? { code: data.code } : {}),
      },
    });
    return toChargingPointModel(updated);
  }

  async create(data: Partial<Hub>): Promise<Hub> {
    const created = await prisma.hub.create({
      data: {
        ...(data.id !== undefined ? { id: data.id } : {}),
        name: data.name!,
        latitude: data.latitude ?? 10.8805,
        longitude: data.longitude ?? 106.8054,
        address: data.address ?? null,
        totalParkingCapacity: data.totalParkingCapacity ?? 20,
        status: data.status ?? HubStatus.ACTIVE,
      },
    });
    return toHubModel(created);
  }

  async update(id: string, data: Partial<Hub>): Promise<Hub | null> {
    const resolvedId = normalizeHubId(id);
    const existing = await prisma.hub.findUnique({ where: { id: resolvedId } });
    if (!existing) return null;

    const updated = await prisma.hub.update({
      where: { id: resolvedId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.latitude !== undefined ? { latitude: data.latitude } : {}),
        ...(data.longitude !== undefined ? { longitude: data.longitude } : {}),
        ...(data.address !== undefined ? { address: data.address } : {}),
        ...(data.totalParkingCapacity !== undefined
          ? { totalParkingCapacity: data.totalParkingCapacity }
          : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
      },
    });
    return toHubModel(updated);
  }

  async delete(id: string): Promise<boolean> {
    const resolvedId = normalizeHubId(id);
    const existing = await prisma.hub.findUnique({ where: { id: resolvedId } });
    if (!existing) return false;
    await prisma.hub.delete({ where: { id: resolvedId } });
    return true;
  }
}

export const hubPrismaRepository = new HubPrismaRepository();
export default hubPrismaRepository;
