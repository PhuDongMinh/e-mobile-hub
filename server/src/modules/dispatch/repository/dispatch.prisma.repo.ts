import {
  DispatchOrder as PrismaDispatchOrder,
  DispatchOrderItem as PrismaDispatchOrderItem,
  Hub as PrismaHub,
  Prisma,
  User as PrismaUser,
  Vehicle as PrismaVehicle,
  VehicleType as PrismaVehicleType,
} from '@prisma/client';
import {
  ConnectorType,
  DispatchOrderStatus,
  HubStatus,
  Role,
  UserStatus,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { DispatchErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { BadRequestError, ConflictError } from '../../../core/errors/app.error.js';
import prisma from '../../../core/database/prisma.js';
import { DispatchOrder, DispatchOrderItem } from '../dispatch.model.js';
import { Hub } from '../../hubs/hub.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import { User } from '../../users/user.model.js';
import {
  CreateDispatchOrderRecordInput,
  DispatchOrderAggregate,
  DispatchOrderFilter,
  DispatchOrderItemVehicleDetail,
  IDispatchRepository,
} from './dispatch.repo.js';

type PrismaDispatchOrderWithRelations = Prisma.DispatchOrderGetPayload<{
  include: {
    fromHub: true;
    toHub: true;
    assignee: true;
    items: {
      include: {
        vehicle: {
          include: {
            vehicleType: true;
          };
        };
      };
    };
  };
}>;

const ORDER_INCLUDE = {
  fromHub: true,
  toHub: true,
  assignee: true,
  items: {
    include: {
      vehicle: {
        include: {
          vehicleType: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' as const },
  },
} satisfies Prisma.DispatchOrderInclude;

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

function toUserModel(row: PrismaUser): User {
  return {
    id: row.id,
    email: row.email,
    phoneNumber: row.phoneNumber ?? null,
    passwordHash: row.passwordHash,
    fullName: row.fullName,
    studentId: row.studentId ?? null,
    role: row.role as Role,
    managedHubId: row.managedHubId ?? null,
    status: row.status as UserStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDispatchOrderAggregate(
  row: PrismaDispatchOrderWithRelations
): DispatchOrderAggregate {
  const items: DispatchOrderItemVehicleDetail[] = row.items.map((itemRow) => ({
    item: toDispatchOrderItemModel(itemRow),
    vehicle: toVehicleModel(itemRow.vehicle),
    vehicleType: itemRow.vehicle.vehicleType
      ? toVehicleTypeModel(itemRow.vehicle.vehicleType)
      : null,
  }));

  return {
    order: toDispatchOrderModel(row),
    fromHub: row.fromHub ? toHubModel(row.fromHub) : null,
    toHub: row.toHub ? toHubModel(row.toHub) : null,
    assignee: row.assignee ? toUserModel(row.assignee) : null,
    items,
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
    const row = await prisma.dispatchOrder.findFirst({
      where: {
        OR: [{ id }, { code: id }],
      },
    });
    return row ? toDispatchOrderModel(row) : null;
  }

  async findByCode(code: string): Promise<DispatchOrder | null> {
    const normalized = code.trim().toUpperCase();
    const row = await prisma.dispatchOrder.findFirst({
      where: {
        code: { equals: normalized, mode: 'insensitive' },
      },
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
    const createdRows = await prisma.$transaction(
      vehicleIds.map((vehicleId) =>
        prisma.dispatchOrderItem.create({
          data: {
            dispatchOrderId,
            vehicleId,
          },
        })
      )
    );
    return createdRows.map(toDispatchOrderItemModel);
  }

  async create(data: Partial<DispatchOrder>): Promise<DispatchOrder> {
    const created = await prisma.dispatchOrder.create({
      data: {
        ...(data.id !== undefined ? { id: data.id } : {}),
        code: data.code!,
        fromHubId: data.fromHubId!,
        toHubId: data.toHubId!,
        createdBy: data.createdBy!,
        assignedTo: data.assignedTo ?? null,
        status: data.status ?? DispatchOrderStatus.PENDING,
        scheduledDeparture: data.scheduledDeparture ?? new Date(),
        actualDeparture: data.actualDeparture ?? null,
        completedAt: data.completedAt ?? null,
        notes: data.notes ?? null,
      },
    });
    return toDispatchOrderModel(created);
  }

  async update(id: string, data: Partial<DispatchOrder>): Promise<DispatchOrder | null> {
    const existing = await prisma.dispatchOrder.findFirst({
      where: { OR: [{ id }, { code: id }] },
    });
    if (!existing) return null;

    const updated = await prisma.dispatchOrder.update({
      where: { id: existing.id },
      data: {
        ...(data.assignedTo !== undefined ? { assignedTo: data.assignedTo } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.scheduledDeparture !== undefined
          ? { scheduledDeparture: data.scheduledDeparture }
          : {}),
        ...(data.actualDeparture !== undefined
          ? { actualDeparture: data.actualDeparture }
          : {}),
        ...(data.completedAt !== undefined ? { completedAt: data.completedAt } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
      },
    });
    return toDispatchOrderModel(updated);
  }

  async delete(id: string): Promise<boolean> {
    const existing = await prisma.dispatchOrder.findFirst({
      where: { OR: [{ id }, { code: id }] },
    });
    if (!existing) return false;

    await prisma.dispatchOrder.delete({
      where: { id: existing.id },
    });
    return true;
  }

  async findHubById(hubId: string): Promise<Hub | null> {
    const row = await prisma.hub.findUnique({ where: { id: hubId } });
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

  async findAllVehicles(): Promise<Vehicle[]> {
    const rows = await prisma.vehicle.findMany({ orderBy: { code: 'asc' } });
    return rows.map(toVehicleModel);
  }

  async findVehiclesByHubId(hubId: string): Promise<Vehicle[]> {
    const rows = await prisma.vehicle.findMany({
      where: { currentHubId: hubId },
      orderBy: { code: 'asc' },
    });
    return rows.map(toVehicleModel);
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

    const updated = await prisma.vehicle.update({
      where: { id: vehicleId },
      data: {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.currentHubId !== undefined ? { currentHubId: data.currentHubId } : {}),
        ...(data.currentParkingSpaceId !== undefined
          ? { currentParkingSpaceId: data.currentParkingSpaceId }
          : {}),
        ...(data.currentBatterySoc !== undefined
          ? { currentBatterySoc: data.currentBatterySoc }
          : {}),
        ...(data.totalDistanceKm !== undefined
          ? { totalDistanceKm: data.totalDistanceKm }
          : {}),
        ...(data.plateNumber !== undefined ? { plateNumber: data.plateNumber } : {}),
      },
    });
    return toVehicleModel(updated);
  }

  async findUserById(userId: string): Promise<User | null> {
    const row = await prisma.user.findUnique({ where: { id: userId } });
    return row ? toUserModel(row) : null;
  }

  async getNextOrderCode(datePart: string): Promise<string> {
    const prefix = `DO-${datePart}-`;
    const rows = await prisma.dispatchOrder.findMany({
      where: {
        code: { startsWith: prefix },
      },
      select: { code: true },
    });

    let maxSeq = 0;
    for (const row of rows) {
      const suffix = Number.parseInt(row.code.slice(prefix.length), 10);
      if (Number.isFinite(suffix) && suffix > maxSeq) {
        maxSeq = suffix;
      }
    }

    return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
  }

  async findAllWithDetails(
    filter: DispatchOrderFilter = {}
  ): Promise<DispatchOrderAggregate[]> {
    const conditions: Prisma.DispatchOrderWhereInput[] = [];

    if (filter.operatorManagedHubId) {
      conditions.push({
        OR: [
          { fromHubId: filter.operatorManagedHubId },
          { toHubId: filter.operatorManagedHubId },
        ],
      });
    }
    if (filter.statuses && filter.statuses.length > 0) {
      conditions.push({ status: { in: filter.statuses } });
    }
    if (filter.hubId) {
      conditions.push({
        OR: [{ fromHubId: filter.hubId }, { toHubId: filter.hubId }],
      });
    }
    if (filter.fromHubId) {
      conditions.push({ fromHubId: filter.fromHubId });
    }
    if (filter.toHubId) {
      conditions.push({ toHubId: filter.toHubId });
    }

    const rows = await prisma.dispatchOrder.findMany({
      where: conditions.length > 0 ? { AND: conditions } : {},
      include: ORDER_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });

    return rows.map(toDispatchOrderAggregate);
  }

  async findAggregateById(idOrCode: string): Promise<DispatchOrderAggregate | null> {
    const row = await prisma.dispatchOrder.findFirst({
      where: {
        OR: [{ id: idOrCode }, { code: idOrCode }],
      },
      include: ORDER_INCLUDE,
    });
    return row ? toDispatchOrderAggregate(row) : null;
  }

  async createOrderWithItems(
    input: CreateDispatchOrderRecordInput
  ): Promise<DispatchOrderAggregate> {
    const created = await prisma.$transaction(async (tx) => {
      const vehicles = await tx.vehicle.findMany({
        where: { id: { in: input.vehicleIds } },
      });

      const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));
      const unavailable: string[] = [];
      for (const vId of input.vehicleIds) {
        const vehicle = vehicleMap.get(vId);
        if (
          !vehicle ||
          vehicle.currentHubId !== input.fromHubId ||
          vehicle.status !== VehicleStatus.AVAILABLE
        ) {
          unavailable.push(vehicle?.code ?? vId);
        }
      }

      if (unavailable.length > 0) {
        throw new BadRequestError(
          `Xe ${unavailable.join(', ')} không còn khả dụng tại Hub xuất phát, không thể điều phối.`,
          DispatchErrorCode.VEHICLE_UNAVAILABLE,
          unavailable
        );
      }

      const orderRow = await tx.dispatchOrder.create({
        data: {
          code: input.code,
          fromHubId: input.fromHubId,
          toHubId: input.toHubId,
          createdBy: input.createdBy,
          assignedTo: input.assignedTo,
          status: input.status,
          scheduledDeparture: input.scheduledDeparture,
          actualDeparture: null,
          completedAt: null,
          notes: input.notes,
          items: {
            create: input.vehicleIds.map((vehicleId) => ({ vehicleId })),
          },
        },
        include: ORDER_INCLUDE,
      });

      await tx.vehicle.updateMany({
        where: { id: { in: input.vehicleIds } },
        data: { status: VehicleStatus.RELOCATING },
      });

      // Re-fetch with updated vehicle statuses cleanly inside the transaction
      return tx.dispatchOrder.findUniqueOrThrow({
        where: { id: orderRow.id },
        include: ORDER_INCLUDE,
      });
    });

    return toDispatchOrderAggregate(created);
  }

  async acceptOrderTransition(
    orderId: string,
    actualDeparture: Date
  ): Promise<DispatchOrderAggregate | null> {
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.dispatchOrder.findFirst({
        where: { OR: [{ id: orderId }, { code: orderId }] },
        include: { items: true },
      });
      if (!existing) return null;

      if (
        existing.status !== DispatchOrderStatus.PENDING &&
        existing.status !== DispatchOrderStatus.ASSIGNED
      ) {
        throw new ConflictError(
          `Chỉ có thể nhận/bắt đầu vận chuyển lệnh đang ở trạng thái PENDING hoặc ASSIGNED (hiện tại: ${existing.status}).`,
          DispatchErrorCode.INVALID_DISPATCH_STATUS_TRANSITION
        );
      }

      const vehicleIds = existing.items.map((item) => item.vehicleId);
      if (vehicleIds.length > 0) {
        await tx.vehicle.updateMany({
          where: { id: { in: vehicleIds } },
          data: {
            status: VehicleStatus.RELOCATING,
            currentHubId: null,
            currentParkingSpaceId: null,
          },
        });
      }

      return tx.dispatchOrder.update({
        where: { id: existing.id },
        data: {
          status: DispatchOrderStatus.IN_TRANSIT,
          actualDeparture,
        },
        include: ORDER_INCLUDE,
      });
    });

    return updated ? toDispatchOrderAggregate(updated) : null;
  }

  async completeOrderTransition(
    orderId: string,
    actualDeparture: Date,
    completedAt: Date
  ): Promise<DispatchOrderAggregate | null> {
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.dispatchOrder.findFirst({
        where: { OR: [{ id: orderId }, { code: orderId }] },
        include: { items: true },
      });
      if (!existing) return null;

      if (
        existing.status !== DispatchOrderStatus.PENDING &&
        existing.status !== DispatchOrderStatus.ASSIGNED &&
        existing.status !== DispatchOrderStatus.IN_TRANSIT
      ) {
        throw new ConflictError(
          `Không thể hoàn tất lệnh điều phối đang ở trạng thái ${existing.status}.`,
          DispatchErrorCode.INVALID_DISPATCH_STATUS_TRANSITION
        );
      }

      const vehicleIds = existing.items.map((item) => item.vehicleId);
      if (vehicleIds.length > 0) {
        await tx.vehicle.updateMany({
          where: { id: { in: vehicleIds } },
          data: {
            currentHubId: existing.toHubId,
            currentParkingSpaceId: null,
            status: VehicleStatus.AVAILABLE,
          },
        });
      }

      return tx.dispatchOrder.update({
        where: { id: existing.id },
        data: {
          status: DispatchOrderStatus.COMPLETED,
          actualDeparture: existing.actualDeparture ?? actualDeparture,
          completedAt,
        },
        include: ORDER_INCLUDE,
      });
    });

    return updated ? toDispatchOrderAggregate(updated) : null;
  }

  async cancelOrderTransition(
    orderId: string,
    notes?: string | null
  ): Promise<DispatchOrderAggregate | null> {
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.dispatchOrder.findFirst({
        where: { OR: [{ id: orderId }, { code: orderId }] },
        include: { items: true },
      });
      if (!existing) return null;

      if (
        existing.status === DispatchOrderStatus.COMPLETED ||
        existing.status === DispatchOrderStatus.CANCELLED
      ) {
        throw new ConflictError(
          `Không thể hủy lệnh điều phối đã ở trạng thái ${existing.status}.`,
          DispatchErrorCode.INVALID_DISPATCH_STATUS_TRANSITION
        );
      }

      const wasInTransit = existing.status === DispatchOrderStatus.IN_TRANSIT;
      const vehicleIds = existing.items.map((item) => item.vehicleId);
      if (vehicleIds.length > 0) {
        await tx.vehicle.updateMany({
          where: { id: { in: vehicleIds } },
          data: {
            currentHubId: existing.fromHubId,
            ...(wasInTransit ? { currentParkingSpaceId: null } : {}),
            status: VehicleStatus.AVAILABLE,
          },
        });
      }

      return tx.dispatchOrder.update({
        where: { id: existing.id },
        data: {
          status: DispatchOrderStatus.CANCELLED,
          ...(notes !== undefined && notes !== null && notes.trim() !== ''
            ? { notes: notes.trim() }
            : {}),
        },
        include: ORDER_INCLUDE,
      });
    });

    return updated ? toDispatchOrderAggregate(updated) : null;
  }
}

export const dispatchPrismaRepository = new DispatchPrismaRepository();
export default dispatchPrismaRepository;
