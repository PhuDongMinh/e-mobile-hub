import {
  ChargingPoint as PrismaChargingPoint,
  ChargingConnector as PrismaChargingConnector,
  ChargingReservation as PrismaChargingReservation,
  Hub as PrismaHub,
  ParkingReservation as PrismaParkingReservation,
  ParkingSpace as PrismaParkingSpace,
  Vehicle as PrismaVehicle,
  VehicleType as PrismaVehicleType,
} from '@prisma/client';
import {
  ChargingPointStatus,
  ConnectorStatus,
  ConnectorType,
  HubStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  SpaceAllocationType,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import prisma from '../../../core/database/prisma.js';
import { Hub } from '../hub.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import { ParkingSpace } from '../../parking/parking.model.js';
import { ChargingPoint, ChargingConnector } from '../../charging/charging.model.js';
import {
  ParkingReservation,
  ChargingReservation,
} from '../../bookings/reservations/reservation.model.js';
import { IHubRepository } from './hubs.repo.js';

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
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
    compatibleConnectorType: row.compatibleConnectorType as ConnectorType,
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
    code: row.code,
    model: row.model ?? null,
    maxPowerKw: row.maxPowerKw,
    status: row.status as ChargingPointStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toChargingConnectorModel(row: PrismaChargingConnector): ChargingConnector {
  return {
    id: row.id,
    chargingPointId: row.chargingPointId,
    parkingSpaceId: row.parkingSpaceId ?? null,
    connectorNumber: row.connectorNumber,
    connectorType: row.connectorType as ConnectorType,
    maxOutputPowerKw: row.maxOutputPowerKw,
    status: row.status as ConnectorStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toParkingReservationModel(row: PrismaParkingReservation): ParkingReservation {
  return {
    id: row.id,
    userId: row.userId,
    hubId: row.hubId,
    parkingSpaceId: row.parkingSpaceId,
    vehicleCategory: row.vehicleCategory as VehicleCategory,
    status: row.status as ReservationStatus,
    startTime: row.startTime,
    endTime: row.endTime,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toChargingReservationModel(row: PrismaChargingReservation): ChargingReservation {
  return {
    id: row.id,
    userId: row.userId ?? null,
    vehicleId: row.vehicleId ?? null,
    hubId: row.hubId,
    connectorId: row.connectorId,
    appliedPolicyId: row.appliedPolicyId ?? null,
    startTime: row.startTime,
    endTime: row.endTime,
    allocatedPowerKw: row.allocatedPowerKw,
    status: row.status as ReservationStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class HubPrismaRepository implements IHubRepository {
  async findAll(): Promise<Hub[]> {
    const rows = await prisma.hub.findMany({
      orderBy: { id: 'asc' },
    });
    return rows.map(toHubModel);
  }

  async findById(id: string): Promise<Hub | null> {
    const row = await prisma.hub.findUnique({
      where: { id },
    });
    return row ? toHubModel(row) : null;
  }

  async findByNameSearch(keyword: string): Promise<Hub[]> {
    const hubs = await this.findAll();
    const normalizedKeyword = normalizeSearchText(keyword);
    if (!normalizedKeyword) {
      return hubs;
    }

    const nameMatches = hubs.filter((hub) => {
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

    return hubs.filter((hub) => {
      const addrNorm = normalizeSearchText(hub.address ?? '');
      return addrNorm.includes(normalizedKeyword);
    });
  }

  async getVehiclesByHubId(hubId: string): Promise<Vehicle[]> {
    const rows = await prisma.vehicle.findMany({
      where: { currentHubId: hubId },
      orderBy: { code: 'asc' },
    });
    return rows.map(toVehicleModel);
  }

  async getVehicleTypes(): Promise<VehicleType[]> {
    const rows = await prisma.vehicleType.findMany({
      orderBy: { id: 'asc' },
    });
    return rows.map(toVehicleTypeModel);
  }

  async getParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]> {
    const rows = await prisma.parkingSpace.findMany({
      where: { hubId },
      orderBy: { slotNumber: 'asc' },
    });
    return rows.map(toParkingSpaceModel);
  }

  async getParkingReservationsByHubId(hubId: string): Promise<ParkingReservation[]> {
    const rows = await prisma.parkingReservation.findMany({
      where: { hubId },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toParkingReservationModel);
  }

  async getChargingPointsByHubId(hubId: string): Promise<ChargingPoint[]> {
    const rows = await prisma.chargingPoint.findMany({
      where: { hubId },
      orderBy: { code: 'asc' },
    });
    return rows.map(toChargingPointModel);
  }

  async getChargingConnectorsByHubId(hubId: string): Promise<ChargingConnector[]> {
    const rows = await prisma.chargingConnector.findMany({
      where: {
        chargingPoint: { hubId },
      },
      orderBy: [{ chargingPointId: 'asc' }, { connectorNumber: 'asc' }],
    });
    return rows.map(toChargingConnectorModel);
  }

  async getChargingConnectorsByPointId(pointId: string): Promise<ChargingConnector[]> {
    const rows = await prisma.chargingConnector.findMany({
      where: { chargingPointId: pointId },
      orderBy: { connectorNumber: 'asc' },
    });
    return rows.map(toChargingConnectorModel);
  }

  async getChargingReservationsByHubId(hubId: string): Promise<ChargingReservation[]> {
    const rows = await prisma.chargingReservation.findMany({
      where: { hubId },
      orderBy: { startTime: 'asc' },
    });
    return rows.map(toChargingReservationModel);
  }

  async updateVehicleAtHub(
    hubId: string,
    vehicleId: string,
    data: Partial<Vehicle>
  ): Promise<Vehicle | null> {
    const existing = await prisma.vehicle.findFirst({
      where: {
        currentHubId: hubId,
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
    const existing = await prisma.parkingSpace.findFirst({
      where: {
        hubId,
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
    const existing = await prisma.chargingPoint.findFirst({
      where: {
        hubId,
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
    const existing = await prisma.hub.findUnique({ where: { id } });
    if (!existing) return null;

    const updated = await prisma.hub.update({
      where: { id },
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
    const existing = await prisma.hub.findUnique({ where: { id } });
    if (!existing) return false;
    await prisma.hub.delete({ where: { id } });
    return true;
  }
}

export const hubPrismaRepository = new HubPrismaRepository();
export default hubPrismaRepository;
