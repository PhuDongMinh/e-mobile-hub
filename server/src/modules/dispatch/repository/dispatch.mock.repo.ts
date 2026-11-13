import crypto from 'crypto';
import { DispatchOrderStatus, VehicleStatus } from '@e-mobile-hub/shared/domain/enum';
import { DispatchErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { BadRequestError, ConflictError } from '../../../core/errors/app.error.js';
import state from '../../../state/memory/state.js';
import { DispatchOrder, DispatchOrderItem } from '../dispatch.model.js';
import { Hub } from '../../hubs/hub.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import { User } from '../../users/user.model.js';
import { normalizeHubId } from '../../hubs/repository/hubs.mock.repo.js';
import {
  CreateDispatchOrderRecordInput,
  DispatchOrderAggregate,
  DispatchOrderFilter,
  DispatchOrderItemVehicleDetail,
  IDispatchRepository,
} from './dispatch.repo.js';

export class DispatchMockRepository implements IDispatchRepository {
  private buildAggregate(order: DispatchOrder): DispatchOrderAggregate {
    const fromHub = state.hubs.find((h) => h.id === order.fromHubId) || null;
    const toHub = state.hubs.find((h) => h.id === order.toHubId) || null;
    const assignee = order.assignedTo
      ? state.users.find((u) => u.id === order.assignedTo) || null
      : null;
    const vehicleTypes = state.vehicleTypes || [];
    const orderItems = (state.dispatchOrderItems || []).filter(
      (item) => item.dispatchOrderId === order.id
    );

    const items: DispatchOrderItemVehicleDetail[] = [];
    for (const item of orderItems) {
      const vehicle = state.vehicles.find((v) => v.id === item.vehicleId);
      if (vehicle) {
        const vehicleType =
          vehicleTypes.find((vt) => vt.id === vehicle.vehicleTypeId) || null;
        items.push({ item, vehicle, vehicleType });
      }
    }

    return {
      order,
      fromHub,
      toHub,
      assignee,
      items,
    };
  }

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
    const direct = state.hubs.find((h) => h.id === hubId);
    if (direct) return direct;
    const resolvedId = normalizeHubId(hubId);
    return state.hubs.find((h) => h.id === resolvedId) || null;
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

  async findAllVehicles(): Promise<Vehicle[]> {
    return state.vehicles || [];
  }

  async findVehiclesByHubId(hubId: string): Promise<Vehicle[]> {
    const resolvedId = normalizeHubId(hubId);
    return state.vehicles.filter((v) => v.currentHubId === resolvedId);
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

  async getNextOrderCode(datePart: string): Promise<string> {
    const prefix = `DO-${datePart}-`;
    let maxSeq = 0;
    for (const order of state.dispatchOrders || []) {
      if (order.code.startsWith(prefix)) {
        const suffix = Number.parseInt(order.code.slice(prefix.length), 10);
        if (Number.isFinite(suffix) && suffix > maxSeq) {
          maxSeq = suffix;
        }
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
  }

  async findAllWithDetails(
    filter: DispatchOrderFilter = {}
  ): Promise<DispatchOrderAggregate[]> {
    const orders = (state.dispatchOrders || [])
      .filter((order) => {
        if (
          filter.operatorManagedHubId &&
          order.fromHubId !== filter.operatorManagedHubId &&
          order.toHubId !== filter.operatorManagedHubId
        ) {
          return false;
        }
        if (filter.statuses && filter.statuses.length > 0 && !filter.statuses.includes(order.status)) {
          return false;
        }
        if (
          filter.hubId &&
          order.fromHubId !== filter.hubId &&
          order.toHubId !== filter.hubId
        ) {
          return false;
        }
        if (filter.fromHubId && order.fromHubId !== filter.fromHubId) {
          return false;
        }
        if (filter.toHubId && order.toHubId !== filter.toHubId) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

    return orders.map((order) => this.buildAggregate(order));
  }

  async findAggregateById(idOrCode: string): Promise<DispatchOrderAggregate | null> {
    const order = await this.findById(idOrCode);
    return order ? this.buildAggregate(order) : null;
  }

  async createOrderWithItems(
    input: CreateDispatchOrderRecordInput
  ): Promise<DispatchOrderAggregate> {
    const unavailable: string[] = [];
    for (const vId of input.vehicleIds) {
      const vehicle = state.vehicles.find((v) => v.id === vId);
      if (
        !vehicle ||
        vehicle.currentHubId !== input.fromHubId ||
        vehicle.status !== VehicleStatus.AVAILABLE
      ) {
        unavailable.push(vId);
      }
    }

    if (unavailable.length > 0) {
      throw new BadRequestError(
        `Xe ${unavailable.join(', ')} không còn khả dụng tại Hub xuất phát.`,
        DispatchErrorCode.VEHICLE_UNAVAILABLE,
        unavailable
      );
    }

    const createdOrder = await this.create({
      code: input.code,
      fromHubId: input.fromHubId,
      toHubId: input.toHubId,
      createdBy: input.createdBy,
      assignedTo: input.assignedTo,
      status: input.status,
      scheduledDeparture: input.scheduledDeparture,
      notes: input.notes,
    });

    await this.createOrderItems(createdOrder.id, input.vehicleIds);

    for (const vId of input.vehicleIds) {
      await this.updateVehicle(vId, { status: VehicleStatus.RELOCATING });
    }

    return this.buildAggregate(createdOrder);
  }

  async acceptOrderTransition(
    orderId: string,
    actualDeparture: Date
  ): Promise<DispatchOrderAggregate | null> {
    const order = await this.findById(orderId);
    if (!order) return null;

    if (
      order.status !== DispatchOrderStatus.PENDING &&
      order.status !== DispatchOrderStatus.ASSIGNED
    ) {
      throw new ConflictError(
        `Chỉ có thể nhận/bắt đầu vận chuyển lệnh đang ở trạng thái PENDING hoặc ASSIGNED (hiện tại: ${order.status}).`,
        DispatchErrorCode.INVALID_DISPATCH_STATUS_TRANSITION
      );
    }

    const updated = await this.update(order.id, {
      status: DispatchOrderStatus.IN_TRANSIT,
      actualDeparture,
    });
    if (!updated) return null;

    const items = await this.findItemsByOrderId(updated.id);
    for (const item of items) {
      await this.updateVehicle(item.vehicleId, {
        status: VehicleStatus.RELOCATING,
        currentHubId: null,
        currentParkingSpaceId: null,
      });
    }

    return this.buildAggregate(updated);
  }

  async completeOrderTransition(
    orderId: string,
    actualDeparture: Date,
    completedAt: Date
  ): Promise<DispatchOrderAggregate | null> {
    const order = await this.findById(orderId);
    if (!order) return null;

    if (
      order.status !== DispatchOrderStatus.PENDING &&
      order.status !== DispatchOrderStatus.ASSIGNED &&
      order.status !== DispatchOrderStatus.IN_TRANSIT
    ) {
      throw new ConflictError(
        `Không thể hoàn tất lệnh điều phối đang ở trạng thái ${order.status}.`,
        DispatchErrorCode.INVALID_DISPATCH_STATUS_TRANSITION
      );
    }

    const updated = await this.update(order.id, {
      status: DispatchOrderStatus.COMPLETED,
      actualDeparture: order.actualDeparture ?? actualDeparture,
      completedAt,
    });
    if (!updated) return null;

    const items = await this.findItemsByOrderId(updated.id);
    for (const item of items) {
      await this.updateVehicle(item.vehicleId, {
        currentHubId: updated.toHubId,
        currentParkingSpaceId: null,
        status: VehicleStatus.AVAILABLE,
      });
    }

    return this.buildAggregate(updated);
  }

  async cancelOrderTransition(
    orderId: string,
    notes?: string | null
  ): Promise<DispatchOrderAggregate | null> {
    const order = await this.findById(orderId);
    if (!order) return null;

    if (
      order.status === DispatchOrderStatus.COMPLETED ||
      order.status === DispatchOrderStatus.CANCELLED
    ) {
      throw new ConflictError(
        `Không thể hủy lệnh điều phối đã ở trạng thái ${order.status}.`,
        DispatchErrorCode.INVALID_DISPATCH_STATUS_TRANSITION
      );
    }

    const wasInTransit = order.status === DispatchOrderStatus.IN_TRANSIT;
    const updated = await this.update(order.id, {
      status: DispatchOrderStatus.CANCELLED,
      ...(notes ? { notes } : {}),
    });
    if (!updated) return null;

    const items = await this.findItemsByOrderId(updated.id);
    for (const item of items) {
      await this.updateVehicle(item.vehicleId, {
        currentHubId: updated.fromHubId,
        ...(wasInTransit ? { currentParkingSpaceId: null } : {}),
        status: VehicleStatus.AVAILABLE,
      });
    }

    return this.buildAggregate(updated);
  }
}

export const dispatchMockRepository = new DispatchMockRepository();
export default dispatchMockRepository;
