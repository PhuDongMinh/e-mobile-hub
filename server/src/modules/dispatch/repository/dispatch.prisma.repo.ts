import crypto from 'crypto';
import { DispatchOrderStatus } from '@e-mobile-hub/shared/domain/enum';
import prisma from '../../../core/database/prisma.js';
import {
  toHubModel,
  toUserModel,
  toVehicleModel,
  toVehicleTypeModel,
} from '../../../core/database/prisma-mappers.js';
import type {
  DispatchOrder as PrismaDispatchOrder,
  DispatchOrderItem as PrismaDispatchOrderItem,
} from '../../../generated/prisma/index.js';
import { Hub } from '../../hubs/hub.model.js';
import { normalizeHubId } from '../../hubs/repository/hubs.prisma.repo.js';
import { User } from '../../users/user.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import { DispatchOrder, DispatchOrderItem } from '../dispatch.model.js';
import { IDispatchRepository } from './dispatch.repo.js';
import { systemClock } from '../../../core/time/system-clock.js';

function toDispatchOrderModel(row: PrismaDispatchOrder): DispatchOrder {
  return {
    id: row.id,
    code: row.code,
    fromHubId: row.fromHubId,
    toHubId: row.toHubId,
    createdBy: row.createdBy,
    assignedTo: row.assignedTo ?? null,
    status: row.status as DispatchOrderStatus,
    scheduledDeparture: row.scheduledDeparture,
    actualDeparture: row.actualDeparture ?? null,
    completedAt: row.completedAt ?? null,
    notes: row.notes ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDispatchOrderItemModel(row: PrismaDispatchOrderItem): DispatchOrderItem {
  return {
    id: row.id,
    dispatchOrderId: row.dispatchOrderId,
    vehicleId: row.vehicleId,
    createdAt: row.createdAt,
  };
}

export class DispatchPrismaRepository implements IDispatchRepository {
  async findAll(): Promise<DispatchOrder[]> {
    const rows = await prisma.dispatchOrder.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toDispatchOrderModel);
  }

  async findById(id: string): Promise<DispatchOrder | null> {
    const trimmed = id.trim();
    const row = await prisma.dispatchOrder.findFirst({
      where: {
        OR: [
          { id: trimmed },
          { code: { equals: trimmed, mode: 'insensitive' } },
        ],
      },
    });
    return row ? toDispatchOrderModel(row) : null;
  }

  async findByCode(code: string): Promise<DispatchOrder | null> {
    const trimmed = code.trim();
    const row = await prisma.dispatchOrder.findFirst({
      where: { code: { equals: trimmed, mode: 'insensitive' } },
    });
    return row ? toDispatchOrderModel(row) : null;
  }

  async findItemsByOrderId(dispatchOrderId: string): Promise<DispatchOrderItem[]> {
    const rows = await prisma.dispatchOrderItem.findMany({
      where: { dispatchOrderId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toDispatchOrderItemModel);
  }

  async createOrderItems(
    dispatchOrderId: string,
    vehicleIds: string[]
  ): Promise<DispatchOrderItem[]> {
    const now = systemClock.now();
    const created: DispatchOrderItem[] = [];
    for (const vehicleId of vehicleIds) {
      const row = await prisma.dispatchOrderItem.create({
        data: {
          id: crypto.randomUUID(),
          dispatchOrderId,
          vehicleId,
          createdAt: now,
        },
      });
      created.push(toDispatchOrderItemModel(row));
    }
    return created;
  }

  async replaceOrderItems(
    dispatchOrderId: string,
    vehicleIds: string[]
  ): Promise<DispatchOrderItem[]> {
    await prisma.dispatchOrderItem.deleteMany({
      where: { dispatchOrderId },
    });
    return this.createOrderItems(dispatchOrderId, vehicleIds);
  }

  async create(data: Partial<DispatchOrder>): Promise<DispatchOrder> {
    const now = systemClock.now();
    const row = await prisma.dispatchOrder.create({
      data: {
        id: data.id || crypto.randomUUID(),
        code: data.code!,
        fromHubId: normalizeHubId(data.fromHubId!),
        toHubId: normalizeHubId(data.toHubId!),
        createdBy: data.createdBy!,
        assignedTo: data.assignedTo ?? null,
        status: data.status ?? DispatchOrderStatus.PENDING,
        scheduledDeparture: data.scheduledDeparture || now,
        actualDeparture: data.actualDeparture ?? null,
        completedAt: data.completedAt ?? null,
        notes: data.notes ?? null,
        createdAt: data.createdAt || now,
        updatedAt: data.updatedAt || now,
      },
    });
    return toDispatchOrderModel(row);
  }

  async update(
    id: string,
    data: Partial<DispatchOrder>
  ): Promise<DispatchOrder | null> {
    const existing = await this.findById(id);
    if (!existing) return null;

    const row = await prisma.dispatchOrder.update({
      where: { id: existing.id },
      data: {
        ...(data.code !== undefined ? { code: data.code } : {}),
        ...(data.fromHubId !== undefined
          ? { fromHubId: normalizeHubId(data.fromHubId) }
          : {}),
        ...(data.toHubId !== undefined
          ? { toHubId: normalizeHubId(data.toHubId) }
          : {}),
        ...(data.assignedTo !== undefined ? { assignedTo: data.assignedTo } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.scheduledDeparture !== undefined
          ? { scheduledDeparture: data.scheduledDeparture }
          : {}),
        ...(data.actualDeparture !== undefined
          ? { actualDeparture: data.actualDeparture }
          : {}),
        ...(data.completedAt !== undefined
          ? { completedAt: data.completedAt }
          : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        updatedAt: new Date(),
      },
    });
    return toDispatchOrderModel(row);
  }

  async delete(id: string): Promise<boolean> {
    const existing = await this.findById(id);
    if (!existing) return false;

    await prisma.dispatchOrderItem.deleteMany({
      where: { dispatchOrderId: existing.id },
    });
    await prisma.dispatchOrder.delete({
      where: { id: existing.id },
    });
    return true;
  }

  async findHubById(hubId: string): Promise<Hub | null> {
    const resolvedId = normalizeHubId(hubId);
    const row = await prisma.hub.findUnique({ where: { id: resolvedId } });
    return row ? toHubModel(row) : null;
  }

  async findAllHubs(): Promise<Hub[]> {
    const rows = await prisma.hub.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toHubModel);
  }

  async findVehicleByIdOrCode(idOrCode: string): Promise<Vehicle | null> {
    const trimmed = idOrCode.trim();
    const row = await prisma.vehicle.findFirst({
      where: {
        OR: [
          { id: trimmed },
          { code: { equals: trimmed, mode: 'insensitive' } },
        ],
      },
    });
    return row ? toVehicleModel(row) : null;
  }

  async findVehiclesByHubId(hubId: string): Promise<Vehicle[]> {
    const resolvedId = normalizeHubId(hubId);
    const rows = await prisma.vehicle.findMany({
      where: { currentHubId: resolvedId },
      orderBy: { code: 'asc' },
    });
    return rows.map(toVehicleModel);
  }

  async findVehiclesByHubIds(hubIds: string[]): Promise<Map<string, Vehicle[]>> {
    const resolved = hubIds.map((id) => [id, normalizeHubId(id)] as const);
    const rows = await prisma.vehicle.findMany({
      where: { currentHubId: { in: [...new Set(resolved.map(([, r]) => r))] } },
      orderBy: { code: 'asc' },
    });
    const byResolved = new Map<string, Vehicle[]>();
    for (const row of rows) {
      const list = byResolved.get(row.currentHubId!) ?? [];
      list.push(toVehicleModel(row));
      byResolved.set(row.currentHubId!, list);
    }
    return new Map(resolved.map(([id, r]) => [id, byResolved.get(r) ?? []]));
  }

  async getVehicleTypes(): Promise<VehicleType[]> {
    const rows = await prisma.vehicleType.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toVehicleTypeModel);
  }

  async updateVehicle(
    vehicleId: string,
    data: Partial<Vehicle>
  ): Promise<Vehicle | null> {
    const existing = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!existing) return null;

    const row = await prisma.$transaction(async (tx) => {
      if (
        existing.currentParkingSpaceId &&
        data.currentParkingSpaceId === null
      ) {
        await tx.parkingSpace.updateMany({
          where: {
            id: existing.currentParkingSpaceId,
            status: 'OCCUPIED',
          },
          data: { status: 'AVAILABLE' },
        });
        await tx.chargingPoint.updateMany({
          where: {
            parkingSpaceId: existing.currentParkingSpaceId,
            status: 'OCCUPIED',
          },
          data: { status: 'AVAILABLE' },
        });
      }

      if (data.currentHubId === null) {
        await tx.chargingReservation.updateMany({
          where: {
            vehicleId,
            source: 'HUB_VEHICLE',
            status: 'PENDING',
          },
          data: {
            status: 'CANCELLED',
            cancelledAt: new Date(),
          },
        });
      }

      return tx.vehicle.update({
        where: { id: vehicleId },
        data: {
          ...(data.currentHubId !== undefined
            ? { currentHubId: data.currentHubId }
            : {}),
          ...(data.currentParkingSpaceId !== undefined
            ? { currentParkingSpaceId: data.currentParkingSpaceId }
            : {}),
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.currentBatterySoc !== undefined
            ? { currentBatterySoc: data.currentBatterySoc }
            : {}),
          ...(data.totalDistanceKm !== undefined
            ? { totalDistanceKm: data.totalDistanceKm }
            : {}),
          updatedAt: new Date(),
        },
      });
    });
    return toVehicleModel(row);
  }

  async findUserById(userId: string): Promise<User | null> {
    const row = await prisma.user.findUnique({ where: { id: userId } });
    return row ? toUserModel(row) : null;
  }

  async findAllUsers(): Promise<User[]> {
    const rows = await prisma.user.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toUserModel);
  }
}

export const dispatchPrismaRepository = new DispatchPrismaRepository();
export default dispatchPrismaRepository;
