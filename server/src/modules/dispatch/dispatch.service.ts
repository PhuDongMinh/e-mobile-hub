import {
  DispatchOrderStatus,
  HubStatus,
  Role,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import {
  DispatchErrorCode,
  HubErrorCode,
  SystemErrorCode,
} from '@e-mobile-hub/shared/domain/error-codes';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../core/errors/app.error.js';
import { AuthUserPayload } from '../../core/auth/auth.middleware.js';
import { eventBus } from '../../core/events/EventBus.js';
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
import {
  DispatchOrderAggregate,
  DispatchOrderFilter,
  IDispatchRepository,
  dispatchRepository,
} from './repository/index.js';

function formatOrderDatePart(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function toDispatchOrderDetailDto(
  aggregate: DispatchOrderAggregate
): DispatchOrderDetailDto {
  const { order, fromHub, toHub, assignee, items } = aggregate;
  const vehicles: DispatchOrderVehicleDto[] = items.map(
    ({ vehicle, vehicleType }) => ({
      id: vehicle.id,
      code: vehicle.code,
      vehicleTypeId: vehicle.vehicleTypeId,
      type: vehicleType?.category ?? 'E_BIKE',
      status: vehicle.status,
      currentBatterySoc: vehicle.currentBatterySoc,
    })
  );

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
    vehicleIds: items.map((entry) => entry.item.vehicleId),
    vehicles,
    createdAt: new Date(order.createdAt).toISOString(),
    updatedAt: new Date(order.updatedAt).toISOString(),
  };
}

export class DispatchService {
  constructor(
    private readonly dispatchRepo: IDispatchRepository = dispatchRepository
  ) {}

  private async resolveHubId(rawHubId: string): Promise<string> {
    const hub = await this.dispatchRepo.findHubById(rawHubId);
    return hub?.id ?? rawHubId;
  }

  private async assertOrderHubScope(
    order: DispatchOrder,
    actor?: AuthUserPayload
  ): Promise<void> {
    if (!actor) return;
    if (actor.role === Role.HUB_OPERATOR) {
      if (!actor.managedHubId) {
        throw new ForbiddenError(
          'Hub Operator chỉ được phép xem và thao tác trên lệnh điều phối liên quan đến Hub mình quản lý.',
          HubErrorCode.HUB_ACCESS_FORBIDDEN
        );
      }

      const managedHubId =
        actor.managedHubId === order.fromHubId || actor.managedHubId === order.toHubId
          ? actor.managedHubId
          : await this.resolveHubId(actor.managedHubId);

      if (order.fromHubId !== managedHubId && order.toHubId !== managedHubId) {
        throw new ForbiddenError(
          'Hub Operator chỉ được phép xem và thao tác trên lệnh điều phối liên quan đến Hub mình quản lý.',
          HubErrorCode.HUB_ACCESS_FORBIDDEN
        );
      }
    }
  }

  private async computeHubBalancesAndSuggestions(): Promise<{
    hubBalances: HubBalanceSummaryDto[];
    suggestedPairs: SuggestedDispatchPairDto[];
  }> {
    const [allHubs, allVehicles] = await Promise.all([
      this.dispatchRepo.findAllHubs(),
      this.dispatchRepo.findAllVehicles(),
    ]);

    const activeHubs = allHubs.filter((h) => h.status === HubStatus.ACTIVE);

    const hubBalances: HubBalanceSummaryDto[] = [];
    const availableVehicleMap = new Map<string, string[]>();

    for (const hub of activeHubs) {
      const available = allVehicles
        .filter(
          (v) => v.currentHubId === hub.id && v.status === VehicleStatus.AVAILABLE
        )
        .sort((a, b) => b.currentBatterySoc - a.currentBatterySoc);

      availableVehicleMap.set(
        hub.id,
        available.map((v) => v.id)
      );

      // Target ~12% of hub capacity (minimum 2 shared vehicles)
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
    if (!actor?.id) {
      throw new UnauthorizedError(
        'Vui lòng đăng nhập với tài khoản hợp lệ để tạo lệnh điều phối.',
        SystemErrorCode.UNAUTHORIZED
      );
    }

    const creator = await this.dispatchRepo.findUserById(actor.id);
    if (!creator) {
      throw new UnauthorizedError(
        'Tài khoản người tạo lệnh không tồn tại trong hệ thống.',
        SystemErrorCode.UNAUTHORIZED
      );
    }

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
    if (
      dto.scheduledDeparture !== undefined &&
      dto.scheduledDeparture !== null &&
      String(dto.scheduledDeparture).trim() !== ''
    ) {
      scheduledDate = new Date(dto.scheduledDeparture);
      if (isNaN(scheduledDate.getTime())) {
        throw new BadRequestError(
          'Thời gian khởi hành dự kiến (scheduledDeparture) không đúng định dạng ISO-8601.',
          DispatchErrorCode.INVALID_SCHEDULED_DEPARTURE
        );
      }
    }

    const assignedTo =
      dto.assignedTo !== undefined &&
      dto.assignedTo !== null &&
      String(dto.assignedTo).trim() !== ''
        ? String(dto.assignedTo).trim()
        : null;

    if (assignedTo) {
      const assignee = await this.dispatchRepo.findUserById(assignedTo);
      if (!assignee) {
        throw new NotFoundError(
          `Không tìm thấy nhân sự được phân công '${assignedTo}'.`,
          DispatchErrorCode.ASSIGNEE_NOT_FOUND
        );
      }
    }

    const notes =
      dto.notes !== undefined &&
      dto.notes !== null &&
      String(dto.notes).trim() !== ''
        ? String(dto.notes).trim()
        : null;

    const uniqueRequestedIds = [
      ...new Set(dto.vehicleIds.map((v) => String(v).trim()).filter(Boolean)),
    ];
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

    const datePart = formatOrderDatePart(scheduledDate);
    const code = await this.dispatchRepo.getNextOrderCode(datePart);

    const createdAggregate = await this.dispatchRepo.createOrderWithItems({
      code,
      fromHubId: fromHub.id,
      toHubId: toHub.id,
      createdBy: creator.id,
      assignedTo,
      status: DispatchOrderStatus.PENDING,
      scheduledDeparture: scheduledDate,
      notes,
      vehicleIds: resolvedVehicleIds,
    });

    const detail = toDispatchOrderDetailDto(createdAggregate);

    eventBus?.emit?.('dispatch.assignmentChanged', {
      orderId: detail.id,
      code: detail.code,
      orderStatus: detail.status,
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
    const rawStatusTokens = query.status
      ? query.status
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      : [];

    const validStatuses = rawStatusTokens.filter((token): token is DispatchOrderStatus =>
      Object.values(DispatchOrderStatus).includes(token as DispatchOrderStatus)
    );

    const [hubFilter, fromHubFilter, toHubFilter, operatorManagedHubId] =
      await Promise.all([
        query.hubId ? this.resolveHubId(query.hubId) : Promise.resolve(undefined),
        query.fromHubId ? this.resolveHubId(query.fromHubId) : Promise.resolve(undefined),
        query.toHubId ? this.resolveHubId(query.toHubId) : Promise.resolve(undefined),
        actor?.role === Role.HUB_OPERATOR && actor.managedHubId
          ? this.resolveHubId(actor.managedHubId)
          : Promise.resolve(undefined),
      ]);

    let items: DispatchOrderDetailDto[];
    if (rawStatusTokens.length > 0 && validStatuses.length === 0) {
      // Requested status token(s) are not valid enum values -> cleanly return empty list
      items = [];
    } else if (actor?.role === Role.HUB_OPERATOR && !operatorManagedHubId) {
      items = [];
    } else {
      const filter: DispatchOrderFilter = {
        ...(validStatuses.length > 0 ? { statuses: validStatuses } : {}),
        ...(hubFilter !== undefined ? { hubId: hubFilter } : {}),
        ...(fromHubFilter !== undefined ? { fromHubId: fromHubFilter } : {}),
        ...(toHubFilter !== undefined ? { toHubId: toHubFilter } : {}),
        ...(operatorManagedHubId !== undefined ? { operatorManagedHubId } : {}),
      };
      const aggregates = await this.dispatchRepo.findAllWithDetails(filter);
      items = aggregates.map(toDispatchOrderDetailDto);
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
    const aggregate = await this.dispatchRepo.findAggregateById(orderId);
    if (!aggregate) {
      throw new NotFoundError(
        `Không tìm thấy lệnh điều phối '${orderId}'.`,
        DispatchErrorCode.DISPATCH_ORDER_NOT_FOUND
      );
    }

    await this.assertOrderHubScope(aggregate.order, actor);
    return toDispatchOrderDetailDto(aggregate);
  }

  /**
   * UI-13: POST /api/v1/dispatch-orders/:orderId/accept
   * Start transport -> status becomes IN_TRANSIT
   */
  async acceptDispatchOrder(
    orderId: string,
    actor?: AuthUserPayload
  ): Promise<DispatchOrderDetailDto> {
    const existing = await this.dispatchRepo.findAggregateById(orderId);
    if (!existing) {
      throw new NotFoundError(
        `Không tìm thấy lệnh điều phối '${orderId}'.`,
        DispatchErrorCode.DISPATCH_ORDER_NOT_FOUND
      );
    }

    await this.assertOrderHubScope(existing.order, actor);

    const updated = await this.dispatchRepo.acceptOrderTransition(
      existing.order.id,
      new Date()
    );
    if (!updated) {
      throw new NotFoundError(
        `Không tìm thấy lệnh điều phối '${orderId}'.`,
        DispatchErrorCode.DISPATCH_ORDER_NOT_FOUND
      );
    }

    eventBus?.emit?.('dispatch.assignmentChanged', {
      orderId: updated.order.id,
      code: updated.order.code,
      orderStatus: DispatchOrderStatus.IN_TRANSIT,
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: updated.order.fromHubId });

    return toDispatchOrderDetailDto(updated);
  }

  /**
   * UI-13: POST /api/v1/dispatch-orders/:orderId/complete
   * Complete delivery -> status becomes COMPLETED, vehicles arrive at toHubId as AVAILABLE
   */
  async completeDispatchOrder(
    orderId: string,
    actor?: AuthUserPayload
  ): Promise<DispatchOrderDetailDto> {
    const existing = await this.dispatchRepo.findAggregateById(orderId);
    if (!existing) {
      throw new NotFoundError(
        `Không tìm thấy lệnh điều phối '${orderId}'.`,
        DispatchErrorCode.DISPATCH_ORDER_NOT_FOUND
      );
    }

    await this.assertOrderHubScope(existing.order, actor);

    const now = new Date();
    const updated = await this.dispatchRepo.completeOrderTransition(
      existing.order.id,
      existing.order.actualDeparture ?? now,
      now
    );
    if (!updated) {
      throw new NotFoundError(
        `Không tìm thấy lệnh điều phối '${orderId}'.`,
        DispatchErrorCode.DISPATCH_ORDER_NOT_FOUND
      );
    }

    eventBus?.emit?.('dispatch.assignmentChanged', {
      orderId: updated.order.id,
      code: updated.order.code,
      orderStatus: DispatchOrderStatus.COMPLETED,
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: updated.order.fromHubId });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: updated.order.toHubId });

    return toDispatchOrderDetailDto(updated);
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
    const existing = await this.dispatchRepo.findAggregateById(orderId);
    if (!existing) {
      throw new NotFoundError(
        `Không tìm thấy lệnh điều phối '${orderId}'.`,
        DispatchErrorCode.DISPATCH_ORDER_NOT_FOUND
      );
    }

    await this.assertOrderHubScope(existing.order, actor);

    const updated = await this.dispatchRepo.cancelOrderTransition(
      existing.order.id,
      notes ?? null
    );
    if (!updated) {
      throw new NotFoundError(
        `Không tìm thấy lệnh điều phối '${orderId}'.`,
        DispatchErrorCode.DISPATCH_ORDER_NOT_FOUND
      );
    }

    eventBus?.emit?.('dispatch.assignmentChanged', {
      orderId: updated.order.id,
      code: updated.order.code,
      orderStatus: DispatchOrderStatus.CANCELLED,
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: updated.order.fromHubId });

    return toDispatchOrderDetailDto(updated);
  }
}

export const dispatchService = new DispatchService();
export default dispatchService;
