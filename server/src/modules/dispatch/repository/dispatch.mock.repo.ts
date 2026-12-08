import crypto from 'crypto';
import { DispatchOrderStatus } from '@e-mobile-hub/shared/domain/enum';
import state from '../../../state/memory/state.js';
import { DispatchOrder, DispatchOrderItem } from '../dispatch.model.js';
import { Hub } from '../../hubs/hub.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import { User } from '../../users/user.model.js';
import { normalizeHubId } from '../../hubs/repository/hubs.prisma.repo.js';
import { IDispatchRepository } from './dispatch.repo.js';

export class DispatchMockRepository implements IDispatchRepository {
  async findAll(): Promise<DispatchOrder[]> {
    return state.dispatchOrders || [];
  }

  async findById(id: string): Promise<DispatchOrder | null> {
    return (
      (state.dispatchOrders || []).find((o) => o.id === id || o.code === id) || null
    );
  }

  async findByCode(code: string): Promise<DispatchOrder | null> {
    const normalized = code.trim().toUpperCase();
    return (
      (state.dispatchOrders || []).find((o) => o.code.toUpperCase() === normalized) ||
      null
    );
  }

  async findItemsByOrderId(dispatchOrderId: string): Promise<DispatchOrderItem[]> {
    return (state.dispatchOrderItems || []).filter(
      (item) => item.dispatchOrderId === dispatchOrderId
    );
  }

  async createOrderItems(
    dispatchOrderId: string,
    vehicleIds: string[]
  ): Promise<DispatchOrderItem[]> {
    const created: DispatchOrderItem[] = vehicleIds.map((vehicleId) => ({
      id: crypto.randomUUID(),
      dispatchOrderId,
      vehicleId,
      createdAt: new Date(),
    }));
    state.dispatchOrderItems.push(...created);
    return created;
  }

  async create(data: Partial<DispatchOrder>): Promise<DispatchOrder> {
    const now = new Date();
    const newOrder: DispatchOrder = {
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
    };
    state.dispatchOrders.push(newOrder);
    return newOrder;
  }

  async update(id: string, data: Partial<DispatchOrder>): Promise<DispatchOrder | null> {
    const index = (state.dispatchOrders || []).findIndex(
      (o) => o.id === id || o.code === id
    );
    if (index === -1) return null;

    const existing = state.dispatchOrders[index];
    if (!existing) return null;

    state.dispatchOrders[index] = {
      ...existing,
      ...data,
      id: existing.id,
      updatedAt: new Date(),
    };
    return state.dispatchOrders[index];
  }

  async delete(id: string): Promise<boolean> {
    const index = (state.dispatchOrders || []).findIndex(
      (o) => o.id === id || o.code === id
    );
    if (index === -1) return false;

    const removed = state.dispatchOrders[index];
    state.dispatchOrders.splice(index, 1);
    if (removed) {
      state.dispatchOrderItems = (state.dispatchOrderItems || []).filter(
        (item) => item.dispatchOrderId !== removed.id
      );
    }
    return true;
  }

  async findHubById(hubId: string): Promise<Hub | null> {
    const resolvedId = normalizeHubId(hubId);
    return state.hubs.find((h) => h.id === resolvedId || h.id === hubId) || null;
  }

  async findAllHubs(): Promise<Hub[]> {
    return state.hubs || [];
  }

  async findVehicleByIdOrCode(idOrCode: string): Promise<Vehicle | null> {
    const trimmed = idOrCode.trim();
    return (
      state.vehicles.find(
        (v) => v.id === trimmed || v.code.toLowerCase() === trimmed.toLowerCase()
      ) || null
    );
  }

  async findVehiclesByHubId(hubId: string): Promise<Vehicle[]> {
    const resolvedId = normalizeHubId(hubId);
    return state.vehicles.filter((v) => v.currentHubId === resolvedId);
  }

  async findVehiclesByHubIds(hubIds: string[]): Promise<Map<string, Vehicle[]>> {
    const entries = await Promise.all(
      hubIds.map(async (id) => [id, await this.findVehiclesByHubId(id)] as const)
    );
    return new Map(entries);
  }

  async getVehicleTypes(): Promise<VehicleType[]> {
    return state.vehicleTypes || [];
  }

  async updateVehicle(
    vehicleId: string,
    data: Partial<Vehicle>
  ): Promise<Vehicle | null> {
    const index = state.vehicles.findIndex((v) => v.id === vehicleId);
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

  async findUserById(userId: string): Promise<User | null> {
    return state.users.find((u) => u.id === userId) || null;
  }

  // ADDED: Support replacing order items when Hub Operator custom-picks vehicles and listing users
  async replaceOrderItems(
    dispatchOrderId: string,
    vehicleIds: string[]
  ): Promise<DispatchOrderItem[]> {
    state.dispatchOrderItems = (state.dispatchOrderItems || []).filter(
      (item) => item.dispatchOrderId !== dispatchOrderId
    );
    return this.createOrderItems(dispatchOrderId, vehicleIds);
  }

  async findAllUsers(): Promise<User[]> {
    return state.users || [];
  }
}

export const dispatchMockRepository = new DispatchMockRepository();
