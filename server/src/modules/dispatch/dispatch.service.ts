import {
  DispatchOrderStatus,
  HubStatus,
  Role,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import {
  DispatchErrorCode,
  HubErrorCode,
} from '@e-mobile-hub/shared/domain/error-codes';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../core/errors/app.error.js';
import { AuthUserPayload } from '../../core/auth/auth.middleware.js';
import { eventBus } from '../../core/events/EventBus.js';
import { normalizeHubId } from '../hubs/repository/hubs.prisma.repo.js';
import { DispatchOrder } from './dispatch.model.js';
import {
  CreateDispatchOrderRequestDto,
  CreateDispatchOrderResponseDto,
  DispatchOrderDetailDto,
  DispatchOrderVehicleDto,
  HubBalanceSummaryDto,
  ListDispatchOrdersQueryDto,
  ListDispatchOrdersResponseDto,
  SuggestedDispatchPairDto,
} from './dispatch.dto.js';
import { IDispatchRepository } from './repository/dispatch.repo.js';
import { dispatchMockRepository } from './repository/dispatch.mock.repo.js';

function formatOrderDatePart(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export class DispatchService {
  constructor(
    private readonly dispatchRepo: IDispatchRepository = dispatchMockRepository
  ) {}

  private assertOrderHubScope(order: DispatchOrder, actor?: AuthUserPayload): void {
    if (!actor) return;
    if (actor.role === Role.HUB_OPERATOR) {
      const managedHubId = actor.managedHubId
        ? normalizeHubId(actor.managedHubId)
        : null;
      if (
        !managedHubId ||
        (order.fromHubId !== managedHubId && order.toHubId !== managedHubId)
      ) {
        throw new ForbiddenError(
          'Hub Operator chỉ được phép xem và thao tác trên lệnh điều phối liên quan đến Hub mình quản lý.',
          HubErrorCode.HUB_ACCESS_FORBIDDEN
        );
      }
    }
  }

  private async buildOrderDetailDto(
    order: DispatchOrder
  ): Promise<DispatchOrderDetailDto> {
    const [fromHub, toHub, assignee, items, vehicleTypes] = await Promise.all([
      this.dispatchRepo.findHubById(order.fromHubId),
      this.dispatchRepo.findHubById(order.toHubId),
      order.assignedTo
        ? this.dispatchRepo.findUserById(order.assignedTo)
        : Promise.resolve(null),
      this.dispatchRepo.findItemsByOrderId(order.id),
      this.dispatchRepo.getVehicleTypes(),
    ]);

    const vehicles: DispatchOrderVehicleDto[] = [];
    for (const item of items) {
      const vehicle = await this.dispatchRepo.findVehicleByIdOrCode(item.vehicleId);
      if (vehicle) {
        const vType = vehicleTypes.find((t) => t.id === vehicle.vehicleTypeId);
        vehicles.push({
          id: vehicle.id,
          code: vehicle.code,
          vehicleTypeId: vehicle.vehicleTypeId,
          type: vType?.category ?? 'E_BIKE',
          status: vehicle.status,
          currentBatterySoc: vehicle.currentBatterySoc,
        });
      }
    }

    return {
      id: order.id,
      code: order.code,
      orderStatus: order.status,
      status: order.status,
      fromHubId: order.fromHubId,
      fromHubName: fromHub?.name ?? order.fromHubId,
      toHubId: order.toHubId,
      toHubName: toHub?.name ?? order.toHubId,
      createdBy: order.createdBy,
      assignedTo: order.assignedTo ?? null,
      assignedToName: assignee?.fullName ?? null,
      scheduledDeparture: new Date(order.scheduledDeparture).toISOString(),
      actualDeparture: order.actualDeparture
        ? new Date(order.actualDeparture).toISOString()
        : null,
      completedAt: order.completedAt
        ? new Date(order.completedAt).toISOString()
        : null,
      notes: order.notes ?? null,
      vehicleCount: items.length,
      vehicleIds: items.map((i) => i.vehicleId),
      vehicles,
      createdAt: new Date(order.createdAt).toISOString(),
      updatedAt: new Date(order.updatedAt).toISOString(),
    };
  }

  private async computeHubBalancesAndSuggestions(): Promise<{
    hubBalances: HubBalanceSummaryDto[];
    suggestedPairs: SuggestedDispatchPairDto[];
  }> {
    const hubs = (await this.dispatchRepo.findAllHubs()).filter(
      (h) => h.status === HubStatus.ACTIVE
    );

    const hubBalances: HubBalanceSummaryDto[] = [];
    const availableVehicleMap = new Map<string, string[]>();

    for (const hub of hubs) {
      const vehicles = await this.dispatchRepo.findVehiclesByHubId(hub.id);
      const available = vehicles
        .filter((v) => v.status === VehicleStatus.AVAILABLE)
        .sort((a, b) => b.currentBatterySoc - a.currentBatterySoc);

      availableVehicleMap.set(
        hub.id,
        available.map((v) => v.id)
      );

      // Target ~3 shared vehicles per hub in demo fleet
      const targetVehicles = Math.max(2, Math.round(hub.totalParkingCapacity * 0.12));
      const delta = available.length - targetVehicles;
      const balanceStatus: 'SURPLUS' | 'BALANCED' | 'DEFICIT' =
        delta > 0 ? 'SURPLUS' : delta < 0 ? 'DEFICIT' : 'BALANCED';

      hubBalances.push({
        hubId: hub.id,
        name: hub.name,
        availableVehicles: available.length,
        totalParkingCapacity: hub.totalParkingCapacity,
        targetVehicles,
        delta,
        balanceStatus,
      });
    }

    const surplusHubs = [...hubBalances]
      .filter((h) => h.delta > 0)
      .sort((a, b) => b.delta - a.delta);
    const deficitHubs = [...hubBalances]
      .filter((h) => h.delta < 0)
      .sort((a, b) => a.delta - b.delta);

    const suggestedPairs: SuggestedDispatchPairDto[] = [];
    for (const fromHub of surplusHubs) {
      for (const toHub of deficitHubs) {
        const count = Math.min(fromHub.delta, Math.abs(toHub.delta));
        if (count > 0) {
          const candidateIds = (availableVehicleMap.get(fromHub.hubId) || []).slice(
            0,
            count
          );
          suggestedPairs.push({
            fromHubId: fromHub.hubId,
            fromHubName: fromHub.name,
            toHubId: toHub.hubId,
            toHubName: toHub.name,
            suggestedVehicleCount: candidateIds.length,
            availableVehicleIds: candidateIds,
            reason: `${fromHub.name} đang dư ${fromHub.delta} xe trong khi ${toHub.name} thiếu ${Math.abs(
              toHub.delta
            )} xe so với định mức.`,
          });
        }
      }
    }

    return { hubBalances, suggestedPairs };
  }

  /**
   * UI-13 Section 3.1: POST /api/v1/dispatch-orders
   * Create a new vehicle dispatch order (SYSTEM_OPERATOR)
   */
  async createDispatchOrder(
    dto: CreateDispatchOrderRequestDto,
    actor?: AuthUserPayload
  ): Promise<CreateDispatchOrderResponseDto> {
    if (
      !dto.fromHubId ||
      !dto.toHubId ||
      !Array.isArray(dto.vehicleIds) ||
      dto.vehicleIds.length === 0
    ) {
      throw new BadRequestError(
        'Vui lòng cung cấp đầy đủ fromHubId, toHubId và danh sách vehicleIds cần điều phối.',
        DispatchErrorCode.MISSING_REQUIRED_FIELDS
      );
    }

    const fromHub = await this.dispatchRepo.findHubById(dto.fromHubId);
    if (!fromHub) {
      throw new NotFoundError(
        `Không tìm thấy Hub xuất phát '${dto.fromHubId}'.`,
        DispatchErrorCode.HUB_NOT_FOUND
      );
    }

    const toHub = await this.dispatchRepo.findHubById(dto.toHubId);
    if (!toHub) {
      throw new NotFoundError(
        `Không tìm thấy Hub đích '${dto.toHubId}'.`,
        DispatchErrorCode.HUB_NOT_FOUND
      );
    }

    if (fromHub.id === toHub.id) {
      throw new BadRequestError(
        'Hub xuất phát và Hub đích không được trùng nhau.',
        DispatchErrorCode.SAME_ORIGIN_AND_DESTINATION
      );
    }

    let scheduledDate = new Date();
    if (dto.scheduledDeparture !== undefined && dto.scheduledDeparture !== null && String(dto.scheduledDeparture).trim() !== '') {
      scheduledDate = new Date(dto.scheduledDeparture);
      if (isNaN(scheduledDate.getTime())) {
        throw new BadRequestError(
          'Thời gian khởi hành dự kiến (scheduledDeparture) không đúng định dạng ISO-8601.',
          DispatchErrorCode.INVALID_SCHEDULED_DEPARTURE
        );
      }
    }

    if (dto.assignedTo) {
      const assignee = await this.dispatchRepo.findUserById(dto.assignedTo);
      if (!assignee) {
        throw new NotFoundError(
          `Không tìm thấy nhân sự được phân công '${dto.assignedTo}'.`,
          DispatchErrorCode.ASSIGNEE_NOT_FOUND
        );
      }
    }

    const uniqueRequestedIds = [...new Set(dto.vehicleIds.map((v) => String(v).trim()).filter(Boolean))];
    if (uniqueRequestedIds.length === 0) {
      throw new BadRequestError(
        'Danh sách vehicleIds không được rỗng.',
        DispatchErrorCode.MISSING_REQUIRED_FIELDS
      );
    }

    const resolvedVehicleIds: string[] = [];
    const unavailableRawIds: string[] = [];
    const unavailableCodes: string[] = [];

    for (const rawId of uniqueRequestedIds) {
      const vehicle = await this.dispatchRepo.findVehicleByIdOrCode(rawId);
      if (
        !vehicle ||
        vehicle.currentHubId !== fromHub.id ||
        vehicle.status !== VehicleStatus.AVAILABLE
      ) {
        unavailableRawIds.push(rawId);
        unavailableCodes.push(vehicle?.code ?? rawId);
      } else {
        resolvedVehicleIds.push(vehicle.id);
      }
    }

    if (unavailableRawIds.length > 0) {
      throw new BadRequestError(
        `Xe ${unavailableCodes.join(', ')} đang được sử dụng hoặc không khả dụng tại ${fromHub.name}, không thể điều phối.`,
        DispatchErrorCode.VEHICLE_UNAVAILABLE,
        unavailableRawIds
      );
    }

    const existingOrders = await this.dispatchRepo.findAll();
    const datePart = formatOrderDatePart(scheduledDate);
    const seq = String(existingOrders.length + 1).padStart(3, '0');
    const code = `DO-${datePart}-${seq}`;

    const createdOrder = await this.dispatchRepo.create({
      code,
      fromHubId: fromHub.id,
      toHubId: toHub.id,
      createdBy: actor?.id ?? 'user-system-operator-1',
      assignedTo: dto.assignedTo ?? null,
      status: DispatchOrderStatus.PENDING,
      scheduledDeparture: scheduledDate,
      notes: dto.notes ?? null,
    });

    await this.dispatchRepo.createOrderItems(createdOrder.id, resolvedVehicleIds);

    // Lock vehicles in RELOCATING status so they cannot be reserved or double-dispatched
    for (const vId of resolvedVehicleIds) {
      await this.dispatchRepo.updateVehicle(vId, {
        status: VehicleStatus.RELOCATING,
      });
    }

    const detail = await this.buildOrderDetailDto(createdOrder);

    eventBus?.emit?.('dispatch.assignmentChanged', {
      orderId: createdOrder.id,
      code: createdOrder.code,
      orderStatus: createdOrder.status,
      fromHubId: fromHub.id,
      toHubId: toHub.id,
      vehicleIds: resolvedVehicleIds,
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: fromHub.id });

    return {
      success: true,
      status: 'success',
      message: 'Lệnh điều phối được tạo thành công',
      data: detail,
    };
  }

  /**
   * UI-13: GET /api/v1/dispatch-orders
   * List dispatch orders + hub balances + suggested redistribution pairs
   */
  async listDispatchOrders(
    query: ListDispatchOrdersQueryDto = {},
    actor?: AuthUserPayload
  ): Promise<ListDispatchOrdersResponseDto> {
    const allOrders = await this.dispatchRepo.findAll();

    const statusFilters = query.status
      ? query.status
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      : [];
    const hubFilter = query.hubId ? normalizeHubId(query.hubId) : undefined;
    const fromHubFilter = query.fromHubId
      ? normalizeHubId(query.fromHubId)
      : undefined;
    const toHubFilter = query.toHubId ? normalizeHubId(query.toHubId) : undefined;
    const operatorManagedHubId =
      actor?.role === Role.HUB_OPERATOR && actor.managedHubId
        ? normalizeHubId(actor.managedHubId)
        : undefined;

    const filtered = allOrders
      .filter((order) => {
        if (
          operatorManagedHubId &&
          order.fromHubId !== operatorManagedHubId &&
          order.toHubId !== operatorManagedHubId
        ) {
          return false;
        }
        if (statusFilters.length > 0 && !statusFilters.includes(order.status)) {
          return false;
        }
        if (
          hubFilter &&
          order.fromHubId !== hubFilter &&
          order.toHubId !== hubFilter
        ) {
          return false;
        }
        if (fromHubFilter && order.fromHubId !== fromHubFilter) {
          return false;
        }
        if (toHubFilter && order.toHubId !== toHubFilter) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

    const items: DispatchOrderDetailDto[] = [];
    for (const order of filtered) {
      items.push(await this.buildOrderDetailDto(order));
    }

    const { hubBalances, suggestedPairs } =
      await this.computeHubBalancesAndSuggestions();

    return {
      success: true,
      status: 'success',
      data: {
        items,
        totalItems: items.length,
        hubBalances,
        suggestedPairs,
      },
    };
  }

  /**
   * UI-13: GET /api/v1/dispatch-orders/:orderId
   */
  async getDispatchOrderById(
    orderId: string,
    actor?: AuthUserPayload
  ): Promise<DispatchOrderDetailDto> {
    const order = await this.dispatchRepo.findById(orderId);
    if (!order) {
      throw new NotFoundError(
        `Không tìm thấy lệnh điều phối '${orderId}'.`,
        DispatchErrorCode.DISPATCH_ORDER_NOT_FOUND
      );
    }

    this.assertOrderHubScope(order, actor);
    return this.buildOrderDetailDto(order);
  }

  /**
   * UI-13: POST /api/v1/dispatch-orders/:orderId/accept
   * Start transport -> status becomes IN_TRANSIT
   */
  async acceptDispatchOrder(
    orderId: string,
    actor?: AuthUserPayload
  ): Promise<DispatchOrderDetailDto> {
    const order = await this.dispatchRepo.findById(orderId);
    if (!order) {
      throw new NotFoundError(
        `Không tìm thấy lệnh điều phối '${orderId}'.`,
        DispatchErrorCode.DISPATCH_ORDER_NOT_FOUND
      );
    }

    this.assertOrderHubScope(order, actor);

    if (order.status !== DispatchOrderStatus.PENDING) {
      throw new ConflictError(
        `Chỉ có thể nhận/bắt đầu vận chuyển lệnh đang ở trạng thái PENDING (hiện tại: ${order.status}).`,
        DispatchErrorCode.INVALID_DISPATCH_STATUS_TRANSITION
      );
    }

    const updated = await this.dispatchRepo.update(order.id, {
      status: DispatchOrderStatus.IN_TRANSIT,
      actualDeparture: new Date(),
    });

    const items = await this.dispatchRepo.findItemsByOrderId(order.id);
    for (const item of items) {
      await this.dispatchRepo.updateVehicle(item.vehicleId, {
        status: VehicleStatus.RELOCATING,
        currentHubId: null,
        currentParkingSpaceId: null,
      });
    }

    eventBus?.emit?.('dispatch.assignmentChanged', {
      orderId: order.id,
      code: order.code,
      orderStatus: DispatchOrderStatus.IN_TRANSIT,
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: order.fromHubId });

    return this.buildOrderDetailDto(updated!);
  }

  /**
   * UI-13: POST /api/v1/dispatch-orders/:orderId/complete
   * Complete delivery -> status becomes COMPLETED, vehicles arrive at toHubId as AVAILABLE
   */
  async completeDispatchOrder(
    orderId: string,
    actor?: AuthUserPayload
  ): Promise<DispatchOrderDetailDto> {
    const order = await this.dispatchRepo.findById(orderId);
    if (!order) {
      throw new NotFoundError(
        `Không tìm thấy lệnh điều phối '${orderId}'.`,
        DispatchErrorCode.DISPATCH_ORDER_NOT_FOUND
      );
    }

    this.assertOrderHubScope(order, actor);

    if (
      order.status !== DispatchOrderStatus.PENDING &&
      order.status !== DispatchOrderStatus.IN_TRANSIT
    ) {
      throw new ConflictError(
        `Không thể hoàn tất lệnh điều phối đang ở trạng thái ${order.status}.`,
        DispatchErrorCode.INVALID_DISPATCH_STATUS_TRANSITION
      );
    }

    const now = new Date();
    const updated = await this.dispatchRepo.update(order.id, {
      status: DispatchOrderStatus.COMPLETED,
      actualDeparture: order.actualDeparture ?? now,
      completedAt: now,
    });

    const items = await this.dispatchRepo.findItemsByOrderId(order.id);
    for (const item of items) {
      await this.dispatchRepo.updateVehicle(item.vehicleId, {
        currentHubId: order.toHubId,
        currentParkingSpaceId: null,
        status: VehicleStatus.AVAILABLE,
      });
    }

    eventBus?.emit?.('dispatch.assignmentChanged', {
      orderId: order.id,
      code: order.code,
      orderStatus: DispatchOrderStatus.COMPLETED,
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: order.fromHubId });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: order.toHubId });

    return this.buildOrderDetailDto(updated!);
  }

  /**
   * UI-13: PATCH /api/v1/dispatch-orders/:orderId/cancel & POST /api/v1/dispatch-orders/:orderId/reject
   * Cancel / Reject order -> status becomes CANCELLED, vehicles return to AVAILABLE at fromHubId
   */
  async cancelDispatchOrder(
    orderId: string,
    notes?: string,
    actor?: AuthUserPayload
  ): Promise<DispatchOrderDetailDto> {
    const order = await this.dispatchRepo.findById(orderId);
    if (!order) {
      throw new NotFoundError(
        `Không tìm thấy lệnh điều phối '${orderId}'.`,
        DispatchErrorCode.DISPATCH_ORDER_NOT_FOUND
      );
    }

    this.assertOrderHubScope(order, actor);

    if (
      order.status === DispatchOrderStatus.COMPLETED ||
      order.status === DispatchOrderStatus.CANCELLED
    ) {
      throw new ConflictError(
        `Không thể hủy lệnh điều phối đã ở trạng thái ${order.status}.`,
        DispatchErrorCode.INVALID_DISPATCH_STATUS_TRANSITION
      );
    }

    const updated = await this.dispatchRepo.update(order.id, {
      status: DispatchOrderStatus.CANCELLED,
      ...(notes ? { notes } : {}),
    });

    const items = await this.dispatchRepo.findItemsByOrderId(order.id);
    for (const item of items) {
      await this.dispatchRepo.updateVehicle(item.vehicleId, {
        currentHubId: order.fromHubId,
        status: VehicleStatus.AVAILABLE,
      });
    }

    eventBus?.emit?.('dispatch.assignmentChanged', {
      orderId: order.id,
      code: order.code,
      orderStatus: DispatchOrderStatus.CANCELLED,
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: order.fromHubId });

    return this.buildOrderDetailDto(updated!);
  }
}

export const dispatchService = new DispatchService();
export default dispatchService;
