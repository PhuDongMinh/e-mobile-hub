import crypto from 'crypto';
// ADDED: Use shared accelerated systemClock for parking windows, grace periods & expiry sweeps
import { systemClock } from '../../core/time/system-clock.js';
import {
  ChargingPointStatus,
  ParkingReservationOrigin,
  ParkingSessionStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  Role,
  SpaceAllocationType,
  VehicleCategory,
} from '@e-mobile-hub/shared/domain/enum';
import {
  ChargingErrorCode,
  HubErrorCode,
  ParkingErrorCode,
  SystemErrorCode,
} from '@e-mobile-hub/shared/domain/error-codes';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import { AuthUserPayload } from '../../core/auth/auth.middleware.js';
import { chargingPolicy, noShowPolicy, parkingPolicy } from '../../core/configs/config.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../core/errors/app.error.js';
import {
  buildPaginationMeta,
  PaginatedResultDto,
} from '../../core/utils/pagination.util.js';
import {
  addMinutes,
  diffInMinutes,
  extractTimezoneOffset,
  formatIsoWithOffset,
  isAfter,
  isBefore,
  parseIsoInstantStrict,
  subHours,
  subMinutes,
} from '../../core/utils/time.util.js';
import type { ChargingPoint } from '../charging/charging.model.js';
import type { IChargingRepository } from '../charging/repository/charging.repo.js';
import { executeBayFaultReallocation } from './bay-fault.helper.js';
import {
  BayFaultReportRequestDto,
  BayFaultResolutionDto,
  CancelParkingReservationResponseDto,
  ChangeParkingTimeRequestDto,
  CheckParkingAvailabilityQueryDto,
  CheckParkingAvailabilityResponseDto,
  CreateParkingReservationRequestDto,
  ExtendOptionItemDto,
  ExtendParkingRequestDto,
  ParkingDisplayStatus,
  ParkingReservationDetailDto,
  ParkingReservationItemDto,
  ParkingSlotOptionDto,
  PrepareChargingCandidateDto,
  PrepareChargingQueryDto,
  PrepareChargingResponseDto,
  SlotAlternativeDto,
  SweepExpiredReservationsResponseDto,
} from './parking.dto.js';
import { ParkingReservation, ParkingSession, ParkingSpace } from './parking.model.js';
import type { IParkingRepository } from './repository/parking.repo.js';

export class ParkingService {
  constructor(
    private readonly parkingRepo: IParkingRepository,
    private readonly chargingRepo: IChargingRepository
  ) {}

  async listAllSpaces(hubId?: string): Promise<ParkingSpace[]> {
    return this.parkingRepo.listAllSpaces(hubId);
  }

  private assertReservationAccess(
    reservation: ParkingReservation,
    actor?: AuthUserPayload
  ): void {
    if (!actor) return;
    if (actor.role === Role.STUDENT && reservation.userId !== actor.id) {
      throw new ForbiddenError(
        'You do not have permission to access or modify this parking reservation',
        SystemErrorCode.FORBIDDEN
      );
    }
  }

  private assertDirectParkingFlow(reservation: ParkingReservation): void {
    if (reservation.origin === ParkingReservationOrigin.CHARGING_BUNDLE) {
      throw new BadRequestError(
        'This reservation belongs to a direct charging bundle. Please view or manage it through Charging endpoints.',
        ParkingErrorCode.PARKING_MANAGED_BY_CHARGING_BUNDLE
      );
    }
  }

  private parseParkingInstant(value: string, fieldName: string): Date {
    try {
      return parseIsoInstantStrict(value, fieldName);
    } catch (err: any) {
      throw new BadRequestError(
        err?.message || 'Invalid startTime or endTime format. ISO 8601 string with timezone offset required',
        ParkingErrorCode.PARKING_WINDOW_INVALID
      );
    }
  }

  private validateTimeWindow(
    startTimeStr: string,
    endTimeStr: string,
    now: Date = systemClock.now(),
    maxDurationHours: number = parkingPolicy.maxDurationHours
  ): { startTime: Date; endTime: Date } {
    const startTime = this.parseParkingInstant(startTimeStr, 'startTime');
    const endTime = this.parseParkingInstant(endTimeStr, 'endTime');

    if (!isBefore(startTime, endTime)) {
      throw new BadRequestError(
        'End time must be after start time',
        ParkingErrorCode.PARKING_WINDOW_INVALID
      );
    }

    const durationMinutes = diffInMinutes(endTime, startTime);
    if (durationMinutes < parkingPolicy.minDurationMinutes) {
      throw new BadRequestError(
        `Booking duration must be at least ${parkingPolicy.minDurationMinutes} minutes`,
        ParkingErrorCode.PARKING_WINDOW_INVALID
      );
    }

    const maxDurationMinutes = maxDurationHours * 60;
    if (durationMinutes > maxDurationMinutes) {
      throw new BadRequestError(
        `Booking duration cannot exceed ${maxDurationHours} hours`,
        ParkingErrorCode.PARKING_WINDOW_INVALID
      );
    }

    const minAllowedStart = subMinutes(now, parkingPolicy.clockToleranceSeconds / 60);
    if (isBefore(startTime, minAllowedStart)) {
      throw new BadRequestError(
        'Start time cannot be in the past',
        ParkingErrorCode.PARKING_WINDOW_INVALID
      );
    }

    return { startTime, endTime };
  }

  private async generateUniqueBookingCode(): Promise<string> {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    let isUnique = false;
    let attempts = 0;

    while (!isUnique && attempts < 10) {
      attempts++;
      let suffix = '';
      const randomBytes = crypto.randomBytes(6);
      for (let i = 0; i < 6; i++) {
        const byte = randomBytes[i] ?? 0;
        suffix += chars.charAt(byte % chars.length);
      }
      code = `PK-${suffix}`;

      const existing = await this.parkingRepo.findReservationByCode(code);
      if (!existing) {
        isUnique = true;
      }
    }

    return code;
  }

  private async assertUserNotBlockedByNoShow(userId: string, now: Date): Promise<void> {
    const user = await this.parkingRepo.findUserById(userId);
    if (user?.blockedUntil && isBefore(now, new Date(user.blockedUntil))) {
      throw new ForbiddenError(
        `User is temporarily blocked from making advance reservations due to repeated no-shows. Blocked until ${new Date(user.blockedUntil).toISOString()}`,
        ParkingErrorCode.USER_RESERVATION_BLOCKED_NOSHOW
      );
    }
  }

  private async checkAdvanceQuota(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<{ isAllowed: boolean; maxAllowed: number; currentBookings: number }> {
    const [eligibleCount, currentBookings] = await Promise.all([
      this.parkingRepo.countEligibleParkingSpacesByHubId(hubId),
      this.parkingRepo.countActiveOverlappingPlainReservations(
        hubId,
        startTime,
        endTime,
        excludeBookingCode
      ),
    ]);
    const maxAllowed = Math.max(
      parkingPolicy.minAdvanceQuotaSlots,
      Math.ceil(eligibleCount * parkingPolicy.advanceQuotaRatio)
    );

    return {
      isAllowed: currentBookings < maxAllowed,
      maxAllowed,
      currentBookings,
    };
  }

  private async findLinkedActiveCharging(
    parkingReservationId: string
  ): Promise<string | null> {
    const active = await this.chargingRepo.findActiveReservationsByParkingReservationId(
      parkingReservationId
    );
    const first = active[0];
    return first ? first.bookingCode ?? first.id : null;
  }

  private isImmediateOccupancyConflict(
    space: ParkingSpace,
    startTime: Date,
    now: Date
  ): boolean {
    const immediateWindowEnd = addMinutes(now, parkingPolicy.arriveGraceMinutes);
    return !isAfter(startTime, immediateWindowEnd) && space.status === ParkingSpaceStatus.OCCUPIED;
  }

  private async findFreeChargingBaysForHub(
    hubId: string,
    startTime: Date,
    endTime: Date,
    now: Date
  ): Promise<Array<{ space: ParkingSpace; charger: ChargingPoint; port: number }>> {
    const [chargingSpaces, chargersAtHub, busySpaceIds, busyChargerIds] = await Promise.all([
      this.parkingRepo.findChargingEligibleSpacesByHubId(hubId),
      this.chargingRepo.listChargersByHub(hubId),
      this.parkingRepo.findConflictingSpaceIdsForHub(hubId, startTime, endTime),
      this.chargingRepo.findConflictingChargerIdsForHub(hubId, startTime, endTime),
    ]);

    const chargerBySpaceId = new Map<string, { charger: ChargingPoint; port: number }>();
    chargersAtHub.forEach((c, idx) => {
      if (c.parkingSpaceId) {
        chargerBySpaceId.set(c.parkingSpaceId, { charger: c, port: idx + 1 });
      }
    });

    const freeCandidates: Array<{ space: ParkingSpace; charger: ChargingPoint; port: number }> = [];
    for (const space of chargingSpaces) {
      const entry = chargerBySpaceId.get(space.id);
      if (!entry) continue;
      const { charger, port } = entry;
      if (
        charger.status === ChargingPointStatus.FAULTED ||
        charger.status === ChargingPointStatus.MAINTENANCE ||
        charger.status === ChargingPointStatus.OFFLINE
      ) {
        continue;
      }
      if (this.isImmediateOccupancyConflict(space, startTime, now)) {
        continue;
      }
      if (busySpaceIds.has(space.id) || busyChargerIds.has(charger.id)) {
        continue;
      }
      freeCandidates.push({ space, charger, port });
    }
    return freeCandidates;
  }

  private resolveBookingCode(reservation: ParkingReservation): string {
    return reservation.bookingCode ?? reservation.id;
  }

  /**
   * Lists parking slots at a Hub for UI dropdown selection.
   * By default excludes slots with a mounted ChargingPoint (plain parking pool).
   */
  async listSlots(hubId: string, includeCharging = false): Promise<ParkingSlotOptionDto[]> {
    const hub = await this.parkingRepo.findHubById(hubId);
    if (!hub) {
      throw new NotFoundError(`Hub with id '${hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const slots = includeCharging
      ? await this.parkingRepo.findParkingSpacesByHubId(hub.id)
      : await this.parkingRepo.findEligibleParkingSpacesByHubId(hub.id);

    return slots.map((s) => ({
      id: s.id,
      hubId: s.hubId,
      slotNumber: s.slotNumber,
      allocationType: s.allocationType,
      allowedVehicleType: s.allowedVehicleType,
      status: s.status,
    }));
  }

  private async fetchAndMapReservations(
    actor?: AuthUserPayload,
    filter?: {
      userId?: string | undefined;
      hubId?: string | undefined;
      status?: string | undefined;
      includeBundled?: boolean | undefined;
      page?: number | undefined;
      limit?: number | undefined;
    }
  ): Promise<{ items: ParkingReservationItemDto[]; total: number }> {
    const effectiveUserId = actor?.role === Role.STUDENT ? actor.id : filter?.userId;
    const includeBundled =
      actor?.role === Role.STUDENT ? false : (filter?.includeBundled ?? false);

    const { items: reservations, total } = await this.parkingRepo.listReservations({
      ...(effectiveUserId !== undefined ? { userId: effectiveUserId } : {}),
      ...(filter?.hubId !== undefined ? { hubId: filter.hubId } : {}),
      ...(filter?.status ? { status: filter.status.toUpperCase() as ReservationStatus } : {}),
      ...(!includeBundled ? { origin: ParkingReservationOrigin.DIRECT_PARKING } : {}),
      ...(filter?.page !== undefined ? { page: filter.page } : {}),
      ...(filter?.limit !== undefined ? { limit: filter.limit } : {}),
    });

    const items: ParkingReservationItemDto[] = reservations.map((res) => {
      const start = new Date(res.startTime);
      const end = new Date(res.endTime);
      const arriveBy = addMinutes(start, parkingPolicy.arriveGraceMinutes);
      const freeCancellationUntil = subHours(start, parkingPolicy.freeCancellationHours);
      const offset = res.timezoneOffset || '+07:00';

      return {
        id: res.id,
        bookingCode: this.resolveBookingCode(res),
        hubId: res.hubId,
        hubName: res.hub?.name || 'Unknown Hub',
        slotId: res.parkingSpaceId,
        slotNumber: res.parkingSpace?.slotNumber || 'P-XX',
        vehicleCategory: res.vehicleCategory,
        origin: res.origin ?? ParkingReservationOrigin.DIRECT_PARKING,
        chargingRequested: Boolean(res.chargingRequested),
        linkedChargingBookingCode: res.activeChargingBookingCode ?? null,
        startTime: formatIsoWithOffset(start, offset),
        endTime: formatIsoWithOffset(end, offset),
        arriveBy: formatIsoWithOffset(arriveBy, offset),
        freeCancellationUntil: formatIsoWithOffset(freeCancellationUntil, offset),
        status: res.status,
        checkInAt: res.session?.checkInAt
          ? formatIsoWithOffset(new Date(res.session.checkInAt), offset)
          : null,
        checkOutAt: res.session?.checkOutAt
          ? formatIsoWithOffset(new Date(res.session.checkOutAt), offset)
          : null,
        createdAt: formatIsoWithOffset(new Date(res.createdAt), offset),
      };
    });

    return { items, total };
  }

  async listReservations(
    actor?: AuthUserPayload,
    filter?: {
      userId?: string | undefined;
      hubId?: string | undefined;
      status?: string | undefined;
      includeBundled?: boolean | undefined;
    }
  ): Promise<ParkingReservationItemDto[]> {
    const { items } = await this.fetchAndMapReservations(actor, filter);
    return items;
  }

  async listReservationsPaginated(
    actor?: AuthUserPayload,
    filter?: {
      userId?: string | undefined;
      hubId?: string | undefined;
      status?: string | undefined;
      includeBundled?: boolean | undefined;
      page: number;
      limit: number;
    }
  ): Promise<PaginatedResultDto<ParkingReservationItemDto>> {
    const page = filter?.page ?? 1;
    const limit = filter?.limit ?? 50;
    const { items, total } = await this.fetchAndMapReservations(actor, {
      ...filter,
      page,
      limit,
    });
    return {
      items,
      pagination: buildPaginationMeta(page, limit, total),
    };
  }

  /**
   * Use Case B Handoff 1 helper:
   * Called when user ticks "Need charging" on Parking Reservation form (before DB write).
   * Validates [startTime, endTime] and checks whether selected slotId has an operational free charger;
   * if not (e.g., user picked plain slot P-01), auto-assigns an operational charging bay + charger at the same hub.
   */
  async prepareChargingBooking(
    query: PrepareChargingQueryDto,
    now: Date = systemClock.now()
  ): Promise<PrepareChargingResponseDto> {
    const hub = await this.parkingRepo.findHubById(query.hubId);
    if (!hub) {
      throw new NotFoundError(`Hub with id '${query.hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const { startTime, endTime } = this.validateTimeWindow(query.startTime, query.endTime, now);
    const offset = extractTimezoneOffset(query.startTime, '+07:00');

    const freeCandidates = await this.findFreeChargingBaysForHub(
      hub.id,
      startTime,
      endTime,
      now
    );

    const toCandidateDto = (c: {
      space: ParkingSpace;
      charger: ChargingPoint;
      port: number;
    }): PrepareChargingCandidateDto => ({
      slot: {
        id: c.space.id,
        slotNumber: c.space.slotNumber,
        allocationType: c.space.allocationType,
      },
      charger: {
        id: c.charger.id,
        code: c.charger.code,
        maxPowerKw: c.charger.maxPowerKw,
        port: c.port,
      },
    });
    const availableCandidates = freeCandidates.map(toCandidateDto);

    let originalSlot: ParkingSpace | null = null;
    if (query.slotId) {
      originalSlot = await this.parkingRepo.findParkingSpaceById(query.slotId);
      if (!originalSlot) {
        throw new NotFoundError(
          `Parking slot with id '${query.slotId}' not found`,
          ParkingErrorCode.PARKING_SLOT_NOT_FOUND
        );
      }
      if (originalSlot.hubId !== hub.id) {
        throw new BadRequestError(
          `Slot '${originalSlot.slotNumber}' does not belong to hub '${hub.name}'`,
          ParkingErrorCode.PARKING_SLOT_NOT_FOUND
        );
      }

      const matched = freeCandidates.find((c) => c.space.id === originalSlot!.id);
      if (matched) {
        const mapped = toCandidateDto(matched);
        return {
          isAvailable: true,
          slotReassigned: false,
          message: `Space ${matched.space.slotNumber} (${matched.charger.code}) is ready for parking and charging.`,
          originalSlotId: originalSlot.id,
          originalSlotNumber: originalSlot.slotNumber,
          resolvedSlot: mapped.slot,
          resolvedCharger: mapped.charger,
          availableCandidates,
          hubId: hub.id,
          hubName: hub.name,
          startTime: formatIsoWithOffset(startTime, offset),
          endTime: formatIsoWithOffset(endTime, offset),
        };
      }
    }

    const fallback = freeCandidates[0];
    if (fallback) {
      const reassigned = Boolean(originalSlot && originalSlot.id !== fallback.space.id);
      const message = reassigned
        ? `Space ${originalSlot!.slotNumber} does not have an available charging point. System automatically selected ${fallback.space.slotNumber} with Charger ${fallback.charger.code}.`
        : `Charging space ${fallback.space.slotNumber} (${fallback.charger.code}) is available for this window.`;
      const mapped = toCandidateDto(fallback);

      return {
        isAvailable: true,
        slotReassigned: reassigned,
        message,
        ...(originalSlot ? { originalSlotId: originalSlot.id, originalSlotNumber: originalSlot.slotNumber } : {}),
        resolvedSlot: mapped.slot,
        resolvedCharger: mapped.charger,
        availableCandidates,
        hubId: hub.id,
        hubName: hub.name,
        startTime: formatIsoWithOffset(startTime, offset),
        endTime: formatIsoWithOffset(endTime, offset),
      };
    }

    const allHubs = await this.parkingRepo.listHubs();
    const otherHubs = allHubs.filter((h) => h.id !== hub.id);
    const otherResults = await Promise.all(
      otherHubs.map(async (h) => ({
        hubId: h.id,
        hubName: h.name,
        availablePorts: (await this.findFreeChargingBaysForHub(h.id, startTime, endTime, now)).length,
      }))
    );
    const nearbyAlternatives = otherResults.filter((item) => item.availablePorts > 0);

    return {
      isAvailable: false,
      slotReassigned: false,
      message: `No charging-equipped parking space is available at ${hub.name} for the selected time window.`,
      hubId: hub.id,
      hubName: hub.name,
      nearbyAlternatives,
    };
  }

  async checkAvailability(
    query: CheckParkingAvailabilityQueryDto
  ): Promise<CheckParkingAvailabilityResponseDto> {
    const hub = await this.parkingRepo.findHubById(query.hubId);
    if (!hub) {
      throw new NotFoundError(`Hub with id '${query.hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const { startTime, endTime } = this.validateTimeWindow(query.startTime, query.endTime);

    const quota = await this.checkAdvanceQuota(hub.id, startTime, endTime, query.excludeBookingCode);
    if (!quota.isAllowed) {
      return {
        isAvailable: false,
        message: `Advance booking quota reached for this time window (${quota.currentBookings}/${quota.maxAllowed} slots reserved). Remaining slots are reserved for walk-in parking.`,
        availableSpaces: 0,
        conflictedSlot: {
          id: query.slotId || '',
          slotNumber: 'N/A',
        },
        alternatives: {
          otherSlot: null,
        },
      };
    }

    const [eligibleSlots, busySpaceIds] = await Promise.all([
      this.parkingRepo.findEligibleParkingSpacesByHubId(hub.id),
      this.parkingRepo.findConflictingSpaceIdsForHub(
        hub.id,
        startTime,
        endTime,
        query.excludeBookingCode
      ),
    ]);
    if (eligibleSlots.length === 0) {
      throw new BadRequestError(
        'Hub has no available parking spaces for private booking',
        ParkingErrorCode.PARKING_SLOT_UNAVAILABLE
      );
    }

    const toSlotAlternative = (s: ParkingSpace): SlotAlternativeDto => ({
      id: s.id,
      slotNumber: s.slotNumber,
      allocationType: s.allocationType,
    });
    const freeSlots = eligibleSlots.filter((s) => !busySpaceIds.has(s.id));
    const availableSlots = freeSlots.map(toSlotAlternative);

    if (query.slotId) {
      const targetSlot = await this.parkingRepo.findParkingSpaceById(query.slotId);
      if (!targetSlot) {
        throw new NotFoundError(
          `Parking slot with id '${query.slotId}' not found`,
          ParkingErrorCode.PARKING_SLOT_NOT_FOUND
        );
      }

      if (targetSlot.hubId !== hub.id) {
        throw new BadRequestError(
          `Slot '${targetSlot.slotNumber}' does not belong to hub '${hub.name}'`,
          ParkingErrorCode.PARKING_SLOT_NOT_FOUND
        );
      }

      const isEligible = eligibleSlots.some((s) => s.id === targetSlot.id);
      if (!isEligible) {
        throw new BadRequestError(
          `Slot '${targetSlot.slotNumber}' is not available for private booking`,
          ParkingErrorCode.PARKING_SLOT_UNAVAILABLE
        );
      }

      if (busySpaceIds.has(targetSlot.id)) {
        const alternative = freeSlots.find((s) => s.id !== targetSlot.id);
        const otherSlotDto: SlotAlternativeDto | null = alternative
          ? toSlotAlternative(alternative)
          : null;

        return {
          isAvailable: false,
          message: `Parking slot ${targetSlot.slotNumber} is already booked for the requested window`,
          availableSpaces: freeSlots.length,
          conflictedSlot: {
            id: targetSlot.id,
            slotNumber: targetSlot.slotNumber,
          },
          alternatives: {
            otherSlot: otherSlotDto,
          },
        };
      }

      return {
        isAvailable: true,
        message: `${targetSlot.slotNumber} is free for the whole window`,
        availableSpaces: freeSlots.length,
        slot: toSlotAlternative(targetSlot),
        availableSlots,
      };
    }

    const firstFree = freeSlots[0];
    if (!firstFree) {
      return {
        isAvailable: false,
        message: 'All parking spaces at this hub are booked for the requested window',
        availableSpaces: 0,
        conflictedSlot: { id: '', slotNumber: '' },
        alternatives: { otherSlot: null },
      };
    }

    return {
      isAvailable: true,
      message: `${freeSlots.length} spaces free for the whole window`,
      availableSpaces: freeSlots.length,
      slot: toSlotAlternative(firstFree),
      availableSlots,
    };
  }

  async createReservation(
    dto: CreateParkingReservationRequestDto,
    userId: string
  ): Promise<ParkingReservationItemDto> {
    const hub = await this.parkingRepo.findHubById(dto.hubId);
    if (!hub) {
      throw new NotFoundError(`Hub with id '${dto.hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const { startTime, endTime } = this.validateTimeWindow(dto.startTime, dto.endTime);

    const now = systemClock.now();
    await this.assertUserNotBlockedByNoShow(userId, now);

    const quota = await this.checkAdvanceQuota(hub.id, startTime, endTime);
    if (!quota.isAllowed) {
      throw new ConflictError(
        `Advance booking quota reached for this time window (${quota.currentBookings}/${quota.maxAllowed} slots reserved). Remaining slots are reserved for walk-in parking.`,
        ParkingErrorCode.PARKING_ADVANCE_QUOTA_EXCEEDED
      );
    }

    const eligibleSlots = await this.parkingRepo.findEligibleParkingSpacesByHubId(hub.id);
    if (eligibleSlots.length === 0) {
      throw new BadRequestError(
        'Hub has no available parking spaces for private booking',
        ParkingErrorCode.PARKING_SLOT_UNAVAILABLE
      );
    }

    let assignedSlot: ParkingSpace | null = null;

    if (dto.slotId) {
      const targetSlot = await this.parkingRepo.findParkingSpaceById(dto.slotId);
      if (!targetSlot) {
        throw new NotFoundError(
          `Parking slot with id '${dto.slotId}' not found`,
          ParkingErrorCode.PARKING_SLOT_NOT_FOUND
        );
      }

      if (targetSlot.hubId !== hub.id) {
        throw new BadRequestError(
          `Slot '${targetSlot.slotNumber}' does not belong to hub '${hub.name}'`,
          ParkingErrorCode.PARKING_SLOT_NOT_FOUND
        );
      }

      const isEligible = eligibleSlots.some((s) => s.id === targetSlot.id);
      if (!isEligible) {
        throw new BadRequestError(
          `Slot '${targetSlot.slotNumber}' is not available for plain parking booking`,
          ParkingErrorCode.PARKING_SLOT_UNAVAILABLE
        );
      }

      const conflicts = await this.parkingRepo.findConflictingReservations(
        targetSlot.id,
        startTime,
        endTime
      );
      if (conflicts.length > 0) {
        throw new ConflictError(
          `Space ${targetSlot.slotNumber} was just taken for this time window`,
          ParkingErrorCode.PARKING_SCHEDULE_CONFLICT
        );
      }

      assignedSlot = targetSlot;
    } else {
      const busySpaceIds = await this.parkingRepo.findConflictingSpaceIdsForHub(
        hub.id,
        startTime,
        endTime
      );
      assignedSlot = eligibleSlots.find((slot) => !busySpaceIds.has(slot.id)) ?? null;

      if (!assignedSlot) {
        throw new ConflictError(
          'No parking spaces available for the requested time window',
          ParkingErrorCode.PARKING_SCHEDULE_CONFLICT
        );
      }
    }

    const bookingCode = await this.generateUniqueBookingCode();
    const id = crypto.randomUUID();
    const timezoneOffset = extractTimezoneOffset(dto.startTime, '+07:00');

    const newReservation: ParkingReservation = {
      id,
      bookingCode,
      userId,
      hubId: hub.id,
      parkingSpaceId: assignedSlot.id,
      vehicleCategory: dto.vehicleCategory || VehicleCategory.E_MOTORCYCLE,
      status: ReservationStatus.CONFIRMED,
      chargingRequested: false,
      origin: ParkingReservationOrigin.DIRECT_PARKING,
      startTime,
      endTime,
      cancelledAt: null,
      timezoneOffset,
      createdAt: now,
      updatedAt: now,
    };

    const arriveBy = addMinutes(startTime, parkingPolicy.arriveGraceMinutes);
    const shouldMarkReserved =
      !isAfter(startTime, now) &&
      !isAfter(now, arriveBy) &&
      assignedSlot.status === ParkingSpaceStatus.AVAILABLE;

    await this.parkingRepo.createPlainReservationTx({
      reservation: newReservation,
      maxAdvanceQuota: quota.maxAllowed,
      markSpaceReserved: shouldMarkReserved,
    });

    // ADDED: Emit realtime parking & hub resource updates after successful reservation transaction
    this.emitParkingRealtime(hub.id, { action: 'created', bookingCode, slotId: assignedSlot.id });

    const freeCancellationUntil = subHours(startTime, parkingPolicy.freeCancellationHours);

    return {
      id: newReservation.id,
      bookingCode,
      hubId: hub.id,
      hubName: hub.name,
      slotId: assignedSlot.id,
      slotNumber: assignedSlot.slotNumber,
      vehicleCategory: newReservation.vehicleCategory,
      origin: ParkingReservationOrigin.DIRECT_PARKING,
      chargingRequested: false,
      linkedChargingBookingCode: null,
      startTime: formatIsoWithOffset(newReservation.startTime, timezoneOffset),
      endTime: formatIsoWithOffset(newReservation.endTime, timezoneOffset),
      arriveBy: formatIsoWithOffset(arriveBy, timezoneOffset),
      freeCancellationUntil: formatIsoWithOffset(freeCancellationUntil, timezoneOffset),
      status: newReservation.status,
      checkInAt: null,
      checkOutAt: null,
      createdAt: formatIsoWithOffset(newReservation.createdAt, timezoneOffset),
    };
  }

  async getReservationDetail(
    bookingCode: string,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<ParkingReservationDetailDto> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(
        `Reservation with booking code '${bookingCode}' not found`,
        ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND
      );
    }

    this.assertReservationAccess(reservation, actor);
    this.assertDirectParkingFlow(reservation);

    const [hub, slot, session, linkedCode] = await Promise.all([
      this.parkingRepo.findHubById(reservation.hubId),
      this.parkingRepo.findParkingSpaceById(reservation.parkingSpaceId),
      this.parkingRepo.findSessionByReservationId(reservation.id),
      this.findLinkedActiveCharging(reservation.id),
    ]);

    const start = new Date(reservation.startTime);
    const end = new Date(reservation.endTime);
    const arriveBy = addMinutes(start, parkingPolicy.arriveGraceMinutes);
    const freeCancellationUntil = subHours(start, parkingPolicy.freeCancellationHours);

    let displayStatus: ParkingDisplayStatus;
    if (reservation.cancelledAt || reservation.status === ReservationStatus.CANCELLED) {
      displayStatus = 'CANCELLED';
    } else if (
      session?.status === ParkingSessionStatus.COMPLETED ||
      session?.checkOutAt ||
      reservation.status === ReservationStatus.COMPLETED
    ) {
      displayStatus = 'COMPLETED';
    } else if (
      session?.status === ParkingSessionStatus.PARKED ||
      reservation.status === ReservationStatus.CHECKED_IN
    ) {
      displayStatus = 'PARKED';
    } else if (isBefore(now, start)) {
      displayStatus = 'BOOKED';
    } else if (!isAfter(now, arriveBy)) {
      displayStatus = 'HELD';
    } else {
      displayStatus = 'EXPIRED';
    }

    const canCheckIn = displayStatus === 'HELD' && !isBefore(now, start);
    const canCancel = ['BOOKED', 'HELD'].includes(displayStatus);
    const isFreeCancellation = isBefore(now, freeCancellationUntil);
    const canExtend = ['BOOKED', 'HELD', 'PARKED'].includes(displayStatus);
    const offset = reservation.timezoneOffset || '+07:00';

    return {
      id: reservation.id,
      bookingCode: this.resolveBookingCode(reservation),
      hubId: reservation.hubId,
      hubName: hub?.name || 'Unknown Hub',
      slotId: reservation.parkingSpaceId,
      slotNumber: slot?.slotNumber || 'P-XX',
      slotKind: slot?.allocationType || 'PRIVATE_ONLY',
      vehicleCategory: reservation.vehicleCategory,
      origin: reservation.origin ?? ParkingReservationOrigin.DIRECT_PARKING,
      chargingRequested: Boolean(reservation.chargingRequested),
      linkedChargingBookingCode: linkedCode,
      startTime: formatIsoWithOffset(start, offset),
      endTime: formatIsoWithOffset(end, offset),
      arriveBy: formatIsoWithOffset(arriveBy, offset),
      freeCancellationUntil: formatIsoWithOffset(freeCancellationUntil, offset),
      status: reservation.status,
      displayStatus,
      checkInAt: session?.checkInAt ? formatIsoWithOffset(new Date(session.checkInAt), offset) : null,
      checkOutAt: session?.checkOutAt ? formatIsoWithOffset(new Date(session.checkOutAt), offset) : null,
      canCheckIn,
      canCancel,
      isFreeCancellation,
      canExtend,
      createdAt: formatIsoWithOffset(new Date(reservation.createdAt), offset),
    };
  }

  async getExtendOptions(
    bookingCode: string,
    actor?: AuthUserPayload
  ): Promise<{ bookingCode: string; options: ExtendOptionItemDto[] }> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(
        `Reservation with booking code '${bookingCode}' not found`,
        ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND
      );
    }

    this.assertReservationAccess(reservation, actor);
    this.assertDirectParkingFlow(reservation);

    const session = await this.parkingRepo.findSessionByReservationId(reservation.id);
    const resolvedCode = this.resolveBookingCode(reservation);

    if (
      reservation.cancelledAt ||
      reservation.status === ReservationStatus.CANCELLED ||
      reservation.status === ReservationStatus.COMPLETED ||
      session?.status === ParkingSessionStatus.COMPLETED
    ) {
      return { bookingCode: resolvedCode, options: [] };
    }

    const currentEnd = new Date(reservation.endTime);
    const startMs = new Date(reservation.startTime).getTime();
    const mountedCharger = await this.chargingRepo.findChargerByParkingSpaceId(
      reservation.parkingSpaceId
    );
    const isChargerBay = Boolean(mountedCharger || reservation.chargingRequested);
    const maxChargerBayMins = parkingPolicy.maxChargerBayParkingHours * 60;
    const linkedChargingCode = isChargerBay
      ? await this.findLinkedActiveCharging(reservation.id)
      : null;
    const durations = [30, 60];
    const offset = reservation.timezoneOffset || '+07:00';
    const options: ExtendOptionItemDto[] = [];

    for (const mins of durations) {
      const candidateEnd = addMinutes(currentEnd, mins);
      const totalMins = (candidateEnd.getTime() - startMs) / 60_000;
      const withinChargerCap = !isChargerBay || totalMins <= maxChargerBayMins;
      const conflicts = await this.parkingRepo.findConflictingReservations(
        reservation.parkingSpaceId,
        currentEnd,
        candidateEnd,
        resolvedCode
      );
      const chargerConflicts = mountedCharger
        ? await this.chargingRepo.findOverlappingReservationsForCharger(
            mountedCharger.id,
            currentEnd,
            candidateEnd,
            linkedChargingCode ?? undefined
          )
        : [];

      options.push({
        minutes: mins,
        label: mins === 60 ? '+1 hour' : `+${mins} min`,
        newEndTime: formatIsoWithOffset(candidateEnd, offset),
        ok: withinChargerCap && conflicts.length === 0 && chargerConflicts.length === 0,
      });
    }

    return { bookingCode: resolvedCode, options };
  }

  async checkIn(
    bookingCode: string,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<ParkingReservationItemDto> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(
        `Reservation with booking code '${bookingCode}' not found`,
        ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND
      );
    }

    this.assertReservationAccess(reservation, actor);
    this.assertDirectParkingFlow(reservation);

    if (reservation.cancelledAt || reservation.status === ReservationStatus.CANCELLED) {
      throw new BadRequestError(
        'Cannot check in to a cancelled reservation',
        ParkingErrorCode.PARKING_CANNOT_CHECKIN
      );
    }

    const existingSession = await this.parkingRepo.findSessionByReservationId(reservation.id);
    if (
      existingSession?.status === ParkingSessionStatus.COMPLETED ||
      reservation.status === ReservationStatus.COMPLETED
    ) {
      throw new BadRequestError(
        'Reservation already completed',
        ParkingErrorCode.PARKING_CANNOT_CHECKIN
      );
    }

    if (existingSession || reservation.status === ReservationStatus.CHECKED_IN) {
      throw new BadRequestError(
        'Vehicle is already checked in for this reservation',
        ParkingErrorCode.PARKING_CANNOT_CHECKIN
      );
    }

    const start = new Date(reservation.startTime);
    const graceDeadline = addMinutes(start, parkingPolicy.arriveGraceMinutes);

    if (isBefore(now, start)) {
      throw new BadRequestError(
        'Cannot check in before scheduled start time. Check-in opens at start time.',
        ParkingErrorCode.PARKING_CANNOT_CHECKIN
      );
    }

    if (isAfter(now, graceDeadline)) {
      throw new BadRequestError(
        `Check-in window expired (${parkingPolicy.arriveGraceMinutes} minutes grace period exceeded). Space has been released`,
        ParkingErrorCode.PARKING_CANNOT_CHECKIN
      );
    }

    const newSession: ParkingSession = {
      id: crypto.randomUUID(),
      parkingReservationId: reservation.id,
      checkInAt: now,
      checkOutAt: null,
      status: ParkingSessionStatus.PARKED,
      createdAt: now,
      updatedAt: now,
    };

    const updated = await this.parkingRepo.checkInParkingTx({
      reservationId: reservation.id,
      parkingSpaceId: reservation.parkingSpaceId,
      session: newSession,
    });

    // ADDED: Emit realtime parking & hub resource updates after successful check-in transaction
    this.emitParkingRealtime(reservation.hubId, {
      action: 'checked_in',
      bookingCode: this.resolveBookingCode(reservation),
      slotId: reservation.parkingSpaceId,
    });

    const [hub, slot, linkedCode] = await Promise.all([
      this.parkingRepo.findHubById(reservation.hubId),
      this.parkingRepo.findParkingSpaceById(reservation.parkingSpaceId),
      this.findLinkedActiveCharging(reservation.id),
    ]);

    const arriveBy = addMinutes(start, parkingPolicy.arriveGraceMinutes);
    const freeCancellationUntil = subHours(start, parkingPolicy.freeCancellationHours);
    const offset = reservation.timezoneOffset || '+07:00';

    return {
      id: reservation.id,
      bookingCode: this.resolveBookingCode(reservation),
      hubId: reservation.hubId,
      hubName: hub?.name || 'Unknown Hub',
      slotId: reservation.parkingSpaceId,
      slotNumber: slot?.slotNumber || 'P-XX',
      vehicleCategory: reservation.vehicleCategory,
      origin: reservation.origin ?? ParkingReservationOrigin.DIRECT_PARKING,
      chargingRequested: Boolean(reservation.chargingRequested),
      linkedChargingBookingCode: linkedCode,
      startTime: formatIsoWithOffset(start, offset),
      endTime: formatIsoWithOffset(new Date(reservation.endTime), offset),
      arriveBy: formatIsoWithOffset(arriveBy, offset),
      freeCancellationUntil: formatIsoWithOffset(freeCancellationUntil, offset),
      status: updated?.status || ReservationStatus.CHECKED_IN,
      checkInAt: formatIsoWithOffset(now, offset),
      checkOutAt: null,
      createdAt: formatIsoWithOffset(new Date(reservation.createdAt), offset),
    };
  }

  async extendReservation(
    bookingCode: string,
    dto: ExtendParkingRequestDto,
    actor?: AuthUserPayload,
    _now: Date = systemClock.now()
  ): Promise<{ bookingCode: string; newEndTime: string; message: string }> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(
        `Reservation with booking code '${bookingCode}' not found`,
        ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND
      );
    }

    this.assertReservationAccess(reservation, actor);
    this.assertDirectParkingFlow(reservation);

    if (reservation.cancelledAt || reservation.status === ReservationStatus.CANCELLED) {
      throw new BadRequestError(
        'Cannot extend a cancelled reservation',
        ParkingErrorCode.PARKING_CANNOT_EXTEND
      );
    }

    const session = await this.parkingRepo.findSessionByReservationId(reservation.id);
    if (
      session?.status === ParkingSessionStatus.COMPLETED ||
      reservation.status === ReservationStatus.COMPLETED
    ) {
      throw new BadRequestError(
        'Cannot extend a completed reservation',
        ParkingErrorCode.PARKING_CANNOT_EXTEND
      );
    }

    const minutes = Number(dto.extensionMinutes);
    if (!Number.isFinite(minutes) || minutes <= 0) {
      throw new BadRequestError(
        'Extension minutes must be a positive number',
        ParkingErrorCode.PARKING_CANNOT_EXTEND
      );
    }

    const maxExtensionMinutes = parkingPolicy.maxExtensionHours * 60;
    if (minutes > maxExtensionMinutes) {
      throw new BadRequestError(
        `Extension cannot exceed ${parkingPolicy.maxExtensionHours} hours (${maxExtensionMinutes} minutes)`,
        ParkingErrorCode.PARKING_CANNOT_EXTEND
      );
    }

    const resolvedCode = this.resolveBookingCode(reservation);
    const currentEnd = new Date(reservation.endTime);
    const newEnd = addMinutes(currentEnd, minutes);

    const mountedCharger = await this.chargingRepo.findChargerByParkingSpaceId(
      reservation.parkingSpaceId
    );
    const isChargerBay = Boolean(mountedCharger || reservation.chargingRequested);
    if (isChargerBay) {
      const totalMinutes = diffInMinutes(newEnd, new Date(reservation.startTime));
      const maxChargerMinutes = parkingPolicy.maxChargerBayParkingHours * 60;
      if (totalMinutes > maxChargerMinutes) {
        throw new BadRequestError(
          `Charger-equipped parking duration cannot exceed ${parkingPolicy.maxChargerBayParkingHours} hours (${maxChargerMinutes} minutes)`,
          ParkingErrorCode.PARKING_CANNOT_EXTEND
        );
      }
    }

    const conflicts = await this.parkingRepo.findConflictingReservations(
      reservation.parkingSpaceId,
      currentEnd,
      newEnd,
      resolvedCode
    );

    if (conflicts.length > 0) {
      throw new ConflictError(
        'Cannot extend parking: slot is already reserved by another user during the extension window',
        ParkingErrorCode.PARKING_SCHEDULE_CONFLICT
      );
    }

    if (mountedCharger) {
      const linkedChargingCode = await this.findLinkedActiveCharging(reservation.id);
      const chargerConflicts = await this.chargingRepo.findOverlappingReservationsForCharger(
        mountedCharger.id,
        currentEnd,
        newEnd,
        linkedChargingCode ?? undefined
      );
      if (chargerConflicts.length > 0) {
        throw new ConflictError(
          'Cannot extend parking: mounted charger has an overlapping charging schedule during the extension window',
          ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
        );
      }
    }

    await this.parkingRepo.updateReservation(reservation.id, {
      endTime: newEnd,
    });

    const offset = reservation.timezoneOffset || '+07:00';
    const formattedNewEnd = formatIsoWithOffset(newEnd, offset);

    return {
      bookingCode: resolvedCode,
      newEndTime: formattedNewEnd,
      message: `Extension confirmed: parking extended until ${formattedNewEnd}`,
    };
  }

  async changeReservationTime(
    bookingCode: string,
    dto: ChangeParkingTimeRequestDto,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<ParkingReservationItemDto> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(
        `Reservation with booking code '${bookingCode}' not found`,
        ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND
      );
    }

    this.assertReservationAccess(reservation, actor);
    this.assertDirectParkingFlow(reservation);

    const session = await this.parkingRepo.findSessionByReservationId(reservation.id);
    if (session || reservation.status === ReservationStatus.CHECKED_IN) {
      throw new BadRequestError(
        'Vehicle is already parked. Please use extend endpoint instead of changing scheduled time',
        ParkingErrorCode.PARKING_WINDOW_INVALID
      );
    }

    if (reservation.cancelledAt || reservation.status === ReservationStatus.CANCELLED) {
      throw new BadRequestError(
        'Cannot change time for a cancelled reservation',
        ParkingErrorCode.PARKING_WINDOW_INVALID
      );
    }

    if (reservation.status === ReservationStatus.COMPLETED) {
      throw new BadRequestError(
        'Cannot change time for a completed reservation',
        ParkingErrorCode.PARKING_WINDOW_INVALID
      );
    }

    const [currentSlot, mountedCharger, linkedCharging] = await Promise.all([
      this.parkingRepo.findParkingSpaceById(reservation.parkingSpaceId),
      this.chargingRepo.findChargerByParkingSpaceId(reservation.parkingSpaceId),
      this.chargingRepo.findActiveReservationsByParkingReservationId(reservation.id),
    ]);
    const activeCharging = linkedCharging[0] ?? null;
    const isChargerBay = Boolean(mountedCharger || activeCharging || reservation.chargingRequested);

    const { startTime: newStart, endTime: newEnd } = this.validateTimeWindow(
      dto.startTime,
      dto.endTime,
      now,
      isChargerBay ? parkingPolicy.maxChargerBayParkingHours : parkingPolicy.maxDurationHours
    );
    const resolvedCode = this.resolveBookingCode(reservation);
    const offset = dto.startTime
      ? extractTimezoneOffset(dto.startTime, reservation.timezoneOffset || '+07:00')
      : reservation.timezoneOffset || '+07:00';

    let targetChStart: Date | null = null;
    let targetChEnd: Date | null = null;

    if (activeCharging) {
      if (!dto.chargingStartTime || !dto.chargingEndTime) {
        throw new BadRequestError(
          'Changing schedule for a reservation with active charging requires re-entering chargingStartTime and chargingEndTime inside the new parking window.',
          ChargingErrorCode.CHARGING_SCHEDULE_RECONFIRM_REQUIRED
        );
      }
      try {
        targetChStart = parseIsoInstantStrict(dto.chargingStartTime, 'chargingStartTime');
        targetChEnd = parseIsoInstantStrict(dto.chargingEndTime, 'chargingEndTime');
      } catch (err: any) {
        throw new BadRequestError(
          err?.message || 'Invalid chargingStartTime or chargingEndTime.',
          ChargingErrorCode.CHARGING_WINDOW_INVALID
        );
      }
      if (!isBefore(targetChStart, targetChEnd)) {
        throw new BadRequestError(
          'Invalid chargingStartTime or chargingEndTime.',
          ChargingErrorCode.CHARGING_WINDOW_INVALID
        );
      }
      const chMins = diffInMinutes(targetChEnd, targetChStart);
      if (chMins < chargingPolicy.minDurationMinutes) {
        throw new BadRequestError(
          `Charging duration must be at least ${chargingPolicy.minDurationMinutes} minutes.`,
          ChargingErrorCode.CHARGING_DURATION_TOO_SHORT
        );
      }
      if (chMins > chargingPolicy.maxDurationHours * 60) {
        throw new BadRequestError(
          `Charging duration cannot exceed ${chargingPolicy.maxDurationHours} hours.`,
          ChargingErrorCode.CHARGING_WINDOW_INVALID
        );
      }
      const minAllowedChStart = subMinutes(now, chargingPolicy.clockToleranceSeconds / 60);
      if (isBefore(targetChStart, minAllowedChStart)) {
        throw new BadRequestError(
          'Charging startTime cannot be in the past.',
          ChargingErrorCode.CHARGING_WINDOW_INVALID
        );
      }
      if (isBefore(targetChStart, newStart) || isAfter(targetChEnd, newEnd)) {
        throw new BadRequestError(
          'Re-entered charging window [chargingStartTime, chargingEndTime] must stay inside the new parking window.',
          ChargingErrorCode.CHARGING_WINDOW_OUTSIDE_PARKING
        );
      }
    }

    let finalSpaceId = reservation.parkingSpaceId;

    if (isChargerBay) {
      // Parallel check across all operational charger bays in hub, prioritizing current slot (or chargerId)
      const chCode = activeCharging ? this.resolveBookingCode(activeCharging as any) : undefined;
      const effChStart = targetChStart ?? newStart;
      const effChEnd = targetChEnd ?? newEnd;

      const eligibleSpaces = await this.parkingRepo.findChargingEligibleSpacesByHubId(reservation.hubId);
      const candidates: Array<{ space: ParkingSpace; charger: ChargingPoint }> = [];

      if (dto.chargerId) {
        const prefCharger = await this.chargingRepo.findChargerById(dto.chargerId);
        if (!prefCharger || prefCharger.hubId !== reservation.hubId) {
          throw new NotFoundError(
            `Charging point '${dto.chargerId}' not found at hub`,
            ChargingErrorCode.CHARGING_POINT_NOT_FOUND
          );
        }
        const prefSpace = prefCharger.parkingSpaceId
          ? await this.parkingRepo.findParkingSpaceById(prefCharger.parkingSpaceId)
          : null;
        if (prefSpace) candidates.push({ space: prefSpace, charger: prefCharger });
      }

      if (currentSlot && mountedCharger && !candidates.some((c) => c.space.id === currentSlot.id)) {
        candidates.push({ space: currentSlot, charger: mountedCharger });
      }

      for (const s of eligibleSpaces) {
        if (candidates.some((c) => c.space.id === s.id)) continue;
        const c = await this.chargingRepo.findChargerByParkingSpaceId(s.id);
        if (c) candidates.push({ space: s, charger: c });
      }

      let chosenPair: { space: ParkingSpace; charger: ChargingPoint } | null = null;
      for (const pair of candidates) {
        if (
          pair.charger.status === ChargingPointStatus.FAULTED ||
          pair.charger.status === ChargingPointStatus.MAINTENANCE ||
          pair.charger.status === ChargingPointStatus.OFFLINE
        ) {
          continue;
        }
        if (pair.space.status === ParkingSpaceStatus.MAINTENANCE) continue;
        if (
          pair.space.allocationType !== SpaceAllocationType.PRIVATE_ONLY &&
          pair.space.allocationType !== SpaceAllocationType.FLEXIBLE
        ) {
          continue;
        }
        if (this.isImmediateOccupancyConflict(pair.space, newStart, now)) continue;

        const [pkConflicts, chConflicts] = await Promise.all([
          this.parkingRepo.findConflictingReservations(pair.space.id, newStart, newEnd, resolvedCode),
          this.chargingRepo.findOverlappingReservationsForCharger(pair.charger.id, effChStart, effChEnd, chCode),
        ]);
        if (pkConflicts.length === 0 && chConflicts.length === 0) {
          chosenPair = pair;
          break;
        }
      }

      if (!chosenPair) {
        throw new ConflictError(
          'No charging bay is available in this hub for the requested parking and charging window.',
          ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
        );
      }

      finalSpaceId = chosenPair.space.id;

      const slotChanged = chosenPair.space.id !== reservation.parkingSpaceId;
      const newArriveBy = addMinutes(newStart, parkingPolicy.arriveGraceMinutes);
      const entersImmediateHold = !isAfter(newStart, now) && !isAfter(now, newArriveBy);

      const oldHardwareRelease =
        slotChanged && currentSlot && currentSlot.status === ParkingSpaceStatus.RESERVED
          ? {
              parkingSpaceId: currentSlot.id,
              nextParkingStatus: ParkingSpaceStatus.AVAILABLE,
              ...(mountedCharger && mountedCharger.status === ChargingPointStatus.RESERVED
                ? {
                    chargingPointId: mountedCharger.id,
                    nextChargerStatus: ChargingPointStatus.AVAILABLE,
                  }
                : {}),
            }
          : !slotChanged && !entersImmediateHold && currentSlot?.status === ParkingSpaceStatus.RESERVED
            ? {
                parkingSpaceId: currentSlot.id,
                nextParkingStatus: ParkingSpaceStatus.AVAILABLE,
                ...(mountedCharger && mountedCharger.status === ChargingPointStatus.RESERVED
                  ? {
                      chargingPointId: mountedCharger.id,
                      nextChargerStatus: ChargingPointStatus.AVAILABLE,
                    }
                  : {}),
              }
            : undefined;

      const newHardwareReserve =
        entersImmediateHold && chosenPair.space.status === ParkingSpaceStatus.AVAILABLE
          ? {
              parkingSpaceId: chosenPair.space.id,
              chargingPointId: chosenPair.charger.id,
            }
          : undefined;

      await this.chargingRepo.rescheduleCombinedTx({
        parkingReservationId: reservation.id,
        parkingUpdates: {
          parkingSpaceId: chosenPair.space.id,
          startTime: newStart,
          endTime: newEnd,
          timezoneOffset: offset,
        },
        ...(activeCharging && targetChStart && targetChEnd
          ? {
              chargingReservationId: activeCharging.id,
              chargingUpdates: {
                chargingPointId: chosenPair.charger.id,
                allocatedPowerKw: chosenPair.charger.maxPowerKw,
                startTime: targetChStart,
                endTime: targetChEnd,
                timezoneOffset: offset,
              },
            }
          : {}),
        ...(oldHardwareRelease ? { oldHardwareRelease } : {}),
        ...(newHardwareReserve ? { newHardwareReserve } : {}),
      });
    } else {
      const quota = await this.checkAdvanceQuota(reservation.hubId, newStart, newEnd, resolvedCode);
      if (!quota.isAllowed) {
        throw new ConflictError(
          `Advance booking quota reached for the requested time window (${quota.currentBookings}/${quota.maxAllowed} slots reserved).`,
          ParkingErrorCode.PARKING_ADVANCE_QUOTA_EXCEEDED
        );
      }

      const conflicts = await this.parkingRepo.findConflictingReservations(
        reservation.parkingSpaceId,
        newStart,
        newEnd,
        resolvedCode
      );

      if (conflicts.length > 0) {
        throw new ConflictError(
          'The slot is already booked for the newly requested time window',
          ParkingErrorCode.PARKING_SCHEDULE_CONFLICT
        );
      }

      await this.parkingRepo.updateReservation(reservation.id, {
        startTime: newStart,
        endTime: newEnd,
        timezoneOffset: offset,
      });
    }

    const [hub, slot, linkedCode] = await Promise.all([
      this.parkingRepo.findHubById(reservation.hubId),
      this.parkingRepo.findParkingSpaceById(finalSpaceId),
      this.findLinkedActiveCharging(reservation.id),
    ]);

    const arriveBy = addMinutes(newStart, parkingPolicy.arriveGraceMinutes);
    const freeCancellationUntil = subHours(newStart, parkingPolicy.freeCancellationHours);

    return {
      id: reservation.id,
      bookingCode: resolvedCode,
      hubId: reservation.hubId,
      hubName: hub?.name || 'Unknown Hub',
      slotId: finalSpaceId,
      slotNumber: slot?.slotNumber || 'P-XX',
      vehicleCategory: reservation.vehicleCategory,
      origin: reservation.origin ?? ParkingReservationOrigin.DIRECT_PARKING,
      chargingRequested: Boolean(reservation.chargingRequested),
      linkedChargingBookingCode: linkedCode,
      startTime: formatIsoWithOffset(newStart, offset),
      endTime: formatIsoWithOffset(newEnd, offset),
      arriveBy: formatIsoWithOffset(arriveBy, offset),
      freeCancellationUntil: formatIsoWithOffset(freeCancellationUntil, offset),
      status: reservation.status,
      checkInAt: null,
      checkOutAt: null,
      createdAt: formatIsoWithOffset(new Date(reservation.createdAt), offset),
    };
  }

  async cancelReservation(
    bookingCode: string,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<CancelParkingReservationResponseDto> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(
        `Reservation with booking code '${bookingCode}' not found`,
        ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND
      );
    }

    this.assertReservationAccess(reservation, actor);
    this.assertDirectParkingFlow(reservation);

    if (reservation.cancelledAt || reservation.status === ReservationStatus.CANCELLED) {
      throw new BadRequestError(
        'Reservation is already cancelled',
        ParkingErrorCode.PARKING_CANNOT_CANCEL
      );
    }

    const session = await this.parkingRepo.findSessionByReservationId(reservation.id);
    if (
      session?.status === ParkingSessionStatus.COMPLETED ||
      reservation.status === ReservationStatus.COMPLETED
    ) {
      throw new BadRequestError(
        'Cannot cancel a completed reservation',
        ParkingErrorCode.PARKING_CANNOT_CANCEL
      );
    }

    if (session || reservation.status === ReservationStatus.CHECKED_IN) {
      throw new BadRequestError(
        'Vehicle is already checked in. Please end parking instead of cancelling',
        ParkingErrorCode.PARKING_CANNOT_CANCEL
      );
    }

    await this.parkingRepo.cancelOrEndParkingTx({
      reservationId: reservation.id,
      expectedStatus: ReservationStatus.CONFIRMED,
      targetStatus: ReservationStatus.CANCELLED,
      parkingSpaceId: reservation.parkingSpaceId,
      cancelledAt: now,
      now,
      arriveGraceMinutes: parkingPolicy.arriveGraceMinutes,
    });

    // ADDED: Emit realtime parking & hub resource updates after cancellation
    this.emitParkingRealtime(reservation.hubId, {
      action: 'cancelled',
      bookingCode: this.resolveBookingCode(reservation),
      slotId: reservation.parkingSpaceId,
    });

    const freeCancellationUntil = subHours(
      new Date(reservation.startTime),
      parkingPolicy.freeCancellationHours
    );
    const isFreeCancellation = isBefore(now, freeCancellationUntil);

    return {
      bookingCode: this.resolveBookingCode(reservation),
      isFreeCancellation,
      message: isFreeCancellation
        ? 'Booking cancelled successfully (Free cancellation window).'
        : 'Booking cancelled. Note: Cancellation made within 1 hour of start time (Late cancellation policy applied).',
    };
  }

  async endParking(
    bookingCode: string,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<{ bookingCode: string; checkOutAt: string; message: string }> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(
        `Reservation with booking code '${bookingCode}' not found`,
        ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND
      );
    }

    this.assertReservationAccess(reservation, actor);
    this.assertDirectParkingFlow(reservation);

    const session = await this.parkingRepo.findSessionByReservationId(reservation.id);

    if (
      session?.status === ParkingSessionStatus.COMPLETED ||
      session?.checkOutAt ||
      reservation.status === ReservationStatus.COMPLETED
    ) {
      throw new BadRequestError(
        'Parking session already ended',
        ParkingErrorCode.PARKING_CANNOT_CHECKIN
      );
    }

    if (!session && reservation.status !== ReservationStatus.CHECKED_IN) {
      throw new BadRequestError(
        'Vehicle has not checked in yet',
        ParkingErrorCode.PARKING_CANNOT_CHECKIN
      );
    }

    await this.parkingRepo.cancelOrEndParkingTx({
      reservationId: reservation.id,
      expectedStatus: ReservationStatus.CHECKED_IN,
      targetStatus: ReservationStatus.COMPLETED,
      parkingSpaceId: reservation.parkingSpaceId,
      ...(session ? { parkingSessionId: session.id, checkOutAt: now } : {}),
      now,
      arriveGraceMinutes: parkingPolicy.arriveGraceMinutes,
    });

    // ADDED: Emit realtime parking & hub resource updates after ending parking
    this.emitParkingRealtime(reservation.hubId, {
      action: 'ended',
      bookingCode: this.resolveBookingCode(reservation),
      slotId: reservation.parkingSpaceId,
    });

    const offset = reservation.timezoneOffset || '+07:00';

    return {
      bookingCode: this.resolveBookingCode(reservation),
      checkOutAt: formatIsoWithOffset(now, offset),
      message: 'Parking ended successfully. Please proceed to exit.',
    };
  }

  async sweepExpiredReservations(
    now: Date = systemClock.now()
  ): Promise<SweepExpiredReservationsResponseDto> {
    const graceCutoff = subMinutes(now, parkingPolicy.arriveGraceMinutes);
    const expiredList = await this.parkingRepo.findExpiredReservations(graceCutoff);
    const expiredBookingCodes: string[] = [];

    const noShowSince = subMinutes(now, noShowPolicy.penaltyWindowDays * 24 * 60);
    const penaltyEnd = addMinutes(now, noShowPolicy.penaltyDurationDays * 24 * 60);

    for (const res of expiredList) {
      const { swept } = await this.parkingRepo.sweepExpiredParkingReservationTx({
        reservationId: res.id,
        userId: res.userId,
        parkingSpaceId: res.parkingSpaceId,
        now,
        arriveGraceMinutes: parkingPolicy.arriveGraceMinutes,
        noShowSince,
        maxNoShowsAllowed: noShowPolicy.maxNoShowsAllowed,
        penaltyEnd,
      });

      if (swept) {
        expiredBookingCodes.push(this.resolveBookingCode(res));
        // ADDED: Emit realtime update when worker expires a parking reservation
        this.emitParkingRealtime(res.hubId, {
          action: 'expired',
          bookingCode: this.resolveBookingCode(res),
          slotId: res.parkingSpaceId,
        });
      }
    }

    return {
      sweptCount: expiredBookingCodes.length,
      expiredBookingCodes,
      timestamp: formatIsoWithOffset(now, '+07:00'),
    };
  }

  // ADDED: Shared post-transaction realtime emitter for parking mutations & expiry sweeps
  private emitParkingRealtime(hubId: string, payload: Record<string, unknown>): void {
    try {
      const bus = (globalThis as any).__EMH_EVENT_BUS__;
      if (bus && typeof bus.emit === 'function') {
        bus.emit(SOCKET_EVENTS.PARKING_UPDATED, { hubId, payload });
        bus.emit(SOCKET_EVENTS.HUB_RESOURCES_UPDATED, { hubId, payload });
      }
    } catch {
      // Best-effort realtime notification
    }
  }

  async handleBayFault(
    slotId: string,
    dto?: BayFaultReportRequestDto,
    now: Date = systemClock.now()
  ): Promise<BayFaultResolutionDto> {
    return executeBayFaultReallocation({
      slotId,
      reason: dto?.reason,
      now,
      parkingRepo: this.parkingRepo,
      chargingRepo: this.chargingRepo,
      onFleetInterrupted: (hubId, payload) => {
        try {
          const bus = (globalThis as any).__EMH_EVENT_BUS__;
          if (bus && typeof bus.emit === 'function') {
            bus.emit(SOCKET_EVENTS.CHARGING_BAY_FAULT_ALERT, { hubId, payload });
          }
        } catch {
          // Best-effort event notification
        }
      },
    });
  }
}
