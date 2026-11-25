import {
  HubStatus,
  ReservationStatus,
  Role,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import {
  HubErrorCode,
  ReservationErrorCode,
  SystemErrorCode,
} from '@e-mobile-hub/shared/domain/error-codes';
import { AuthUserPayload } from '../../core/auth/auth.middleware.js';
// ADDED: Use shared accelerated systemClock for vehicle hold/pickup business time
import { systemClock } from '../../core/time/system-clock.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../core/errors/app.error.js';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import { eventBus } from '../../core/events/EventBus.js';
import { buildPaginationMeta, PaginatedResultDto } from '../../core/utils/pagination.util.js';
import { addMinutes } from '../../core/utils/time.util.js';
import { Hub } from '../hubs/hub.model.js';
import { normalizeHubId } from '../hubs/repository/hubs.prisma.repo.js';
import {
  CancelVehicleReservationResponseDto,
  CreateVehicleReservationRequestDto,
  ListVehiclesQueryDto,
  PickupVehicleRequestDto,
  PickupVehicleResponseDto,
  RelocateVehiclesRequestDto,
  RelocateVehiclesResponseDto,
  VehicleDetailDto,
  VehicleDto,
  VehicleReservationItemDto,
} from './vehicle.dto.js';
import type {
  IVehicleRepository,
  VehicleRecord,
  VehicleReservationRecord,
} from './vehicles.repository.js';

export interface AutoChargeHookResult {
  queued: boolean;
  pluggedIn: boolean;
  sessionId?: string | undefined;
  chargerCode?: string | undefined;
  slotNumber?: string | null | undefined;
  scheduledStartTime?: string | undefined;
  thresholdPercent?: number | undefined;
  appliedPolicyName?: string | undefined;
}

export interface VehicleChargingHook {
  tryAutoChargeHubVehicle(
    vehicleId: string,
    hubId: string,
    now?: Date
  ): Promise<AutoChargeHookResult>;
  interruptFleetChargingForPickup(
    vehicleId: string,
    now?: Date
  ): Promise<{ interrupted: boolean; sessionId?: string }>;
  getHubMinimumBatteryPercent?(hubId: string, now?: Date): Promise<number>;
  getTripAutoChargingSummary?(
    vehicleId: string,
    hubId: string,
    endBatterySoc: number,
    tripEndTime: Date
  ): Promise<any>;
}

const VEHICLE_HOLD_MINUTES = 15;
const MIN_PICKUP_BATTERY_PCT = 20;
const BATTERY_SAFETY_MARGIN_PCT = 15;

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function estimateRouteBatteryRequirement(
  pickupHub: Hub | null | undefined,
  destinationHub: Hub | null | undefined,
  maxRangeKm: number = 50,
  policyMinBatteryPercent: number = MIN_PICKUP_BATTERY_PCT
): { estimatedDistanceKm: number; estimatedBatteryUsedPct: number; requiredBatterySoc: number } {
  const safeRangeKm = maxRangeKm > 0 ? maxRangeKm : 50;
  const effectiveFloorPct = Math.max(
    MIN_PICKUP_BATTERY_PCT,
    Math.min(100, Math.round(policyMinBatteryPercent))
  );
  if (!pickupHub || !destinationHub) {
    return { estimatedDistanceKm: 1, estimatedBatteryUsedPct: 2, requiredBatterySoc: effectiveFloorPct };
  }
  const straightKm = haversineKm(
    pickupHub.latitude,
    pickupHub.longitude,
    destinationHub.latitude,
    destinationHub.longitude
  );
  const estimatedDistanceKm = Math.max(0.5, Number((straightKm * 1.3).toFixed(2)));
  const tripPct = Math.ceil((estimatedDistanceKm / safeRangeKm) * 100);
  const estimatedBatteryUsedPct = Math.max(2, tripPct);
  const requiredBatterySoc = Math.max(
    effectiveFloorPct,
    Math.min(95, tripPct + BATTERY_SAFETY_MARGIN_PCT)
  );
  return { estimatedDistanceKm, estimatedBatteryUsedPct, requiredBatterySoc };
}

function toVehicleDto(v: VehicleRecord): VehicleDto {
  const maxRangeKm = v.vehicleType?.maxRangeKm ?? 50;
  return {
    id: v.id,
    code: v.code,
    plateNumber: v.plateNumber ?? null,
    vehicleTypeId: v.vehicleTypeId,
    vehicleTypeName: v.vehicleType?.name ?? 'E-Vehicle',
    category: v.vehicleType?.category ?? VehicleCategory.E_BIKE,
    maxRangeKm,
    maxChargingPowerKw: v.vehicleType?.maxChargingPowerKw ?? 1,
    currentHubId: v.currentHubId ?? null,
    currentHubName: v.currentHub?.name ?? null,
    currentParkingSpaceId: v.currentParkingSpaceId ?? null,
    currentSlotNumber: v.currentParkingSpace?.slotNumber ?? null,
    status: v.status,
    currentBatterySoc: v.currentBatterySoc,
    rangeKm: Math.round((v.currentBatterySoc / 100) * maxRangeKm),
    totalDistanceKm: v.totalDistanceKm,
    updatedAt: new Date(v.updatedAt).toISOString(),
  };
}

function toReservationItemDto(r: VehicleReservationRecord): VehicleReservationItemDto {
  const v = r.vehicle;
  const maxRangeKm = v?.vehicleType?.maxRangeKm ?? 50;
  const soc = v?.currentBatterySoc ?? 0;
  const vName = `${v?.vehicleType?.name ?? 'E-Vehicle'} ${v?.code ?? ''}`.trim();

  return {
    id: r.id,
    reservationId: r.id,
    userId: r.userId,
    status: r.status,
    vehicle: {
      id: r.vehicleId,
      code: v?.code ?? r.vehicleId,
      name: vName,
      category: v?.vehicleType?.category ?? VehicleCategory.E_BIKE,
      battery: soc,
      rangeKm: Math.round((soc / 100) * maxRangeKm),
    },
    pickupHub: {
      id: r.pickupHubId,
      name: r.pickupHub?.name ?? r.pickupHubId,
      address: r.pickupHub?.address ?? null,
      latitude: r.pickupHub?.latitude ?? 0,
      longitude: r.pickupHub?.longitude ?? 0,
    },
    destinationHub: {
      id: r.destinationHubId,
      name: r.destinationHub?.name ?? r.destinationHubId,
      address: r.destinationHub?.address ?? null,
      latitude: r.destinationHub?.latitude ?? 0,
      longitude: r.destinationHub?.longitude ?? 0,
    },
    startTime: new Date(r.startTime).toISOString(),
    heldUntil: new Date(r.endTime).toISOString(),
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
  };
}

export class VehicleService {
  constructor(
    private readonly vehicleRepo: IVehicleRepository,
    private readonly chargingHook?: VehicleChargingHook
  ) {}

  async listVehicles(query: ListVehiclesQueryDto = {}): Promise<VehicleDto[]> {
    const filter: {
      hubId?: string;
      status?: VehicleStatus;
      category?: VehicleCategory;
    } = {};

    if (query.hubId) filter.hubId = query.hubId;
    if (query.status) {
      const normalized = String(query.status).toUpperCase() as VehicleStatus;
      if (!Object.values(VehicleStatus).includes(normalized)) {
        throw new BadRequestError(
          `Invalid vehicle status filter '${query.status}'`,
          HubErrorCode.INVALID_RESOURCE_STATUS
        );
      }
      filter.status = normalized;
    }
    if (query.category) {
      const normalizedCat = String(query.category).toUpperCase().replace(/-/g, '_') as VehicleCategory;
      if (Object.values(VehicleCategory).includes(normalizedCat)) {
        filter.category = normalizedCat;
      }
    }

    const rows = await this.vehicleRepo.findMany(filter);
    return rows.map(toVehicleDto);
  }

  async getVehicleDetail(
    idOrCode: string,
    destinationHubId?: string
  ): Promise<VehicleDetailDto> {
    await this.vehicleRepo.expireStaleVehicleHolds(systemClock.now());
    const vehicle = await this.vehicleRepo.findByIdOrCode(idOrCode);
    if (!vehicle) {
      throw new NotFoundError(
        `Vehicle '${idOrCode}' not found`,
        ReservationErrorCode.VEHICLE_NOT_AVAILABLE
      );
    }

    const baseDto = toVehicleDto(vehicle);
    let tripEstimate: VehicleDetailDto['tripEstimate'] = null;

    if (destinationHubId && vehicle.currentHub) {
      const destHub = await this.vehicleRepo.findHubById(destinationHubId);
      if (destHub) {
        const { estimatedDistanceKm, estimatedBatteryUsedPct, requiredBatterySoc } =
          estimateRouteBatteryRequirement(
            vehicle.currentHub,
            destHub,
            vehicle.vehicleType?.maxRangeKm ?? 50
          );
        tripEstimate = {
          pickupHubId: vehicle.currentHub.id,
          pickupHubName: vehicle.currentHub.name,
          destinationHubId: destHub.id,
          destinationHubName: destHub.name,
          estimatedDistanceKm,
          estimatedBatteryUsedPct,
          requiredBatterySoc,
          isBatterySufficient: vehicle.currentBatterySoc >= requiredBatterySoc,
        };
      }
    }

    return {
      ...baseDto,
      tripEstimate,
    };
  }

  /**
   * Mục 7: POST /api/v1/vehicles/relocate — Batch relocate AVAILABLE vehicles to targetHubId.
   */
  async relocateVehicles(
    dto: RelocateVehiclesRequestDto,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<RelocateVehiclesResponseDto> {
    if (!Array.isArray(dto.vehicleIds) || dto.vehicleIds.length === 0) {
      throw new BadRequestError(
        'vehicleIds must be a non-empty array',
        ReservationErrorCode.VEHICLE_NOT_AVAILABLE
      );
    }
    if (!dto.targetHubId) {
      throw new BadRequestError('targetHubId is required', HubErrorCode.HUB_NOT_FOUND);
    }

    const resolvedTargetHubId = normalizeHubId(dto.targetHubId);
    if (
      actor?.role === Role.HUB_OPERATOR &&
      actor.managedHubId &&
      normalizeHubId(actor.managedHubId) !== resolvedTargetHubId
    ) {
      throw new ForbiddenError(
        'Hub Operator can only relocate vehicles into their assigned hub.',
        HubErrorCode.HUB_ACCESS_FORBIDDEN
      );
    }

    const targetHub = await this.vehicleRepo.findHubById(resolvedTargetHubId);
    if (!targetHub || targetHub.status !== HubStatus.ACTIVE) {
      throw new NotFoundError(
        `Target Hub '${dto.targetHubId}' not found or inactive`,
        HubErrorCode.HUB_NOT_FOUND
      );
    }

    const uniqueIds = [...new Set(dto.vehicleIds.map((id) => String(id).trim()).filter(Boolean))];
    const relocated = await this.vehicleRepo.relocateVehiclesTx({
      vehicleIds: uniqueIds,
      targetHubId: targetHub.id,
    });

    const results: RelocateVehiclesResponseDto['vehicles'] = [];
    for (const v of relocated) {
      let autoChargeTriggered = false;
      if (this.chargingHook) {
        const hookRes = await this.chargingHook.tryAutoChargeHubVehicle(v.id, targetHub.id, now);
        autoChargeTriggered = hookRes.queued;
      }
      results.push({
        id: v.id,
        code: v.code,
        currentParkingSpaceId: v.currentParkingSpaceId ?? null,
        currentBatterySoc: v.currentBatterySoc,
        status: v.status,
        autoChargeTriggered,
      });
    }

    eventBus?.emit?.('hub.resourcesUpdated', { hubId: targetHub.id });

    return {
      targetHubId: targetHub.id,
      targetHubName: targetHub.name,
      relocatedCount: relocated.length,
      vehicles: results,
    };
  }

  /**
   * UI-04: POST /api/v1/vehicles/reservations — Reserve a shared vehicle (15-min hold).
   * Note: Physical bay & charging remain untouched until student physically arrives and picks up (UI-06).
   */
  async reserveVehicle(
    dto: CreateVehicleReservationRequestDto,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<VehicleReservationItemDto> {
    const userId = actor?.id ?? dto.userId;
    if (!userId || !dto.vehicleId || !dto.pickupHubId || !dto.destinationHubId) {
      throw new BadRequestError(
        'vehicleId, pickupHubId, and destinationHubId are required',
        ReservationErrorCode.VEHICLE_NOT_AVAILABLE
      );
    }

    await this.vehicleRepo.expireStaleVehicleHolds(now);

    const { activeHold, activeTrip } =
      await this.vehicleRepo.findActiveHoldOrOngoingTripForUser(userId, now);
    if (activeHold || activeTrip) {
      throw new ConflictError(
        'You already have an active vehicle hold or ongoing trip.',
        ReservationErrorCode.ACTIVE_RESERVATION_EXISTS
      );
    }

    const [vehicle, pickupHub, destinationHub] = await Promise.all([
      this.vehicleRepo.findByIdOrCode(dto.vehicleId),
      this.vehicleRepo.findHubById(dto.pickupHubId),
      this.vehicleRepo.findHubById(dto.destinationHubId),
    ]);

    if (!pickupHub || pickupHub.status !== HubStatus.ACTIVE) {
      throw new NotFoundError(
        `Pickup hub '${dto.pickupHubId}' not found`,
        HubErrorCode.HUB_NOT_FOUND
      );
    }
    if (!destinationHub || destinationHub.status !== HubStatus.ACTIVE) {
      throw new NotFoundError(
        `Destination hub '${dto.destinationHubId}' not found`,
        HubErrorCode.HUB_NOT_FOUND
      );
    }
    if (!vehicle) {
      throw new NotFoundError(
        `Vehicle '${dto.vehicleId}' not found`,
        ReservationErrorCode.VEHICLE_NOT_AVAILABLE
      );
    }
    if (vehicle.currentHubId !== pickupHub.id) {
      throw new BadRequestError(
        `Vehicle ${vehicle.code} is not located at ${pickupHub.name}`,
        ReservationErrorCode.VEHICLE_NOT_AVAILABLE
      );
    }
    if (vehicle.status !== VehicleStatus.AVAILABLE) {
      throw new ConflictError(
        `Vehicle ${vehicle.code} is not available (current status: ${vehicle.status})`,
        ReservationErrorCode.VEHICLE_NOT_AVAILABLE
      );
    }

    const policyMinPct = this.chargingHook?.getHubMinimumBatteryPercent
      ? await this.chargingHook.getHubMinimumBatteryPercent(pickupHub.id, now)
      : MIN_PICKUP_BATTERY_PCT;

    const { requiredBatterySoc } = estimateRouteBatteryRequirement(
      pickupHub,
      destinationHub,
      vehicle.vehicleType?.maxRangeKm ?? 50,
      policyMinPct
    );
    if (vehicle.currentBatterySoc < requiredBatterySoc) {
      throw new BadRequestError(
        `Vehicle ${vehicle.code} battery (${vehicle.currentBatterySoc}%) is insufficient for trip to ${destinationHub.name} (requires at least ${requiredBatterySoc}%).`,
        ReservationErrorCode.VEHICLE_LOW_BATTERY
      );
    }

    const heldUntil = addMinutes(now, VEHICLE_HOLD_MINUTES);
    const created = await this.vehicleRepo.reserveVehicleTx({
      userId,
      vehicleId: vehicle.id,
      pickupHubId: pickupHub.id,
      destinationHubId: destinationHub.id,
      startTime: now,
      endTime: heldUntil,
    });

    // CHANGED: Use canonical SOCKET_EVENTS contract and emit hub.resourcesUpdated after reserve tx
    eventBus?.emit?.(SOCKET_EVENTS.RESERVATION_CREATED, { hubId: pickupHub.id, payload: created });
    eventBus?.emit?.(SOCKET_EVENTS.HUB_RESOURCES_UPDATED, { hubId: pickupHub.id });
    return toReservationItemDto(created);
  }

  /**
   * UI-05 (Tab Vehicles): GET /api/v1/vehicles/reservations
   */
  async listVehicleReservations(
    actor?: AuthUserPayload,
    query: {
      userId?: string | undefined;
      status?: string | undefined;
      page?: number | undefined;
      limit?: number | undefined;
    } = {},
    now: Date = systemClock.now()
  ): Promise<VehicleReservationItemDto[] | PaginatedResultDto<VehicleReservationItemDto>> {
    await this.vehicleRepo.expireStaleVehicleHolds(now);

    const effectiveUserId = actor?.role === Role.STUDENT ? actor.id : query.userId;
    const rawStatus = query.status?.trim().toLowerCase();

    let status: ReservationStatus | undefined;
    let statuses: ReservationStatus[] | undefined;

    if (rawStatus === 'active') {
      statuses = [ReservationStatus.PENDING, ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN];
    } else if (rawStatus === 'history' || rawStatus === 'past') {
      statuses = [
        ReservationStatus.COMPLETED,
        ReservationStatus.CANCELLED,
        ReservationStatus.EXPIRED,
      ];
    } else if (rawStatus && rawStatus !== 'all') {
      const upper = rawStatus.toUpperCase() as ReservationStatus;
      if (Object.values(ReservationStatus).includes(upper)) {
        status = upper;
      }
    }

    const { items, total } = await this.vehicleRepo.listReservations({
      ...(effectiveUserId !== undefined ? { userId: effectiveUserId } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(statuses !== undefined ? { statuses } : {}),
      ...(query.page !== undefined ? { page: query.page } : {}),
      ...(query.limit !== undefined ? { limit: query.limit } : {}),
    });

    const mapped = items.map(toReservationItemDto);
    if (query.page !== undefined && query.limit !== undefined) {
      return {
        items: mapped,
        pagination: buildPaginationMeta(query.page, query.limit, total),
      };
    }
    return mapped;
  }

  async getVehicleReservationDetail(
    reservationId: string,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<VehicleReservationItemDto> {
    await this.vehicleRepo.expireStaleVehicleHolds(now);
    const reservation = await this.vehicleRepo.findReservationById(reservationId);
    if (!reservation) {
      throw new NotFoundError(
        `Vehicle reservation '${reservationId}' not found`,
        ReservationErrorCode.RESERVATION_NOT_FOUND
      );
    }
    if (actor?.role === Role.STUDENT && reservation.userId !== actor.id) {
      throw new ForbiddenError(
        'You do not have permission to access this vehicle reservation.',
        SystemErrorCode.FORBIDDEN
      );
    }
    return toReservationItemDto(reservation);
  }

  /**
   * UI-04 / UI-05: PATCH /api/v1/vehicles/reservations/:reservationId/cancel
   */
  async cancelVehicleReservation(
    reservationId: string,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<CancelVehicleReservationResponseDto> {
    const reservation = await this.vehicleRepo.findReservationById(reservationId);
    if (!reservation) {
      throw new NotFoundError(
        `Vehicle reservation '${reservationId}' not found`,
        ReservationErrorCode.RESERVATION_NOT_FOUND
      );
    }

    if (actor?.role === Role.STUDENT && reservation.userId !== actor.id) {
      throw new ForbiddenError(
        'You do not have permission to cancel this reservation.',
        SystemErrorCode.FORBIDDEN
      );
    }

    if (
      reservation.status === ReservationStatus.COMPLETED ||
      reservation.status === ReservationStatus.CHECKED_IN ||
      reservation.status === ReservationStatus.CANCELLED ||
      reservation.status === ReservationStatus.EXPIRED
    ) {
      throw new BadRequestError(
        `Cannot cancel reservation from status '${reservation.status}'.`,
        ReservationErrorCode.RESERVATION_CANNOT_BE_CANCELLED
      );
    }

    await this.vehicleRepo.cancelReservationTx({
      reservationId: reservation.id,
      vehicleId: reservation.vehicleId,
      now,
    });

    // CHANGED: Use canonical SOCKET_EVENTS contract and emit hub.resourcesUpdated after cancel tx
    eventBus?.emit?.(SOCKET_EVENTS.RESERVATION_CANCELLED, {
      hubId: reservation.pickupHubId,
      payload: reservation,
    });
    eventBus?.emit?.(SOCKET_EVENTS.HUB_RESOURCES_UPDATED, { hubId: reservation.pickupHubId });

    return {
      reservationId: reservation.id,
      status: ReservationStatus.CANCELLED,
      vehicleId: reservation.vehicleId,
      cancelledAt: now.toISOString(),
    };
  }

  /**
   * UI-06: POST /api/v1/vehicles/pickup & POST /api/v1/vehicles/reservations/:reservationId/pickup
   * Verifies vehicle code + trip battery requirement, then triggers Hook 1 (interrupts HUB_VEHICLE
   * charging if active), releases ParkingSpace -> AVAILABLE, checks in reservation, and starts Trip(ONGOING).
   */
  async pickupVehicle(
    dto: PickupVehicleRequestDto,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<PickupVehicleResponseDto> {
    const userId = actor?.id ?? dto.userId;
    if (!userId) {
      throw new BadRequestError('Authenticated user is required', ReservationErrorCode.RESERVATIONS_SERVICE_UNAVAILABLE);
    }

    await this.vehicleRepo.expireStaleVehicleHolds(now);

    const { activeTrip } = await this.vehicleRepo.findActiveHoldOrOngoingTripForUser(userId, now);
    if (activeTrip) {
      throw new ConflictError(
        'You already have an ongoing trip. Return your current vehicle first.',
        ReservationErrorCode.ACTIVE_RESERVATION_EXISTS
      );
    }

    let reservation: VehicleReservationRecord | null = null;
    let vehicle: VehicleRecord | null = null;

    if (dto.reservationId) {
      reservation = await this.vehicleRepo.findReservationById(dto.reservationId);
      if (!reservation) {
        throw new NotFoundError(
          `Reservation '${dto.reservationId}' not found`,
          ReservationErrorCode.RESERVATION_NOT_FOUND
        );
      }
      if (actor?.role === Role.STUDENT && reservation.userId !== actor.id) {
        throw new ForbiddenError(
          'You do not have permission to pick up this reservation.',
          SystemErrorCode.FORBIDDEN
        );
      }
      if (reservation.status === ReservationStatus.EXPIRED || new Date(reservation.endTime) <= now) {
        throw new BadRequestError(
          'Your reservation hold has expired.',
          ReservationErrorCode.RESERVATION_EXPIRED
        );
      }
      if (reservation.status !== ReservationStatus.CONFIRMED) {
        throw new BadRequestError(
          `Reservation is already ${reservation.status}.`,
          ReservationErrorCode.RESERVATION_CANNOT_BE_CANCELLED
        );
      }

      vehicle = await this.vehicleRepo.findByIdOrCode(reservation.vehicleId);
      if (!vehicle) {
        throw new NotFoundError('Reserved vehicle not found', ReservationErrorCode.VEHICLE_NOT_AVAILABLE);
      }
      if (
        dto.vehicleCode &&
        vehicle.code.toUpperCase() !== String(dto.vehicleCode).trim().toUpperCase()
      ) {
        throw new BadRequestError(
          `Vehicle code does not match reservation (expected: ${vehicle.code})`,
          ReservationErrorCode.INVALID_VEHICLE_CODE
        );
      }
    } else if (dto.vehicleCode) {
      vehicle = await this.vehicleRepo.findByIdOrCode(dto.vehicleCode);
      if (!vehicle) {
        throw new NotFoundError(
          `Vehicle with code '${dto.vehicleCode}' not found`,
          ReservationErrorCode.INVALID_VEHICLE_CODE
        );
      }

      const activeHold = await this.vehicleRepo.findActiveHoldForVehicle(vehicle.id, now);
      if (activeHold) {
        if (activeHold.userId !== userId) {
          throw new ConflictError(
            'Vehicle is currently held by another student.',
            ReservationErrorCode.VEHICLE_NOT_AVAILABLE
          );
        }
        reservation = await this.vehicleRepo.findReservationById(activeHold.id);
      }
    } else {
      throw new BadRequestError(
        'Either reservationId or vehicleCode must be provided',
        ReservationErrorCode.INVALID_VEHICLE_CODE
      );
    }

    if (vehicle.status === VehicleStatus.IN_USE) {
      throw new ConflictError(
        'Vehicle is currently in use',
        ReservationErrorCode.VEHICLE_ALREADY_IN_USE
      );
    }
    if (vehicle.status === VehicleStatus.MAINTENANCE || vehicle.status === VehicleStatus.RELOCATING) {
      throw new BadRequestError(
        `Vehicle is unavailable (${vehicle.status})`,
        ReservationErrorCode.VEHICLE_UNDER_MAINTENANCE
      );
    }
    if (
      vehicle.status === VehicleStatus.CHARGING ||
      vehicle.status === VehicleStatus.UNAVAILABLE
    ) {
      throw new ConflictError(
        `Vehicle ${vehicle.code} is currently ${vehicle.status} for fleet recharging and cannot be picked up.`,
        ReservationErrorCode.VEHICLE_NOT_AVAILABLE
      );
    }
    if (vehicle.status === VehicleStatus.RESERVED && !reservation) {
      throw new ConflictError(
        'Vehicle is reserved by another student',
        ReservationErrorCode.VEHICLE_NOT_AVAILABLE
      );
    }

    const pickupHub =
      vehicle.currentHub ??
      (reservation?.pickupHubId
        ? await this.vehicleRepo.findHubById(reservation.pickupHubId)
        : null);
    if (!pickupHub) {
      throw new BadRequestError(
        `Vehicle ${vehicle.code} is not stationed at any hub.`,
        ReservationErrorCode.VEHICLE_NOT_AVAILABLE
      );
    }

    const resolvedDestHubId =
      dto.destinationHubId ?? reservation?.destinationHubId ?? pickupHub.id;
    const destHub = await this.vehicleRepo.findHubById(resolvedDestHubId);
    if (!destHub) {
      throw new NotFoundError(
        `Destination hub '${resolvedDestHubId}' not found`,
        HubErrorCode.HUB_NOT_FOUND
      );
    }

    const policyMinPct = this.chargingHook?.getHubMinimumBatteryPercent
      ? await this.chargingHook.getHubMinimumBatteryPercent(pickupHub.id, now)
      : MIN_PICKUP_BATTERY_PCT;

    const { requiredBatterySoc } = estimateRouteBatteryRequirement(
      reservation && destinationSameAsPickupCheck(pickupHub.id, destHub.id) ? null : pickupHub,
      reservation && destinationSameAsPickupCheck(pickupHub.id, destHub.id) ? null : destHub,
      vehicle.vehicleType?.maxRangeKm ?? 50,
      policyMinPct
    );
    if (vehicle.currentBatterySoc < requiredBatterySoc) {
      throw new BadRequestError(
        `Vehicle battery (${vehicle.currentBatterySoc}%) is below required threshold (${requiredBatterySoc}%).`,
        ReservationErrorCode.VEHICLE_LOW_BATTERY
      );
    }

    // Hook 1: Trigger interrupt/stop for HUB_VEHICLE charging or queue ONLY at physical pickup time!
    let chargingInterrupted = false;
    if (this.chargingHook) {
      const hookRes = await this.chargingHook.interruptFleetChargingForPickup(vehicle.id, now);
      chargingInterrupted = hookRes.interrupted;
    }

    const expectedStatuses: VehicleStatus[] = reservation
      ? [VehicleStatus.RESERVED, VehicleStatus.AVAILABLE]
      : [VehicleStatus.AVAILABLE];

    const refreshedVehicle = await this.vehicleRepo.findByIdOrCode(vehicle.id);
    const { reservation: checkedInRes, trip } = await this.vehicleRepo.pickupVehicleTx({
      userId,
      vehicleId: vehicle.id,
      existingReservationId: reservation?.id,
      pickupHubId: pickupHub.id,
      destinationHubId: destHub.id,
      currentParkingSpaceId:
        refreshedVehicle?.currentParkingSpaceId ?? vehicle.currentParkingSpaceId ?? null,
      startBatterySoc: refreshedVehicle?.currentBatterySoc ?? vehicle.currentBatterySoc,
      expectedVehicleStatuses: expectedStatuses,
      now,
    });

    // CHANGED: Use canonical SOCKET_EVENTS contract on vehicle pickup / trip start
    eventBus?.emit?.(SOCKET_EVENTS.TRIP_STARTED, {
      hubId: pickupHub.id,
      payload: { trip, vehicle, pickupHub },
    });
    eventBus?.emit?.(SOCKET_EVENTS.VEHICLE_STATUS_CHANGED, {
      hubId: pickupHub.id,
      payload: vehicle,
    });
    eventBus?.emit?.(SOCKET_EVENTS.HUB_RESOURCES_UPDATED, { hubId: pickupHub.id });

    const maxRangeKm = vehicle.vehicleType?.maxRangeKm ?? 50;

    return {
      reservationId: checkedInRes.id,
      tripId: trip.id,
      mode: reservation ? 'reservedPickup' : 'directPickup',
      chargingInterrupted,
      vehicle: {
        id: vehicle.id,
        code: vehicle.code,
        type: vehicle.vehicleType?.name ?? 'E-Vehicle',
        category: vehicle.vehicleType?.category ?? VehicleCategory.E_BIKE,
        battery: trip.startBatterySoc,
        rangeKm: Math.round((trip.startBatterySoc / 100) * maxRangeKm),
      },
      pickupHub: {
        id: pickupHub.id,
        name: pickupHub.name,
        latitude: pickupHub.latitude,
        longitude: pickupHub.longitude,
      },
      destinationHub: {
        id: destHub.id,
        name: destHub.name,
        latitude: destHub.latitude,
        longitude: destHub.longitude,
      },
      reservationStatus: checkedInRes.status,
      pickedUpAt: now.toISOString(),
    };
  }
}

function destinationSameAsPickupCheck(pickupHubId: string, destHubId: string): boolean {
  return pickupHubId === destHubId;
}
