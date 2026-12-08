import {
  DispatchOrderStatus,
  HubStatus,
  Role,
  VehicleCategory,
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
import { generateUniqueEntityCode } from '../../core/utils/code-generator.util.js';
// ADDED: Use shared accelerated systemClock for dispatch order timestamps
import { systemClock } from '../../core/time/system-clock.js';
import { normalizeHubId } from '../hubs/repository/hubs.prisma.repo.js';
import { Vehicle, VehicleType } from '../vehicles/vehicle.model.js';
import { DispatchOrder, DispatchOrderItem } from './dispatch.model.js';
import {
  AcceptDispatchOrderRequestDto,
  CompleteDispatchOrderRequestDto,
  CreateDispatchOrderRequestDto,
  CreateDispatchOrderResponseDto,
  DispatchOrderDetailDto,
  DispatchOrderVehicleDto,
  DispatchUiStatus,
  HubBalanceSummaryDto,
  ListDispatchOrdersQueryDto,
  ListDispatchOrdersResponseDto,
  SuggestedDispatchPairDto,
} from './dispatch.dto.js';
import { IDispatchRepository } from './repository/dispatch.repo.js';
import { dispatchPrismaRepository } from './repository/dispatch.prisma.repo.js';

function formatHubCode(hubId: string): string {
  const match = /^hub-(\d+)$/i.exec(hubId);
  if (match) return `HUB-${String(Number(match[1])).padStart(2, '0')}`;
  if (/^HUB-\d+$/i.test(hubId)) return hubId.toUpperCase();
  return hubId.toUpperCase();
}

const CATEGORY_TO_KIND: Record<string, string> = {
  [VehicleCategory.E_BIKE]: 'E-bike',
  [VehicleCategory.E_MOTORCYCLE]: 'E-motorcycle',
  [VehicleCategory.E_MOPED]: 'E-moped',
};

function normalizeRequestedCategory(raw?: string | null): string | null {
  if (!raw) return null;
  const norm = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!norm || norm === 'ALL' || norm === 'ANY' || norm === 'VEHICLE') return null;
  if (norm === 'E_BIKE' || norm === 'EBIKE' || norm === 'TYPE_1') {
    return VehicleCategory.E_BIKE;
  }
  if (norm === 'E_MOTORCYCLE' || norm === 'EMOTORCYCLE' || norm === 'TYPE_2') {
    return VehicleCategory.E_MOTORCYCLE;
  }
  if (
    norm === 'E_MOPED' ||
    norm === 'EMOPED' ||
    norm === 'E_SCOOTER' ||
    norm === 'ESCOOTER' ||
    norm === 'TYPE_3'
  ) {
    return VehicleCategory.E_MOPED;
  }
  return norm;
}

interface ParsedOrderMetadata {
  isRejected: boolean;
  isPartial: boolean;
  deliveredCount: number | null;
  requestedCount: number | null;
  shortReason: string | null;
  cleanNotes: string | null;
}

function parseOrderNotesMetadata(
  notes: string | null | undefined,
  itemCount: number,
  status: DispatchOrderStatus
): ParsedOrderMetadata {
  const raw = (notes ?? '').trim();
  if (!raw) {
    return {
      isRejected: false,
      isPartial: false,
      deliveredCount: status === DispatchOrderStatus.COMPLETED ? itemCount : 0,
      requestedCount: itemCount,
      shortReason: null,
      cleanNotes: null,
    };
  }

  // Format: [PARTIAL:delivered/requested|reason] optional note
  const partialMatch = /^\[PARTIAL:(\d+)\/(\d+)(?:\|([^\]]*))?\]\s*(.*)$/i.exec(raw);
  if (partialMatch) {
    const delivered = Number(partialMatch[1]);
    const requested = Number(partialMatch[2]) || itemCount;
    const reason = partialMatch[3]?.trim() || null;
    const extra = partialMatch[4]?.trim() || null;
    return {
      isRejected: false,
      isPartial: delivered < requested,
      deliveredCount: delivered,
      requestedCount: requested,
      shortReason: reason,
      cleanNotes: extra ?? reason,
    };
  }

  // Format: [REJECTED] reason
  const rejectedMatch = /^\[REJECTED\]\s*(.*)$/i.exec(raw);
  if (rejectedMatch) {
    const reason = rejectedMatch[1]?.trim() || 'Rejected by hub operator';
    return {
      isRejected: true,
      isPartial: false,
      deliveredCount: 0,
      requestedCount: itemCount,
      shortReason: reason,
      cleanNotes: reason,
    };
  }

  return {
    isRejected: false,
    isPartial: false,
    deliveredCount: status === DispatchOrderStatus.COMPLETED ? itemCount : 0,
    requestedCount: itemCount,
    shortReason: null,
    cleanNotes: raw,
  };
}

function deriveUiStatus(
  status: DispatchOrderStatus,
  meta: ParsedOrderMetadata
): DispatchUiStatus {
  if (status === DispatchOrderStatus.PENDING) return 'awaiting';
  if (status === DispatchOrderStatus.IN_TRANSIT) return 'transit';
  if (status === DispatchOrderStatus.COMPLETED) {
    return meta.isPartial ? 'partial' : 'completed';
  }
  if (status === DispatchOrderStatus.CANCELLED) {
    return meta.isRejected ? 'rejected' : 'cancelled';
  }
  return 'awaiting';
}

export class DispatchService {
  constructor(
    private readonly dispatchRepo: IDispatchRepository = dispatchPrismaRepository
  ) {}

  private assertOrderHubScope(
    order: DispatchOrder,
    actor?: AuthUserPayload
  ): void {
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

  private async assertOrderVehiclesNotCharging(
    items: DispatchOrderItem[]
  ): Promise<void> {
    const chargingBlockedCodes: string[] = [];
    for (const item of items) {
      const v = await this.dispatchRepo.findVehicleByIdOrCode(item.vehicleId);
      if (v && v.status === VehicleStatus.CHARGING) {
        chargingBlockedCodes.push(v.code ?? v.id);
      }
    }
    if (chargingBlockedCodes.length > 0) {
      throw new ConflictError(
        `Xe ${chargingBlockedCodes.join(', ')} đang cắm sạc (CHARGING). Vui lòng ngắt sạc trước khi xuất bến điều phối.`,
        DispatchErrorCode.INVALID_DISPATCH_STATUS_TRANSITION
      );
    }
  }

  private async getOperatorMap(): Promise<Map<string, string>> {
    const users = this.dispatchRepo.findAllUsers
      ? await this.dispatchRepo.findAllUsers()
      : [];
    return new Map(
      users
        .filter((u) => u.role === Role.HUB_OPERATOR && u.managedHubId)
        .map((u) => [normalizeHubId(u.managedHubId as string), u.fullName])
    );
  }

  private async buildOrderDetailDto(
    order: DispatchOrder,
    operatorByHub?: Map<string, string>
  ): Promise<DispatchOrderDetailDto> {
    const [fromHub, toHub, assignee, items, vehicleTypes, opMap] =
      await Promise.all([
        this.dispatchRepo.findHubById(order.fromHubId),
        this.dispatchRepo.findHubById(order.toHubId),
        order.assignedTo
          ? this.dispatchRepo.findUserById(order.assignedTo)
          : Promise.resolve(null),
        this.dispatchRepo.findItemsByOrderId(order.id),
        this.dispatchRepo.getVehicleTypes(),
        operatorByHub
          ? Promise.resolve(operatorByHub)
          : this.getOperatorMap(),
      ]);

    const vehicles: DispatchOrderVehicleDto[] = [];
    for (const item of items) {
      const vehicle = await this.dispatchRepo.findVehicleByIdOrCode(
        item.vehicleId
      );
      if (vehicle) {
        const vType = vehicleTypes.find(
          (t: VehicleType) => t.id === vehicle.vehicleTypeId
        );
        const category = vType?.category ?? VehicleCategory.E_BIKE;
        vehicles.push({
          id: vehicle.id,
          code: vehicle.code,
          vehicleTypeId: vehicle.vehicleTypeId,
          type: category,
          kind: CATEGORY_TO_KIND[category] ?? 'E-bike',
          status: vehicle.status,
          currentBatterySoc: vehicle.currentBatterySoc,
        });
      }
    }

    const meta = parseOrderNotesMetadata(
      order.notes,
      items.length,
      order.status
    );
    const uiStatus = deriveUiStatus(order.status, meta);
    const primaryKind = vehicles[0]?.kind ?? 'E-bike';
    const requestedCount = meta.requestedCount ?? items.length;
    const deliveredCount =
      meta.deliveredCount ??
      (order.status === DispatchOrderStatus.COMPLETED ? items.length : 0);

    return {
      id: order.id,
      code: order.code,
      orderStatus: order.status,
      status: order.status,
      uiStatus,
      fromHubId: order.fromHubId,
      fromHubCode: formatHubCode(order.fromHubId),
      fromHubName: fromHub?.name ?? order.fromHubId,
      toHubId: order.toHubId,
      toHubCode: formatHubCode(order.toHubId),
      toHubName: toHub?.name ?? order.toHubId,
      createdBy: order.createdBy,
      assignedTo: order.assignedTo ?? null,
      assignedToName: assignee?.fullName ?? null,
      hubOperatorName: opMap.get(normalizeHubId(order.fromHubId)) ?? null,
      scheduledDeparture: new Date(order.scheduledDeparture).toISOString(),
      actualDeparture: order.actualDeparture
        ? new Date(order.actualDeparture).toISOString()
        : null,
      completedAt: order.completedAt
        ? new Date(order.completedAt).toISOString()
        : null,
      notes: meta.cleanNotes,
      shortReason: meta.shortReason,
      vehicleKind: primaryKind,
      vehicleCount: items.length,
      requestedCount,
      deliveredCount,
      isPartial: meta.isPartial,
      vehicleIds: items.map((i) => i.vehicleId),
      vehicles,
      createdAt: new Date(order.createdAt).toISOString(),
      updatedAt: new Date(order.updatedAt).toISOString(),
    };
  }

  /**
   * Computes live Hub Load Balancing metrics and greedy surplus->deficit suggestions
   */
  async computeHubBalancesAndSuggestions(): Promise<{
    hubBalances: HubBalanceSummaryDto[];
    suggestedPairs: SuggestedDispatchPairDto[];
  }> {
    const [allHubs, vehicleTypes, operatorByHub] = await Promise.all([
      this.dispatchRepo.findAllHubs(),
      this.dispatchRepo.getVehicleTypes(),
      this.getOperatorMap(),
    ]);

    const hubs = allHubs.filter((h) => h.status === HubStatus.ACTIVE);
    const typeCategoryMap = new Map(
      vehicleTypes.map((t: VehicleType) => [t.id, t.category])
    );

    const hubBalances: HubBalanceSummaryDto[] = [];
    const availableVehicleMap = new Map<string, Vehicle[]>();

    const vehiclesByHub = await this.dispatchRepo.findVehiclesByHubIds(
      hubs.map((h) => h.id)
    );

    for (const hub of hubs) {
      const vehicles = vehiclesByHub.get(hub.id) ?? [];
      const available = vehicles
        .filter((v) => v.status === VehicleStatus.AVAILABLE)
        .sort((a, b) => b.currentBatterySoc - a.currentBatterySoc);

      availableVehicleMap.set(hub.id, available);

      const availableByCategory: Record<string, number> = {
        [VehicleCategory.E_BIKE]: 0,
        [VehicleCategory.E_MOTORCYCLE]: 0,
        [VehicleCategory.E_MOPED]: 0,
      };
      for (const v of available) {
        const cat =
          typeCategoryMap.get(v.vehicleTypeId) ?? VehicleCategory.E_BIKE;
        availableByCategory[cat] = (availableByCategory[cat] ?? 0) + 1;
      }

      // Target shared fleet per hub based on parking capacity (~12% of capacity, minimum 2)
      const targetVehicles = Math.max(
        2,
        Math.round(hub.totalParkingCapacity * 0.12)
      );
      const floorVehicles = Math.max(
        1,
        Math.ceil(targetVehicles * 0.5)
      );
      const delta = available.length - targetVehicles;
      const spareVehicles = Math.max(
        0,
        available.length - Math.max(floorVehicles, targetVehicles)
      );
      const balanceStatus: 'SURPLUS' | 'BALANCED' | 'DEFICIT' =
        delta > 0 ? 'SURPLUS' : delta < 0 ? 'DEFICIT' : 'BALANCED';

      hubBalances.push({
        hubId: hub.id,
        hubCode: formatHubCode(hub.id),
        name: hub.name,
        availableVehicles: available.length,
        totalVehiclesAtHub: vehicles.length,
        totalParkingCapacity: hub.totalParkingCapacity,
        targetVehicles,
        floorVehicles,
        spareVehicles,
        delta,
        balanceStatus,
        hubOperatorName: operatorByHub.get(hub.id) ?? null,
        availableByCategory,
      });
    }

    // Greedy pairing: biggest surplus feeds biggest deficit without dropping below target/floor
    const donors = hubBalances
      .filter((h) => h.spareVehicles > 0)
      .map((h) => ({ ...h, remainingSpare: h.spareVehicles }))
      .sort((a, b) => b.remainingSpare - a.remainingSpare);
    const deficitHubs = [...hubBalances]
      .filter((h) => h.delta < 0)
      .sort((a, b) => a.delta - b.delta);

    const suggestedPairs: SuggestedDispatchPairDto[] = [];
    for (const toHub of deficitHubs) {
      let needed = Math.abs(toHub.delta);
      for (const donor of donors) {
        if (needed <= 0) break;
        if (donor.remainingSpare <= 0) continue;

        const count = Math.min(donor.remainingSpare, needed);
        const donorVehicles = availableVehicleMap.get(donor.hubId) ?? [];
        const selectedVehicles = donorVehicles.slice(0, count);
        if (selectedVehicles.length === 0) continue;

        donor.remainingSpare -= selectedVehicles.length;
        needed -= selectedVehicles.length;

        const firstCat =
          typeCategoryMap.get(selectedVehicles[0]!.vehicleTypeId) ??
          VehicleCategory.E_BIKE;
        const denom = Math.max(
          toHub.targetVehicles,
          toHub.totalVehiclesAtHub,
          1
        );
        const beforePct = Math.round((toHub.availableVehicles / denom) * 100);
        const afterPct = Math.round(
          ((toHub.availableVehicles + selectedVehicles.length) / denom) * 100
        );

        suggestedPairs.push({
          fromHubId: donor.hubId,
          fromHubCode: donor.hubCode,
          fromHubName: donor.name,
          toHubId: toHub.hubId,
          toHubCode: toHub.hubCode,
          toHubName: toHub.name,
          suggestedVehicleCount: selectedVehicles.length,
          vehicleType: firstCat,
          vehicleKind: CATEGORY_TO_KIND[firstCat] ?? 'E-bike',
          availableVehicleIds: selectedVehicles.map((v) => v.id),
          beforePct,
          afterPct,
          reason: `${donor.name} đang dư ${donor.delta} xe trong khi ${toHub.name} thiếu ${Math.abs(
            toHub.delta
          )} xe so với định mức cân bằng tải.`,
        });
      }
    }

    return { hubBalances, suggestedPairs };
  }

  /**
   * Resolves requested vehicles either from explicit `vehicleIds` or auto-picks `quantity/qty`
   * AVAILABLE vehicles at `fromHubId` (filtered by `vehicleType/kind` and sorted by highest battery SoC).
   */
  private async resolveRequestedVehicleIds(
    fromHubId: string,
    fromHubName: string,
    dto: CreateDispatchOrderRequestDto
  ): Promise<string[]> {
    const rawVehicleIds = Array.isArray(dto.vehicleIds)
      ? [...new Set(dto.vehicleIds.map((v) => String(v).trim()).filter(Boolean))]
      : [];

    if (rawVehicleIds.length > 0) {
      const resolvedIds: string[] = [];
      const unavailableRawIds: string[] = [];
      const unavailableCodes: string[] = [];

      for (const rawId of rawVehicleIds) {
        const vehicle = await this.dispatchRepo.findVehicleByIdOrCode(rawId);
        if (
          !vehicle ||
          vehicle.currentHubId !== fromHubId ||
          vehicle.status !== VehicleStatus.AVAILABLE
        ) {
          unavailableRawIds.push(rawId);
          unavailableCodes.push(vehicle?.code ?? rawId);
        } else {
          resolvedIds.push(vehicle.id);
        }
      }

      if (unavailableRawIds.length > 0) {
        throw new BadRequestError(
          `Xe ${unavailableCodes.join(', ')} đang được sử dụng hoặc không khả dụng tại ${fromHubName}, không thể điều phối.`,
          DispatchErrorCode.VEHICLE_UNAVAILABLE,
          unavailableRawIds
        );
      }

      return resolvedIds;
    }

    // Auto-pick mode by quantity/qty + optional vehicleType/kind (UI-11 / UI-13 Rebalance form)
    const requestedQty = Number(dto.quantity ?? dto.qty ?? 0);
    if (!Number.isInteger(requestedQty) || requestedQty < 1) {
      throw new BadRequestError(
        'Vui lòng cung cấp danh sách vehicleIds hoặc số lượng xe (quantity / qty >= 1) cần điều phối.',
        DispatchErrorCode.MISSING_REQUIRED_FIELDS
      );
    }

    const [hubVehicles, vehicleTypes] = await Promise.all([
      this.dispatchRepo.findVehiclesByHubId(fromHubId),
      this.dispatchRepo.getVehicleTypes(),
    ]);
    const typeCategoryMap = new Map(
      vehicleTypes.map((t: VehicleType) => [t.id, t.category])
    );

    const requestedCategory = normalizeRequestedCategory(
      dto.vehicleType ?? dto.kind
    );
    const availableAtHub = hubVehicles
      .filter((v) => v.status === VehicleStatus.AVAILABLE)
      .sort((a, b) => b.currentBatterySoc - a.currentBatterySoc);

    const categoryMatched = requestedCategory
      ? availableAtHub.filter(
          (v) =>
            (typeCategoryMap.get(v.vehicleTypeId) ?? VehicleCategory.E_BIKE) ===
            requestedCategory
        )
      : availableAtHub;

    // If matching category has enough vehicles, pick from it; otherwise fall back to any available vehicles at source hub
    const pool =
      categoryMatched.length >= requestedQty ? categoryMatched : availableAtHub;

    if (pool.length < requestedQty) {
      throw new BadRequestError(
        `${fromHubName} hiện chỉ có ${pool.length} xe khả dụng, không đủ ${requestedQty} xe để điều phối.`,
        DispatchErrorCode.VEHICLE_UNAVAILABLE
      );
    }

    return pool.slice(0, requestedQty).map((v) => v.id);
  }

  /**
   * UI-13 Section 3.1: POST /api/v1/dispatch-orders
   * Create a new vehicle dispatch / rebalance order (SYSTEM_OPERATOR)
   */
  async createDispatchOrder(
    dto: CreateDispatchOrderRequestDto,
    actor?: AuthUserPayload
  ): Promise<CreateDispatchOrderResponseDto> {
    const rawFromHubId = (dto.fromHubId ?? dto.fromId ?? '').trim();
    const rawToHubId = (dto.toHubId ?? dto.toId ?? '').trim();

    if (!rawFromHubId || !rawToHubId) {
      throw new BadRequestError(
        'Vui lòng cung cấp đầy đủ fromHubId và toHubId cần điều phối.',
        DispatchErrorCode.MISSING_REQUIRED_FIELDS
      );
    }

    const fromHub = await this.dispatchRepo.findHubById(rawFromHubId);
    if (!fromHub) {
      throw new NotFoundError(
        `Không tìm thấy Hub xuất phát '${rawFromHubId}'.`,
        DispatchErrorCode.HUB_NOT_FOUND
      );
    }

    const toHub = await this.dispatchRepo.findHubById(rawToHubId);
    if (!toHub) {
      throw new NotFoundError(
        `Không tìm thấy Hub đích '${rawToHubId}'.`,
        DispatchErrorCode.HUB_NOT_FOUND
      );
    }

    if (fromHub.id === toHub.id) {
      throw new BadRequestError(
        'Hub xuất phát và Hub đích không được trùng nhau.',
        DispatchErrorCode.SAME_ORIGIN_AND_DESTINATION
      );
    }

    let scheduledDate = systemClock.now();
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

    if (dto.assignedTo) {
      const assignee = await this.dispatchRepo.findUserById(dto.assignedTo);
      if (!assignee) {
        throw new NotFoundError(
          `Không tìm thấy nhân sự được phân công '${dto.assignedTo}'.`,
          DispatchErrorCode.ASSIGNEE_NOT_FOUND
        );
      }
    }

    const resolvedVehicleIds = await this.resolveRequestedVehicleIds(
      fromHub.id,
      fromHub.name,
      dto
    );

    const code = await generateUniqueEntityCode({
      prefix: 'DO',
      length: 6,
      exists: async (candidate) => Boolean(await this.dispatchRepo.findByCode(candidate)),
    });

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

    await this.dispatchRepo.createOrderItems(
      createdOrder.id,
      resolvedVehicleIds
    );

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
      uiStatus: detail.uiStatus,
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
    const [allOrders, operatorByHub] = await Promise.all([
      this.dispatchRepo.findAll(),
      this.getOperatorMap(),
    ]);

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
      .filter((order: DispatchOrder) => {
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
        (a: DispatchOrder, b: DispatchOrder) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

    const items: DispatchOrderDetailDto[] = [];
    for (const order of filtered) {
      items.push(await this.buildOrderDetailDto(order, operatorByHub));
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
   * Start transport -> status becomes IN_TRANSIT (optionally overriding picked vehicleIds)
   */
  async acceptDispatchOrder(
    orderId: string,
    actor?: AuthUserPayload,
    dto: AcceptDispatchOrderRequestDto = {}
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

    let items = await this.dispatchRepo.findItemsByOrderId(order.id);

    // If Hub Operator manually selected specific vehicles on UI-13 PickView
    if (Array.isArray(dto.vehicleIds) && dto.vehicleIds.length > 0) {
      const currentIds = new Set(items.map((i) => i.vehicleId));
      const newIds: string[] = [];

      for (const rawId of dto.vehicleIds) {
        const vehicle = await this.dispatchRepo.findVehicleByIdOrCode(
          String(rawId).trim()
        );
        if (
          !vehicle ||
          vehicle.currentHubId !== order.fromHubId ||
          (vehicle.status !== VehicleStatus.AVAILABLE &&
            !currentIds.has(vehicle.id))
        ) {
          throw new BadRequestError(
            `Xe '${rawId}' không khả dụng tại Hub xuất phát để điều phối.`,
            DispatchErrorCode.VEHICLE_UNAVAILABLE
          );
        }
        newIds.push(vehicle.id);
      }

      // Release previously locked vehicles that were unselected
      for (const oldId of currentIds) {
        if (!newIds.includes(oldId)) {
          await this.dispatchRepo.updateVehicle(oldId, {
            currentHubId: order.fromHubId,
            status: VehicleStatus.AVAILABLE,
          });
        }
      }

      if (this.dispatchRepo.replaceOrderItems) {
        items = await this.dispatchRepo.replaceOrderItems(order.id, newIds);
      }
    }

    // Block starting dispatch if any selected vehicle is currently plugged into a charger
    await this.assertOrderVehiclesNotCharging(items);

    const updated = await this.dispatchRepo.update(order.id, {
      status: DispatchOrderStatus.IN_TRANSIT,
      actualDeparture: systemClock.now(),
      ...(dto.notes ? { notes: dto.notes } : {}),
    });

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
      uiStatus: 'transit',
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: order.fromHubId });

    return this.buildOrderDetailDto(updated!);
  }

  /**
   * UI-13: POST /api/v1/dispatch-orders/:orderId/complete
   * Complete delivery (Full or Partial A3) -> status becomes COMPLETED.
   * Delivered vehicles arrive at toHubId as AVAILABLE; any undelivered vehicles return to fromHubId as AVAILABLE.
   */
  async completeDispatchOrder(
    orderId: string,
    actor?: AuthUserPayload,
    dto: CompleteDispatchOrderRequestDto = {}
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

    const items = await this.dispatchRepo.findItemsByOrderId(order.id);
    const totalRequested = items.length;
    const allVehicleIds = items.map((i) => i.vehicleId);

    let deliveredVehicleIds: string[] = allVehicleIds;
    if (
      Array.isArray(dto.deliveredVehicleIds) &&
      dto.deliveredVehicleIds.length > 0
    ) {
      const requestedSet = new Set(dto.deliveredVehicleIds);
      deliveredVehicleIds = allVehicleIds.filter((id) => requestedSet.has(id));
    } else if (dto.deliveredCount !== undefined || dto.moved !== undefined) {
      const count = Number(dto.deliveredCount ?? dto.moved);
      if (
        !Number.isInteger(count) ||
        count < 0 ||
        count > totalRequested
      ) {
        throw new BadRequestError(
          `Số lượng xe bàn giao thực tế (deliveredCount) phải từ 0 đến ${totalRequested}.`,
          DispatchErrorCode.MISSING_REQUIRED_FIELDS
        );
      }
      deliveredVehicleIds = allVehicleIds.slice(0, count);
    }

    const deliveredSet = new Set(deliveredVehicleIds);
    const undeliveredVehicleIds = allVehicleIds.filter(
      (id) => !deliveredSet.has(id)
    );
    const isPartial = deliveredVehicleIds.length < totalRequested;

    let finalNotes = order.notes ?? null;
    if (isPartial) {
      const reasonPart = (dto.reason ?? 'Partial delivery').trim();
      const notePart = (dto.notes ?? order.notes ?? '').trim();
      finalNotes = `[PARTIAL:${deliveredVehicleIds.length}/${totalRequested}|${reasonPart}]${
        notePart ? ` ${notePart}` : ''
      }`;
    } else if (dto.notes) {
      finalNotes = dto.notes.trim();
    }

    const now = systemClock.now();
    // Block direct completion from PENDING if any selected vehicle is currently plugged into a charger
    if (order.status === DispatchOrderStatus.PENDING) {
      await this.assertOrderVehiclesNotCharging(items);
    }
    const updated = await this.dispatchRepo.update(order.id, {
      status: DispatchOrderStatus.COMPLETED,
      actualDeparture: order.actualDeparture ?? now,
      completedAt: now,
      notes: finalNotes,
    });

    // Move delivered vehicles to destination hub
    for (const vehicleId of deliveredVehicleIds) {
      await this.dispatchRepo.updateVehicle(vehicleId, {
        currentHubId: order.toHubId,
        currentParkingSpaceId: null,
        status: VehicleStatus.AVAILABLE,
      });
    }

    // Restore any undelivered vehicles (in partial delivery) back to origin hub
    for (const vehicleId of undeliveredVehicleIds) {
      await this.dispatchRepo.updateVehicle(vehicleId, {
        currentHubId: order.fromHubId,
        currentParkingSpaceId: null,
        status: VehicleStatus.AVAILABLE,
      });
    }

    eventBus?.emit?.('dispatch.assignmentChanged', {
      orderId: order.id,
      code: order.code,
      orderStatus: DispatchOrderStatus.COMPLETED,
      uiStatus: isPartial ? 'partial' : 'completed',
      deliveredCount: deliveredVehicleIds.length,
      requestedCount: totalRequested,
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
    actor?: AuthUserPayload,
    isReject = false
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

    const formattedNotes = isReject
      ? `[REJECTED] ${(notes ?? 'Rejected by hub operator').trim()}`
      : notes?.trim() || order.notes || null;

    const updated = await this.dispatchRepo.update(order.id, {
      status: DispatchOrderStatus.CANCELLED,
      ...(formattedNotes ? { notes: formattedNotes } : {}),
    });

    const items = await this.dispatchRepo.findItemsByOrderId(order.id);
    for (const item of items) {
      const currentVehicle = await this.dispatchRepo.findVehicleByIdOrCode(item.vehicleId);
      // Do not overwrite an actively plugged-in CHARGING vehicle back to AVAILABLE while cable is attached
      if (currentVehicle?.status === VehicleStatus.CHARGING) {
        continue;
      }
      await this.dispatchRepo.updateVehicle(item.vehicleId, {
        currentHubId: order.fromHubId,
        status: VehicleStatus.AVAILABLE,
      });
    }

    eventBus?.emit?.('dispatch.assignmentChanged', {
      orderId: order.id,
      code: order.code,
      orderStatus: DispatchOrderStatus.CANCELLED,
      uiStatus: isReject ? 'rejected' : 'cancelled',
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: order.fromHubId });

    return this.buildOrderDetailDto(updated!);
  }
}

export const dispatchService = new DispatchService();
export default dispatchService;
