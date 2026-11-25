import crypto from 'crypto';
import {
  ChargingPointStatus,
  ChargingSessionStatus,
  ParkingReservationOrigin,
  ParkingSessionStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  Role,
  SpaceAllocationType,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import {
  ChargingErrorCode,
  HubErrorCode,
  ParkingErrorCode,
  ReservationErrorCode,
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
  formatIsoWithOffset,
  getVietnamTimeParts,
  isAfter,
  isBefore,
  parseIsoInstantStrict,
  subMinutes,
  addMinutes,
  diffInMinutes,
  extractTimezoneOffset,
} from '../../core/utils/time.util.js';
import { executeBayFaultReallocation } from '../parking/bay-fault.helper.js';
import type { BayFaultResolutionDto } from '../parking/parking.dto.js';
import type { ParkingReservation, ParkingSession, ParkingSpace } from '../parking/parking.model.js';
import type { IParkingRepository } from '../parking/repository/parking.repo.js';
import {
  computeFleetQueuePriority,
  resolveActivePolicyFromList,
} from './charging-policy.service.js';
import {
  CancelChargingResponseDto,
  CancelFleetQueueResponseDto,
  ChargerOptionDto,
  ChargingAvailabilityQueryDto,
  ChargingAvailabilityResponseDto,
  ChargingFlowDisplayStatus,
  ChargingPolicyDetailDto,
  ChargingSessionDetailDto,
  ChargingSessionListItemDto,
  CreateFleetChargingRequestDto,
  FleetPlugInRequestDto,
  FleetQueueItemDto,
  FleetQueueResponseDto,
  FleetStopRequestDto,
  NearbyAlternativeDto,
  RescheduleChargingDto,
  StopChargingResponseDto,
  SubmitChargingRequestDto,
  SubmitChargingResponseDto,
  SweepChargingResponseDto,
} from './charging.dto.js';
import {
  ChargingPoint,
  ChargingReservation,
  ChargingSession,
} from './charging.model.js';
import type { IChargingPolicyRepository } from './repository/charging-policy.repo.js';
import type { IChargingRepository } from './repository/charging.repo.js';
import type { AutoChargeHookResult } from '../vehicles/vehicle.service.js';

export class ChargingService {
  constructor(
    private readonly chargingRepo: IChargingRepository,
    private readonly parkingRepo: IParkingRepository,
    private readonly policyRepo?: IChargingPolicyRepository
  ) {}

  async listAllChargers(hubId?: string): Promise<ChargingPoint[]> {
    return this.chargingRepo.listAllChargers(hubId);
  }

  private assertReservationAccess(
    reservation: ChargingReservation,
    actor?: AuthUserPayload
  ): void {
    if (!actor) return;
    if (reservation.source === 'HUB_VEHICLE') {
      if (actor.role !== Role.SYSTEM_OPERATOR && actor.role !== Role.HUB_OPERATOR) {
        throw new ForbiddenError(
          'You do not have permission to access or modify this fleet charging session',
          SystemErrorCode.FORBIDDEN
        );
      }
      this.resolveHubScope(reservation.hubId, actor);
      return;
    }
    if (
      actor.role === Role.STUDENT &&
      reservation.userId &&
      reservation.userId !== actor.id
    ) {
      throw new ForbiddenError(
        'You do not have permission to access or modify this charging session',
        SystemErrorCode.FORBIDDEN
      );
    }
  }

  private isUsableCharger(charger: ChargingPoint): boolean {
    return (
      charger.status !== ChargingPointStatus.FAULTED &&
      charger.status !== ChargingPointStatus.MAINTENANCE &&
      charger.status !== ChargingPointStatus.OFFLINE
    );
  }

  private validateChargingWindow(
    startTimeStr: string,
    endTimeStr: string,
    now: Date = new Date()
  ): { startTime: Date; endTime: Date } {
    let startTime: Date;
    let endTime: Date;
    try {
      startTime = parseIsoInstantStrict(startTimeStr, 'startTime');
      endTime = parseIsoInstantStrict(endTimeStr, 'endTime');
    } catch (err: any) {
      throw new BadRequestError(
        err?.message || 'Invalid startTime or endTime format. ISO 8601 string with timezone offset required.',
        ChargingErrorCode.CHARGING_WINDOW_INVALID
      );
    }

    if (!isBefore(startTime, endTime)) {
      throw new BadRequestError(
        'Charging endTime must be after startTime.',
        ChargingErrorCode.CHARGING_WINDOW_INVALID
      );
    }

    const durationMinutes = diffInMinutes(endTime, startTime);
    if (durationMinutes < chargingPolicy.minDurationMinutes) {
      throw new BadRequestError(
        `Charging duration must be at least ${chargingPolicy.minDurationMinutes} minutes.`,
        ChargingErrorCode.CHARGING_DURATION_TOO_SHORT
      );
    }

    const maxDurationMinutes = chargingPolicy.maxDurationHours * 60;
    if (durationMinutes > maxDurationMinutes) {
      throw new BadRequestError(
        `Charging duration cannot exceed ${chargingPolicy.maxDurationHours} hours.`,
        ChargingErrorCode.CHARGING_WINDOW_INVALID
      );
    }

    const minAllowedStart = subMinutes(now, chargingPolicy.clockToleranceSeconds / 60);
    if (isBefore(startTime, minAllowedStart)) {
      throw new BadRequestError(
        'Charging startTime cannot be in the past.',
        ChargingErrorCode.CHARGING_WINDOW_INVALID
      );
    }

    return { startTime, endTime };
  }

  private async assertUserNotBlockedByNoShow(userId: string, now: Date): Promise<void> {
    const user = await this.parkingRepo.findUserById(userId);
    if (user?.blockedUntil && isBefore(now, new Date(user.blockedUntil))) {
      throw new ForbiddenError(
        `User is temporarily blocked due to repeated no-shows until ${new Date(user.blockedUntil).toISOString()}.`,
        ParkingErrorCode.USER_RESERVATION_BLOCKED_NOSHOW
      );
    }
  }

  private async generateUniqueChargingCode(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const num = Math.floor(1000 + Math.random() * 9000);
      const code = `CHG-${num}`;
      const existing = await this.chargingRepo.findReservationByIdOrCode(code);
      if (!existing) return code;
    }
    return `CHG-${Date.now().toString().slice(-6)}`;
  }

  private async generateUniqueParkingCode(): Promise<string> {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 10; attempt++) {
      let suffix = '';
      const bytes = crypto.randomBytes(6);
      for (let i = 0; i < 6; i++) {
        suffix += chars.charAt((bytes[i] ?? 0) % chars.length);
      }
      const code = `PK-${suffix}`;
      const existing = await this.parkingRepo.findReservationByCode(code);
      if (!existing) return code;
    }
    return `PK-${Date.now().toString().slice(-6)}`;
  }

  private resolveBookingCode(reservation: ChargingReservation): string {
    return reservation.bookingCode ?? reservation.id;
  }

  private resolveFlowStatus(
    reservation: ChargingReservation,
    session: ChargingSession | null
  ): ChargingFlowDisplayStatus {
    if (session) return session.status;
    switch (reservation.status) {
      case ReservationStatus.EXPIRED:
        return 'EXPIRED';
      case ReservationStatus.CANCELLED:
        return 'CANCELLED';
      case ReservationStatus.COMPLETED:
        return ChargingSessionStatus.COMPLETED;
      case ReservationStatus.PENDING:
        return 'PENDING';
      default:
        return 'CONFIRMED';
    }
  }

  private calculateDistanceMeters(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number {
    const earthRadiusMeters = 6371e3;
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(deltaPhi / 2) ** 2 +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(earthRadiusMeters * c);
  }

  private isChargerSpacePairCompatible(
    charger: ChargingPoint,
    space: ParkingSpace | null,
    parkingStart: Date,
    now: Date,
    allowOccupiedExistingSpace?: boolean
  ): space is ParkingSpace {
    if (!this.isUsableCharger(charger)) return false;
    if (!space || space.status === ParkingSpaceStatus.MAINTENANCE) return false;
    if (
      space.allocationType !== SpaceAllocationType.PRIVATE_ONLY &&
      space.allocationType !== SpaceAllocationType.FLEXIBLE
    ) {
      return false;
    }

    if (!allowOccupiedExistingSpace) {
      const immediateWindowEnd = addMinutes(now, parkingPolicy.arriveGraceMinutes);
      if (!isAfter(parkingStart, immediateWindowEnd) && space.status === ParkingSpaceStatus.OCCUPIED) {
        return false;
      }
    }

    return true;
  }

  private async isPairFreeForWindow(
    charger: ChargingPoint,
    space: ParkingSpace | null,
    chargingStart: Date,
    chargingEnd: Date,
    parkingStart: Date,
    parkingEnd: Date,
    now: Date,
    options?: {
      excludeChargingCode?: string | undefined;
      excludeParkingCode?: string | undefined;
      allowOccupiedExistingSpace?: boolean | undefined;
    }
  ): Promise<boolean> {
    if (
      !this.isChargerSpacePairCompatible(
        charger,
        space,
        parkingStart,
        now,
        options?.allowOccupiedExistingSpace
      )
    ) {
      return false;
    }

    const [chargerConflicts, parkingConflicts] = await Promise.all([
      this.chargingRepo.findOverlappingReservationsForCharger(
        charger.id,
        chargingStart,
        chargingEnd,
        options?.excludeChargingCode
      ),
      this.chargingRepo.findOverlappingParkingForSpace(
        space.id,
        parkingStart,
        parkingEnd,
        options?.excludeParkingCode
      ),
    ]);

    return chargerConflicts.length === 0 && parkingConflicts.length === 0;
  }

  private async validateLinkedParkingReservation(
    bookingCode: string,
    hubId: string,
    actorId: string | undefined,
    actorRole: Role | undefined,
    chargingStart: Date,
    chargingEnd: Date
  ): Promise<{
    parkingRes: ParkingReservation;
    mountedCharger: ChargingPoint;
    space: ParkingSpace;
  }> {
    const parkingRes = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!parkingRes) {
      throw new NotFoundError(
        `Parking reservation with booking code '${bookingCode}' not found.`,
        ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND
      );
    }

    if (actorId && actorRole === Role.STUDENT && parkingRes.userId !== actorId) {
      throw new ForbiddenError(
        'You do not have permission to attach charging to this parking reservation.',
        SystemErrorCode.FORBIDDEN
      );
    }

    if (parkingRes.hubId !== hubId) {
      throw new BadRequestError(
        `Parking reservation '${bookingCode}' belongs to hub '${parkingRes.hubId}', not '${hubId}'.`,
        ChargingErrorCode.PARKING_HUB_MISMATCH
      );
    }

    if (
      parkingRes.cancelledAt ||
      parkingRes.status === ReservationStatus.CANCELLED ||
      parkingRes.status === ReservationStatus.COMPLETED ||
      parkingRes.status === ReservationStatus.EXPIRED
    ) {
      throw new BadRequestError(
        `Cannot attach charging to an inactive parking reservation (status: ${parkingRes.status}).`,
        ChargingErrorCode.PARKING_RESERVATION_INACTIVE
      );
    }

    const [mountedCharger, space] = await Promise.all([
      this.chargingRepo.findChargerByParkingSpaceId(parkingRes.parkingSpaceId),
      this.chargingRepo.findParkingSpaceById(parkingRes.parkingSpaceId),
    ]);

    if (!mountedCharger || !space) {
      throw new BadRequestError(
        'The parking space of this reservation does not have a charging point. Please cancel this booking and create a new reservation with charging.',
        ChargingErrorCode.PARKING_SPACE_HAS_NO_CHARGER
      );
    }

    if (!this.isUsableCharger(mountedCharger)) {
      throw new BadRequestError(
        `Charger ${mountedCharger.code} is currently unavailable (${mountedCharger.status}).`,
        ChargingErrorCode.NO_COMPATIBLE_PORT_AT_HUB
      );
    }

    const pStart = new Date(parkingRes.startTime);
    const pEnd = new Date(parkingRes.endTime);
    if (isBefore(chargingStart, pStart) || isAfter(chargingEnd, pEnd)) {
      throw new BadRequestError(
        'Charging window must lie inside the linked parking reservation window.',
        ChargingErrorCode.CHARGING_WINDOW_OUTSIDE_PARKING
      );
    }

    return { parkingRes, mountedCharger, space };
  }

  private async getFreeChargerOptionsAtHub(
    hubId: string,
    chargingStart: Date,
    chargingEnd: Date,
    parkingStart: Date,
    parkingEnd: Date,
    now: Date,
    excludeChargingCode?: string,
    excludeParkingCode?: string
  ): Promise<ChargerOptionDto[]> {
    const [chargersAtHub, hubSpaces, busyChargerIds, busySpaceIds] = await Promise.all([
      this.chargingRepo.listChargersByHub(hubId),
      this.parkingRepo.findParkingSpacesByHubId(hubId),
      this.chargingRepo.findConflictingChargerIdsForHub(
        hubId,
        chargingStart,
        chargingEnd,
        excludeChargingCode
      ),
      this.parkingRepo.findConflictingSpaceIdsForHub(
        hubId,
        parkingStart,
        parkingEnd,
        excludeParkingCode
      ),
    ]);

    const spaceById = new Map<string, ParkingSpace>(hubSpaces.map((s) => [s.id, s]));
    const options: ChargerOptionDto[] = [];

    for (let i = 0; i < chargersAtHub.length; i++) {
      const charger = chargersAtHub[i]!;
      if (!charger.parkingSpaceId) continue;
      const space = spaceById.get(charger.parkingSpaceId) ?? null;
      if (!this.isChargerSpacePairCompatible(charger, space, parkingStart, now)) {
        continue;
      }
      if (busyChargerIds.has(charger.id) || busySpaceIds.has(space.id)) {
        continue;
      }

      options.push({
        id: charger.id,
        code: charger.code,
        maxPowerKw: charger.maxPowerKw,
        port: i + 1,
        parkingSpaceId: space.id,
        slotNumber: space.slotNumber,
      });
    }

    return options;
  }

  private async resolveNextSlotReleaseStatuses(
    spaceId: string,
    now: Date
  ): Promise<{ nextParkingStatus: ParkingSpaceStatus; nextChargerStatus: ChargingPointStatus }> {
    const upcoming = await this.parkingRepo.findUpcomingConfirmedReservationsBySlotId(spaceId, now);
    const hasImmediateHold = upcoming.some((nextRes) => {
      const nextStart = new Date(nextRes.startTime);
      const nextArriveBy = addMinutes(nextStart, parkingPolicy.arriveGraceMinutes);
      return !isBefore(now, nextStart) && !isAfter(now, nextArriveBy);
    });

    return {
      nextParkingStatus: hasImmediateHold
        ? ParkingSpaceStatus.RESERVED
        : ParkingSpaceStatus.AVAILABLE,
      nextChargerStatus: hasImmediateHold
        ? ChargingPointStatus.RESERVED
        : ChargingPointStatus.AVAILABLE,
    };
  }

  async checkAvailability(
    query: ChargingAvailabilityQueryDto,
    actor?: AuthUserPayload,
    now: Date = new Date()
  ): Promise<ChargingAvailabilityResponseDto> {
    const hub = await this.chargingRepo.findHubById(query.hubId);
    if (!hub) {
      throw new NotFoundError(`Hub '${query.hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const { startTime, endTime } = this.validateChargingWindow(query.startTime, query.endTime, now);

    if (query.bookingCode) {
      const { parkingRes, mountedCharger, space } = await this.validateLinkedParkingReservation(
        query.bookingCode,
        hub.id,
        actor?.id,
        actor?.role,
        startTime,
        endTime
      );
      const existingActive = await this.chargingRepo.findActiveReservationsByParkingReservationId(
        parkingRes.id
      );
      const filteredActive = existingActive.filter(
        (r) =>
          !query.excludeBookingCode ||
          (r.bookingCode ?? r.id).toUpperCase() !== query.excludeBookingCode.toUpperCase()
      );
      if (filteredActive.length > 0) {
        return {
          isAvailable: false,
          message: `Parking reservation ${query.bookingCode} already has an active charging reservation.`,
          availablePorts: 0,
          alternatives: { otherCharger: null, nearbyHubs: [] },
        };
      }

      const chargersAtHub = await this.chargingRepo.listChargersByHub(hub.id);
      const portIndex = chargersAtHub.findIndex((c) => c.id === mountedCharger.id) + 1;
      const mountedOption: ChargerOptionDto = {
        id: mountedCharger.id,
        code: mountedCharger.code,
        maxPowerKw: mountedCharger.maxPowerKw,
        port: portIndex > 0 ? portIndex : 1,
        parkingSpaceId: space.id,
        slotNumber: space.slotNumber,
      };
      return {
        isAvailable: true,
        message: `Charger ${mountedCharger.code} (${space.slotNumber}) is ready for ${query.bookingCode}.`,
        availablePorts: 1,
        charger: mountedOption,
        availableChargers: [mountedOption],
      };
    }

    const freeOptions = await this.getFreeChargerOptionsAtHub(
      hub.id,
      startTime,
      endTime,
      startTime,
      endTime,
      now,
      query.excludeBookingCode
    );

    if (query.chargerId) {
      const targetCharger = await this.chargingRepo.findChargerById(query.chargerId);
      if (!targetCharger || targetCharger.hubId !== hub.id) {
        throw new NotFoundError(
          `Charging point '${query.chargerId}' not found at hub '${hub.name}'`,
          ChargingErrorCode.CHARGING_POINT_NOT_FOUND
        );
      }

      const matched = freeOptions.find((o) => o.id === targetCharger.id);
      if (matched) {
        return {
          isAvailable: true,
          message: `Charger ${matched.code} (${matched.slotNumber}) is available for this window.`,
          availablePorts: freeOptions.length,
          charger: matched,
          availableChargers: freeOptions,
        };
      }

      const otherCharger = freeOptions[0] ?? null;
      return {
        isAvailable: false,
        message: `Charger ${targetCharger.code} is unavailable or booked for the requested time window.`,
        availablePorts: 0,
        alternatives: {
          otherCharger,
          nearbyHubs: [],
        },
      };
    }

    const firstFree = freeOptions[0];
    if (firstFree) {
      return {
        isAvailable: true,
        message: `${freeOptions.length} charger(s) available at ${hub.name} for the selected window.`,
        availablePorts: freeOptions.length,
        charger: firstFree,
        availableChargers: freeOptions,
      };
    }

    // Search nearby hubs in parallel using hub-level set queries
    const allHubs = await this.chargingRepo.listHubs();
    const otherHubs = allHubs.filter((h) => h.id !== hub.id);
    const nearbyResults = await Promise.all(
      otherHubs.map(async (h): Promise<NearbyAlternativeDto | null> => {
        const otherFree = await this.getFreeChargerOptionsAtHub(
          h.id,
          startTime,
          endTime,
          startTime,
          endTime,
          now
        );
        if (otherFree.length === 0) return null;

        let distanceMeters: number | null = null;
        if (
          typeof hub.latitude === 'number' &&
          typeof hub.longitude === 'number' &&
          typeof h.latitude === 'number' &&
          typeof h.longitude === 'number'
        ) {
          distanceMeters = this.calculateDistanceMeters(
            hub.latitude,
            hub.longitude,
            h.latitude,
            h.longitude
          );
        }
        return {
          hubId: h.id,
          hubName: h.name,
          availablePorts: otherFree.length,
          distanceMeters,
          details: `${otherFree.length} port${otherFree.length === 1 ? '' : 's'} free${distanceMeters != null ? ` · ${distanceMeters}m` : ''}`,
        };
      })
    );
    const nearbyHubs: NearbyAlternativeDto[] = nearbyResults.filter(
      (item): item is NearbyAlternativeDto => item !== null
    );
    nearbyHubs.sort((a, b) => (a.distanceMeters ?? 999999) - (b.distanceMeters ?? 999999));

    return {
      isAvailable: false,
      message: `All charging bays at ${hub.name} are unavailable or reserved for the requested time window.`,
      availablePorts: 0,
      alternatives: {
        otherCharger: null,
        nearbyHubs: nearbyHubs.slice(0, 3),
      },
    };
  }

  async createChargingRequest(
    dto: SubmitChargingRequestDto,
    userId: string,
    now: Date = new Date()
  ): Promise<SubmitChargingResponseDto> {
    const hub = await this.chargingRepo.findHubById(dto.hubId);
    if (!hub) {
      throw new NotFoundError(`Hub '${dto.hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    await this.assertUserNotBlockedByNoShow(userId, now);

    const { startTime: chargingStart, endTime: chargingEnd } = this.validateChargingWindow(
      dto.startTime,
      dto.endTime,
      now
    );

    const timezoneOffset = dto.timezoneOffset
      ? extractTimezoneOffset(dto.timezoneOffset, '+07:00')
      : extractTimezoneOffset(dto.startTime, '+07:00');

    let parkingStart = chargingStart;
    let parkingEnd = chargingEnd;
    let origin = ParkingReservationOrigin.CHARGING_BUNDLE;
    let chosenCharger: ChargingPoint | null = null;
    let chosenSpace: ParkingSpace | null = null;
    let existingParkingRes: ParkingReservation | null = null;

    if (dto.bookingCode) {
      // Case: Re-attaching charging onto an existing DIRECT_PARKING reservation on a charger bay
      const linked = await this.validateLinkedParkingReservation(
        dto.bookingCode,
        hub.id,
        userId,
        Role.STUDENT,
        chargingStart,
        chargingEnd
      );
      existingParkingRes = linked.parkingRes;
      chosenCharger = linked.mountedCharger;
      chosenSpace = linked.space;
      parkingStart = new Date(existingParkingRes.startTime);
      parkingEnd = new Date(existingParkingRes.endTime);
      origin = existingParkingRes.origin ?? ParkingReservationOrigin.DIRECT_PARKING;

      const existingActive = await this.chargingRepo.findActiveReservationByContext({
        parkingReservationId: existingParkingRes.id,
      });
      if (existingActive) {
        throw new ConflictError(
          `An active charging request already exists for parking reservation ${dto.bookingCode}.`,
          ChargingErrorCode.ACTIVE_SESSION_EXISTS
        );
      }
    } else {
      const hasParkingWindowOverride = Boolean(dto.parkingStartTime || dto.parkingEndTime);
      if (dto.fromParkingFlow || hasParkingWindowOverride) {
        origin = ParkingReservationOrigin.DIRECT_PARKING;
      }

      if (dto.parkingStartTime && dto.parkingEndTime) {
        const validatedParking = this.validateChargingWindow(
          dto.parkingStartTime,
          dto.parkingEndTime,
          now
        );
        parkingStart = validatedParking.startTime;
        parkingEnd = validatedParking.endTime;

        if (isBefore(chargingStart, parkingStart) || isAfter(chargingEnd, parkingEnd)) {
          throw new BadRequestError(
            'Charging window [startTime, endTime] must stay inside [parkingStartTime, parkingEndTime].',
            ChargingErrorCode.CHARGING_WINDOW_OUTSIDE_PARKING
          );
        }
      }

      if (dto.chargerId) {
        const charger = await this.chargingRepo.findChargerById(dto.chargerId);
        if (!charger || charger.hubId !== hub.id) {
          throw new NotFoundError(
            `Charging point '${dto.chargerId}' not found at hub '${hub.name}'.`,
            ChargingErrorCode.CHARGING_POINT_NOT_FOUND
          );
        }
        if (!charger.parkingSpaceId) {
          throw new BadRequestError(
            `Charging point '${charger.code}' is not mounted to a valid parking space.`,
            ChargingErrorCode.NO_COMPATIBLE_PORT_AT_HUB
          );
        }
        const space = await this.chargingRepo.findParkingSpaceById(charger.parkingSpaceId);
        const free = await this.isPairFreeForWindow(
          charger,
          space,
          chargingStart,
          chargingEnd,
          parkingStart,
          parkingEnd,
          now
        );
        if (!free) {
          throw new ConflictError(
            `Charger ${charger.code} is not available for the requested time window.`,
            ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
          );
        }
        chosenCharger = charger;
        chosenSpace = space;
      } else if (dto.slotId) {
        const space = await this.parkingRepo.findParkingSpaceById(dto.slotId);
        if (!space || space.hubId !== hub.id) {
          throw new NotFoundError(
            `Parking space '${dto.slotId}' not found at hub '${hub.name}'.`,
            ParkingErrorCode.PARKING_SLOT_NOT_FOUND
          );
        }
        const charger = await this.chargingRepo.findChargerByParkingSpaceId(space.id);
        if (!charger) {
          throw new BadRequestError(
            `Parking space '${space.slotNumber}' does not have a mounted charging point.`,
            ChargingErrorCode.PARKING_SPACE_HAS_NO_CHARGER
          );
        }
        const free = await this.isPairFreeForWindow(
          charger,
          space,
          chargingStart,
          chargingEnd,
          parkingStart,
          parkingEnd,
          now
        );
        if (!free) {
          throw new ConflictError(
            `Charging bay ${space.slotNumber} (${charger.code}) is not available for the requested time window.`,
            ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
          );
        }
        chosenCharger = charger;
        chosenSpace = space;
      } else {
        const freeOptions = await this.getFreeChargerOptionsAtHub(
          hub.id,
          chargingStart,
          chargingEnd,
          parkingStart,
          parkingEnd,
          now
        );
        const first = freeOptions[0];
        if (!first) {
          throw new ConflictError(
            `All charging bays at ${hub.name} are occupied or reserved in this window.`,
            ChargingErrorCode.CHARGING_PORTS_FULL
          );
        }
        chosenCharger = await this.chargingRepo.findChargerById(first.id);
        chosenSpace = await this.parkingRepo.findParkingSpaceById(first.parkingSpaceId);
      }
    }

    if (!chosenCharger || !chosenSpace) {
      throw new ConflictError(
        `No valid charging bay available at ${hub.name}.`,
        ChargingErrorCode.NO_CHARGING_SPACE_AVAILABLE
      );
    }

    const chargersAtHub = await this.chargingRepo.listChargersByHub(hub.id);
    const portIndex = chargersAtHub.findIndex((c) => c.id === chosenCharger!.id) + 1;
    const portNumber = portIndex > 0 ? portIndex : 1;

    const chargingBookingCode = await this.generateUniqueChargingCode();
    const parkingBookingCode =
      existingParkingRes?.bookingCode ??
      existingParkingRes?.id ??
      (await this.generateUniqueParkingCode());
    const parkingReservationId = existingParkingRes?.id ?? crypto.randomUUID();

    const newParkingReservation: ParkingReservation | undefined = existingParkingRes
      ? undefined
      : {
          id: parkingReservationId,
          bookingCode: parkingBookingCode,
          userId,
          hubId: hub.id,
          parkingSpaceId: chosenSpace.id,
          vehicleCategory: dto.vehicleCategory || VehicleCategory.E_MOTORCYCLE,
          status: ReservationStatus.CONFIRMED,
          chargingRequested: true,
          origin,
          startTime: parkingStart,
          endTime: parkingEnd,
          cancelledAt: null,
          timezoneOffset,
          createdAt: now,
          updatedAt: now,
        };

    const chargingReservation: ChargingReservation = {
      id: crypto.randomUUID(),
      bookingCode: chargingBookingCode,
      userId,
      vehicleId: null,
      parkingReservationId,
      hubId: hub.id,
      chargingPointId: chosenCharger.id,
      appliedPolicyId: null,
      source: 'MY_EV',
      vehicleLabel: dto.vehicleLabel || `Your EV · space ${chosenSpace.slotNumber}`,
      port: portNumber,
      batteryStart: null,
      targetBattery: null,
      leaveBy: null,
      allocatedPowerKw: chosenCharger.maxPowerKw,
      status: ReservationStatus.CONFIRMED,
      startTime: chargingStart,
      endTime: chargingEnd,
      cancelledAt: null,
      timezoneOffset,
      createdAt: now,
      updatedAt: now,
    };

    const arriveBy = addMinutes(parkingStart, parkingPolicy.arriveGraceMinutes);
    const markHardwareReserved =
      !existingParkingRes &&
      !isAfter(parkingStart, now) &&
      !isAfter(now, arriveBy) &&
      chosenSpace.status === ParkingSpaceStatus.AVAILABLE;

    await this.chargingRepo.createBundledReservationsTx({
      parkingSpaceId: chosenSpace.id,
      chargingPointId: chosenCharger.id,
      ...(newParkingReservation ? { newParkingReservation } : {}),
      ...(existingParkingRes ? { attachToExistingParkingReservationId: existingParkingRes.id } : {}),
      chargingReservation,
      markHardwareReserved,
    });

    // ADDED: Emit realtime charging & hub resource updates after reservation commit
    this.emitChargingRealtime(hub.id, {
      action: 'created',
      sessionId: chargingBookingCode,
      chargerId: chosenCharger.id,
    });

    return {
      sessionId: chargingBookingCode,
      reservationId: chargingReservation.id,
      parkingReservationId,
      parkingBookingCode,
      origin,
      status: 'CONFIRMED',
      hubId: hub.id,
      hubName: hub.name,
      chargerId: chosenCharger.id,
      chargerCode: chosenCharger.code,
      port: portNumber,
      slotId: chosenSpace.id,
      slotNumber: chosenSpace.slotNumber,
      startTime: formatIsoWithOffset(chargingStart, timezoneOffset),
      endTime: formatIsoWithOffset(chargingEnd, timezoneOffset),
      arriveBy: formatIsoWithOffset(arriveBy, timezoneOffset),
      parkingStartTime: formatIsoWithOffset(parkingStart, timezoneOffset),
      parkingEndTime: formatIsoWithOffset(parkingEnd, timezoneOffset),
    };
  }

  private async expireChargingReservation(
    reservation: ChargingReservation,
    linkedParking: ParkingReservation | null,
    now: Date
  ): Promise<ChargingReservation> {
    const charger = await this.chargingRepo.findChargerById(reservation.chargingPointId);
    const spaceId = linkedParking?.parkingSpaceId ?? charger?.parkingSpaceId ?? null;
    const parkingSession = linkedParking
      ? await this.parkingRepo.findSessionByReservationId(linkedParking.id)
      : null;

    const isDirectParked =
      linkedParking?.origin !== ParkingReservationOrigin.CHARGING_BUNDLE &&
      (parkingSession?.status === ParkingSessionStatus.PARKED ||
        linkedParking?.status === ReservationStatus.CHECKED_IN);

    const cancelOrExpireParkingToo = Boolean(
      linkedParking &&
        linkedParking.origin === ParkingReservationOrigin.CHARGING_BUNDLE &&
        !parkingSession &&
        linkedParking.status === ReservationStatus.CONFIRMED
    );

    let nextParkingStatus = ParkingSpaceStatus.AVAILABLE;
    let nextChargerStatus = ChargingPointStatus.AVAILABLE;

    if (isDirectParked) {
      nextParkingStatus = ParkingSpaceStatus.OCCUPIED;
      nextChargerStatus = ChargingPointStatus.OCCUPIED;
    } else if (spaceId) {
      const released = await this.resolveNextSlotReleaseStatuses(spaceId, now);
      nextParkingStatus = released.nextParkingStatus;
      nextChargerStatus = released.nextChargerStatus;
    }

    await this.chargingRepo.cancelOrExpireChargingTx({
      chargingReservationId: reservation.id,
      chargingPointId: reservation.chargingPointId,
      targetStatus: ReservationStatus.EXPIRED,
      ...(linkedParking ? { parkingReservationId: linkedParking.id } : {}),
      parkingSpaceId: spaceId,
      cancelOrExpireParkingToo,
      nextParkingStatus,
      nextChargerStatus,
    });

    const refreshed = await this.chargingRepo.findReservationByIdOrCode(reservation.id);
    return refreshed ?? { ...reservation, status: ReservationStatus.EXPIRED };
  }

  async getSessionDetail(
    idOrCode: string,
    actor?: AuthUserPayload,
    now: Date = new Date()
  ): Promise<ChargingSessionDetailDto> {
    let reservation = await this.chargingRepo.findReservationByIdOrCode(idOrCode);
    if (!reservation) {
      throw new NotFoundError(
        `Charging session '${idOrCode}' not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    this.assertReservationAccess(reservation, actor);

    let session = await this.chargingRepo.findSessionByReservationId(reservation.id);
    let linkedParking = reservation.parkingReservationId
      ? await this.parkingRepo.findReservationById(reservation.parkingReservationId)
      : null;

    // Lazy no-show expiration based on chargingStart + portHoldMinutes (only for MY_EV CONFIRMED)
    const chargingStart = new Date(reservation.startTime);
    const holdDeadline = addMinutes(chargingStart, chargingPolicy.portHoldMinutes);
    if (
      !session &&
      reservation.status === ReservationStatus.CONFIRMED &&
      reservation.source === 'MY_EV' &&
      isAfter(now, holdDeadline)
    ) {
      reservation = await this.expireChargingReservation(reservation, linkedParking, now);
      if (linkedParking) linkedParking = await this.parkingRepo.findReservationById(linkedParking.id);
    }

    const [hub, charger, parkingSession] = await Promise.all([
      this.chargingRepo.findHubById(reservation.hubId),
      this.chargingRepo.findChargerById(reservation.chargingPointId),
      linkedParking ? this.parkingRepo.findSessionByReservationId(linkedParking.id) : null,
    ]);
    const slotId = linkedParking?.parkingSpaceId ?? charger?.parkingSpaceId ?? null;
    const space = slotId ? await this.parkingRepo.findParkingSpaceById(slotId) : null;

    const currentStatus = this.resolveFlowStatus(reservation, session);
    const offset = reservation.timezoneOffset || '+07:00';
    const isMyEv = reservation.source === 'MY_EV';

    let noteTone: 'success' | 'neutral' | 'danger' = 'neutral';
    let noteTitle = '';
    let noteDesc = '';

    switch (currentStatus) {
      case 'CONFIRMED':
        noteTone = 'success';
        noteTitle = 'Charging reservation confirmed';
        noteDesc = `Plug in within ${chargingPolicy.portHoldMinutes} minutes of start time at Charger ${charger?.code ?? reservation.chargingPointId} (Space ${space?.slotNumber ?? 'EV'}).`;
        break;
      case 'PENDING':
        noteTone = 'neutral';
        noteTitle = 'Queued for charging';
        noteDesc = 'Waiting for hub operator assignment under smart charging policy.';
        break;
      case ChargingSessionStatus.CHARGING:
        noteTone = 'neutral';
        noteTitle = 'Charging in progress';
        noteDesc = 'Keep the vehicle connected until you finish or stop charging.';
        break;
      case ChargingSessionStatus.COMPLETED:
        noteTone = 'success';
        noteTitle = 'Charging completed';
        noteDesc = `Energy delivered: ${session?.totalEnergyKwh ?? 0} kWh.`;
        break;
      case 'EXPIRED':
        noteTone = 'danger';
        noteTitle = 'Charging hold expired';
        noteDesc = 'The arrival window expired without plug-in and resources were released.';
        break;
      case 'CANCELLED':
        noteTone = 'neutral';
        noteTitle = 'Charging cancelled';
        noteDesc = 'This charging reservation has been cancelled.';
        break;
    }

    return {
      id: this.resolveBookingCode(reservation),
      reservationId: reservation.id,
      parkingReservationId: linkedParking?.id ?? reservation.parkingReservationId ?? null,
      parkingBookingCode: linkedParking?.bookingCode ?? null,
      linkedParking: linkedParking ? {
        status: linkedParking.status,
        vehicleCategory: linkedParking.vehicleCategory,
        checkedIn: Boolean(parkingSession?.checkInAt),
        checkedOut: Boolean(parkingSession?.checkOutAt),
      } : null,
      origin: linkedParking?.origin,
      chargingSessionId: session?.id ?? null,
      status: currentStatus,
      source: reservation.source ?? 'MY_EV',
      hubId: reservation.hubId,
      hubName: hub?.name ?? reservation.hubId,
      chargerId: reservation.chargingPointId,
      chargerCode: charger?.code ?? reservation.chargingPointId,
      port: reservation.port ?? null,
      slotId,
      slotNumber: space?.slotNumber ?? null,
      vehicleLabel: reservation.vehicleLabel ?? 'Your EV',
      battery: isMyEv
        ? null
        : {
            current: session?.currentBattery ?? reservation.batteryStart ?? null,
            start: reservation.batteryStart ?? null,
            target: reservation.targetBattery ?? chargingPolicy.targetBattery,
            statusText: `Target ${reservation.targetBattery ?? chargingPolicy.targetBattery}%`,
          },
      schedule: {
        startTime: formatIsoWithOffset(new Date(reservation.startTime), offset),
        endTime: formatIsoWithOffset(new Date(reservation.endTime), offset),
        holdUntil: formatIsoWithOffset(holdDeadline, offset),
        ...(session?.startedAt
          ? { startedAt: formatIsoWithOffset(new Date(session.startedAt), offset) }
          : {}),
        ...(session?.endedAt
          ? { endedAt: formatIsoWithOffset(new Date(session.endedAt), offset) }
          : {}),
        ...(linkedParking
          ? {
              parkingStartTime: formatIsoWithOffset(new Date(linkedParking.startTime), offset),
              parkingEndTime: formatIsoWithOffset(new Date(linkedParking.endTime), offset),
            }
          : {}),
      },
      noteCard: {
        tone: noteTone,
        title: noteTitle,
        description: noteDesc,
      },
      totalEnergyKwh: session?.totalEnergyKwh ?? null,
    };
  }

  async plugInSession(
    idOrCode: string,
    actor?: AuthUserPayload,
    now: Date = new Date()
  ): Promise<ChargingSessionDetailDto> {
    const reservation = await this.chargingRepo.findReservationByIdOrCode(idOrCode);
    if (!reservation) {
      throw new NotFoundError(
        `Charging session '${idOrCode}' not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    this.assertReservationAccess(reservation, actor);

    if (reservation.source === 'HUB_VEHICLE') {
      return this.plugInFleetSession(idOrCode, undefined, actor, now);
    }

    const existingSession = await this.chargingRepo.findSessionByReservationId(reservation.id);
    if (existingSession || reservation.status !== ReservationStatus.CONFIRMED) {
      const display = this.resolveFlowStatus(reservation, existingSession);
      throw new BadRequestError(
        `Session cannot be plugged in from its current status: ${display}`,
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    const linkedParking = reservation.parkingReservationId
      ? await this.parkingRepo.findReservationById(reservation.parkingReservationId)
      : null;

    if (
      linkedParking &&
      (linkedParking.cancelledAt ||
        linkedParking.status === ReservationStatus.CANCELLED ||
        linkedParking.status === ReservationStatus.COMPLETED ||
        linkedParking.status === ReservationStatus.EXPIRED)
    ) {
      throw new BadRequestError(
        `Linked parking reservation is inactive (${linkedParking.status}).`,
        ChargingErrorCode.PARKING_RESERVATION_INACTIVE
      );
    }

    const chargingStart = new Date(reservation.startTime);
    const minPlugInTime = subMinutes(chargingStart, chargingPolicy.clockToleranceSeconds / 60);
    if (isBefore(now, minPlugInTime)) {
      throw new BadRequestError(
        'Cannot plug in before the scheduled charging startTime.',
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    if (linkedParking && linkedParking.status === ReservationStatus.CONFIRMED) {
      const parkingGraceDeadline = addMinutes(
        new Date(linkedParking.startTime),
        parkingPolicy.arriveGraceMinutes
      );
      if (isAfter(now, parkingGraceDeadline)) {
        await this.expireChargingReservation(reservation, linkedParking, now);
        throw new BadRequestError(
          `Arrival hold period (${parkingPolicy.arriveGraceMinutes} minutes) for the parking bay has expired.`,
          ChargingErrorCode.PORT_HOLD_EXPIRED
        );
      }
    }

    const holdDeadline = addMinutes(chargingStart, chargingPolicy.portHoldMinutes);
    if (isAfter(now, holdDeadline)) {
      await this.expireChargingReservation(reservation, linkedParking, now);
      throw new BadRequestError(
        `Charging hold period (${chargingPolicy.portHoldMinutes} minutes) has expired.`,
        ChargingErrorCode.PORT_HOLD_EXPIRED
      );
    }

    const charger = await this.chargingRepo.findChargerById(reservation.chargingPointId);
    const spaceId = linkedParking?.parkingSpaceId ?? charger?.parkingSpaceId ?? null;

    let autoCheckInParkingId: string | null = null;
    let newParkingSession: ParkingSession | null = null;
    if (linkedParking && linkedParking.status === ReservationStatus.CONFIRMED) {
      const parkingSessionExisting = await this.parkingRepo.findSessionByReservationId(
        linkedParking.id
      );
      if (!parkingSessionExisting) {
        autoCheckInParkingId = linkedParking.id;
        newParkingSession = {
          id: crypto.randomUUID(),
          parkingReservationId: linkedParking.id,
          checkInAt: now,
          checkOutAt: null,
          status: ParkingSessionStatus.PARKED,
          createdAt: now,
          updatedAt: now,
        };
      }
    }

    const newChargingSession: ChargingSession = {
      id: crypto.randomUUID(),
      chargingReservationId: reservation.id,
      startedAt: now,
      endedAt: null,
      currentBattery: reservation.source === 'MY_EV' ? null : (reservation.batteryStart ?? 0),
      finalBattery: null,
      totalEnergyKwh: 0,
      status: ChargingSessionStatus.CHARGING,
      createdAt: now,
      updatedAt: now,
    };

    await this.chargingRepo.plugInCombinedTx({
      chargingReservationId: reservation.id,
      chargingPointId: reservation.chargingPointId,
      parkingSpaceId: spaceId,
      autoCheckInParkingReservationId: autoCheckInParkingId,
      newParkingSession,
      newChargingSession,
    });

    // ADDED: Emit realtime charging & hub resource updates after plug-in commit
    this.emitChargingRealtime(reservation.hubId, {
      action: 'plugged_in',
      sessionId: this.resolveBookingCode(reservation),
      chargerId: reservation.chargingPointId,
    });

    return this.getSessionDetail(this.resolveBookingCode(reservation), actor, now);
  }

  async stopCharging(
    idOrCode: string,
    actor?: AuthUserPayload,
    now: Date = new Date()
  ): Promise<StopChargingResponseDto> {
    const reservation = await this.chargingRepo.findReservationByIdOrCode(idOrCode);
    if (!reservation) {
      throw new NotFoundError(
        `Charging session '${idOrCode}' not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    this.assertReservationAccess(reservation, actor);

    if (reservation.source === 'HUB_VEHICLE') {
      return this.stopFleetSession(idOrCode, undefined, actor, now);
    }

    const session = await this.chargingRepo.findSessionByReservationId(reservation.id);
    if (!session || session.status !== ChargingSessionStatus.CHARGING) {
      throw new BadRequestError(
        'Cannot stop session that is not actively charging.',
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    const startedMs = new Date(session.startedAt).getTime();
    const elapsedMs = Math.max(0, now.getTime() - startedMs);
    const chargedDurationMinutes = Math.max(1, Math.round(elapsedMs / 60_000));
    const powerKw = reservation.allocatedPowerKw || 7.0;
    const totalEnergyKwh = Number(((chargedDurationMinutes / 60) * powerKw).toFixed(2));

    let finalBattery: number | null = null;
    if (reservation.source !== 'MY_EV' && reservation.batteryStart != null) {
      const target = reservation.targetBattery ?? chargingPolicy.targetBattery;
      const percentGained = Math.floor(
        elapsedMs / (chargingPolicy.simulatedSecondsPerPercent * 1000)
      );
      finalBattery = Math.min(target, reservation.batteryStart + percentGained);
    }

    const [charger, linkedParking] = await Promise.all([
      this.chargingRepo.findChargerById(reservation.chargingPointId),
      reservation.parkingReservationId
        ? this.parkingRepo.findReservationById(reservation.parkingReservationId)
        : Promise.resolve(null),
    ]);
    const parkingSession = linkedParking
      ? await this.parkingRepo.findSessionByReservationId(linkedParking.id)
      : null;

    const spaceId = linkedParking?.parkingSpaceId ?? charger?.parkingSpaceId ?? null;
    const origin = linkedParking?.origin ?? ParkingReservationOrigin.DIRECT_PARKING;
    const closeParkingToo = Boolean(
      linkedParking && linkedParking.origin === ParkingReservationOrigin.CHARGING_BUNDLE
    );

    let nextParkingStatus = ParkingSpaceStatus.OCCUPIED;
    let nextChargerStatus = ChargingPointStatus.OCCUPIED;

    if (closeParkingToo || !linkedParking) {
      if (spaceId) {
        const released = await this.resolveNextSlotReleaseStatuses(spaceId, now);
        nextParkingStatus = released.nextParkingStatus;
        nextChargerStatus = released.nextChargerStatus;
      } else {
        nextParkingStatus = ParkingSpaceStatus.AVAILABLE;
        nextChargerStatus = ChargingPointStatus.AVAILABLE;
      }
    } else {
      // Use Case B (DIRECT_PARKING): Vehicle stays PARKED on the bay until endParking()
      nextParkingStatus = ParkingSpaceStatus.OCCUPIED;
      nextChargerStatus = ChargingPointStatus.OCCUPIED;
    }

    await this.chargingRepo.stopCombinedTx({
      chargingReservationId: reservation.id,
      chargingSessionId: session.id,
      chargingPointId: reservation.chargingPointId,
      parkingSpaceId: spaceId,
      parkingReservationId: linkedParking?.id ?? null,
      parkingSessionId: parkingSession?.id ?? null,
      closeParkingToo,
      nextParkingStatus,
      nextChargerStatus,
      endedAt: now,
      finalBattery,
      totalEnergyKwh,
    });

    // ADDED: Emit realtime charging & hub resource updates after stop commit
    this.emitChargingRealtime(reservation.hubId, {
      action: 'stopped',
      sessionId: this.resolveBookingCode(reservation),
      chargerId: reservation.chargingPointId,
    });

    const offset = reservation.timezoneOffset || '+07:00';

    return {
      sessionId: this.resolveBookingCode(reservation),
      status: 'COMPLETED',
      origin,
      parkingReleased: closeParkingToo || !linkedParking,
      finalBattery,
      chargedDurationMinutes,
      totalEnergyKwh,
      endedAt: formatIsoWithOffset(now, offset),
    };
  }

  async cancelSession(
    idOrCode: string,
    actor?: AuthUserPayload,
    now: Date = new Date()
  ): Promise<CancelChargingResponseDto> {
    const reservation = await this.chargingRepo.findReservationByIdOrCode(idOrCode);
    if (!reservation) {
      throw new NotFoundError(
        `Charging session '${idOrCode}' not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    this.assertReservationAccess(reservation, actor);

    const existingSession = await this.chargingRepo.findSessionByReservationId(reservation.id);
    if (existingSession || reservation.status !== ReservationStatus.CONFIRMED) {
      throw new BadRequestError(
        'Only confirmed holding requests can be cancelled. Use stop charging if already charging.',
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    const [charger, linkedParking] = await Promise.all([
      this.chargingRepo.findChargerById(reservation.chargingPointId),
      reservation.parkingReservationId
        ? this.parkingRepo.findReservationById(reservation.parkingReservationId)
        : Promise.resolve(null),
    ]);
    const parkingSession = linkedParking
      ? await this.parkingRepo.findSessionByReservationId(linkedParking.id)
      : null;

    const spaceId = linkedParking?.parkingSpaceId ?? charger?.parkingSpaceId ?? null;
    const origin = linkedParking?.origin ?? ParkingReservationOrigin.DIRECT_PARKING;
    const cancelParkingToo = Boolean(
      linkedParking && linkedParking.origin === ParkingReservationOrigin.CHARGING_BUNDLE
    );

    let nextParkingStatus = ParkingSpaceStatus.AVAILABLE;
    let nextChargerStatus = ChargingPointStatus.AVAILABLE;

    if (cancelParkingToo || !linkedParking) {
      if (spaceId) {
        const released = await this.resolveNextSlotReleaseStatuses(spaceId, now);
        nextParkingStatus = released.nextParkingStatus;
        nextChargerStatus = released.nextChargerStatus;
      }
    } else {
      // Use Case B (DIRECT_PARKING): keep ParkingReservation alive
      const isParked =
        parkingSession?.status === ParkingSessionStatus.PARKED ||
        linkedParking.status === ReservationStatus.CHECKED_IN;
      if (isParked) {
        nextParkingStatus = ParkingSpaceStatus.OCCUPIED;
        nextChargerStatus = ChargingPointStatus.OCCUPIED;
      } else {
        const space = spaceId ? await this.parkingRepo.findParkingSpaceById(spaceId) : null;
        if (space?.status === ParkingSpaceStatus.RESERVED) {
          nextParkingStatus = ParkingSpaceStatus.RESERVED;
          nextChargerStatus = ChargingPointStatus.RESERVED;
        } else {
          nextParkingStatus = ParkingSpaceStatus.AVAILABLE;
          nextChargerStatus = ChargingPointStatus.AVAILABLE;
        }
      }
    }

    await this.chargingRepo.cancelOrExpireChargingTx({
      chargingReservationId: reservation.id,
      chargingPointId: reservation.chargingPointId,
      targetStatus: ReservationStatus.CANCELLED,
      cancelledAt: now,
      parkingReservationId: linkedParking?.id ?? null,
      parkingSpaceId: spaceId,
      cancelOrExpireParkingToo: cancelParkingToo,
      nextParkingStatus,
      nextChargerStatus,
    });

    // ADDED: Emit realtime charging & hub resource updates after cancel commit
    this.emitChargingRealtime(reservation.hubId, {
      action: 'cancelled',
      sessionId: this.resolveBookingCode(reservation),
      chargerId: reservation.chargingPointId,
    });

    const offset = reservation.timezoneOffset || '+07:00';

    return {
      sessionId: this.resolveBookingCode(reservation),
      status: 'CANCELLED',
      origin,
      parkingCancelled: cancelParkingToo,
      cancelledAt: formatIsoWithOffset(now, offset),
      message: cancelParkingToo
        ? 'Charging bundle cancelled: both charging and companion parking reservations released.'
        : 'Charging request cancelled. Your underlying parking reservation remains active.',
    };
  }

  /**
   * Reschedule a CONFIRMED MY_EV charging reservation (1.A.2).
   * - Use Case B (DIRECT_PARKING): new charging window must stay within parent parking window.
   *   If already CHECKED_IN at bay X, keeps the same charger/bay; otherwise allows switching bay across the hub.
   * - Use Case A (CHARGING_BUNDLE): moves both Charging and companion Parking windows across whole hub,
   *   prioritizing current charger/bay.
   */
  async rescheduleSession(
    idOrCode: string,
    dto: RescheduleChargingDto,
    actor?: AuthUserPayload,
    now: Date = new Date()
  ): Promise<ChargingSessionDetailDto> {
    const reservation = await this.chargingRepo.findReservationByIdOrCode(idOrCode);
    if (!reservation) {
      throw new NotFoundError(
        `Charging session '${idOrCode}' not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    this.assertReservationAccess(reservation, actor);

    const existingSession = await this.chargingRepo.findSessionByReservationId(reservation.id);
    if (
      reservation.source !== 'MY_EV' ||
      existingSession ||
      reservation.status !== ReservationStatus.CONFIRMED
    ) {
      throw new BadRequestError(
        'Only confirmed private EV charging requests before plug-in can be rescheduled.',
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    const { startTime: newChStart, endTime: newChEnd } = this.validateChargingWindow(
      dto.startTime,
      dto.endTime,
      now
    );
    const timezoneOffset = dto.startTime
      ? extractTimezoneOffset(dto.startTime, reservation.timezoneOffset || '+07:00')
      : reservation.timezoneOffset || '+07:00';

    const linkedParking = reservation.parkingReservationId
      ? await this.parkingRepo.findReservationById(reservation.parkingReservationId)
      : null;

    if (
      linkedParking &&
      (linkedParking.cancelledAt ||
        linkedParking.status === ReservationStatus.CANCELLED ||
        linkedParking.status === ReservationStatus.COMPLETED ||
        linkedParking.status === ReservationStatus.EXPIRED)
    ) {
      throw new BadRequestError(
        `Linked parking reservation is inactive (${linkedParking.status}).`,
        ChargingErrorCode.PARKING_RESERVATION_INACTIVE
      );
    }

    const origin = linkedParking?.origin ?? ParkingReservationOrigin.CHARGING_BUNDLE;
    const isDirectParking = Boolean(linkedParking && origin === ParkingReservationOrigin.DIRECT_PARKING);
    const isAlreadyParked = Boolean(
      linkedParking && linkedParking.status === ReservationStatus.CHECKED_IN
    );

    const newPkStart = isDirectParking && linkedParking
      ? new Date(linkedParking.startTime)
      : newChStart;
    const newPkEnd = isDirectParking && linkedParking
      ? new Date(linkedParking.endTime)
      : newChEnd;

    if (isDirectParking && (isBefore(newChStart, newPkStart) || isAfter(newChEnd, newPkEnd))) {
      throw new BadRequestError(
        'Charging schedule [startTime, endTime] must stay inside the linked parking window.',
        ChargingErrorCode.CHARGING_WINDOW_OUTSIDE_PARKING
      );
    }

    const oldCharger = await this.chargingRepo.findChargerById(reservation.chargingPointId);
    const oldSpaceId = linkedParking?.parkingSpaceId ?? oldCharger?.parkingSpaceId ?? null;
    const oldSpace = oldSpaceId ? await this.parkingRepo.findParkingSpaceById(oldSpaceId) : null;

    const chargingCode = this.resolveBookingCode(reservation);
    const parkingCode = linkedParking ? linkedParking.bookingCode ?? linkedParking.id : undefined;

    if (
      isAlreadyParked &&
      dto.chargerId &&
      oldCharger &&
      dto.chargerId !== oldCharger.id &&
      dto.chargerId !== oldCharger.code
    ) {
      throw new ConflictError(
        `Vehicle is already parked at ${oldSpace?.slotNumber ?? 'assigned bay'}; cannot switch charging point.`,
        ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
      );
    }

    const candidates: Array<{ charger: ChargingPoint; space: ParkingSpace | null }> = [];
    if (isAlreadyParked && oldCharger) {
      candidates.push({ charger: oldCharger, space: oldSpace });
    } else {
      if (dto.chargerId) {
        const pref = await this.chargingRepo.findChargerById(dto.chargerId);
        if (!pref || pref.hubId !== reservation.hubId) {
          throw new NotFoundError(
            `Charging point '${dto.chargerId}' not found at hub`,
            ChargingErrorCode.CHARGING_POINT_NOT_FOUND
          );
        }
        const prefSpace = pref.parkingSpaceId
          ? await this.chargingRepo.findParkingSpaceById(pref.parkingSpaceId)
          : null;
        candidates.push({ charger: pref, space: prefSpace });
      }
      if (oldCharger && !candidates.some((c) => c.charger.id === oldCharger.id)) {
        candidates.push({ charger: oldCharger, space: oldSpace });
      }
      const allChargers = await this.chargingRepo.listChargersByHub(reservation.hubId);
      for (const ch of allChargers) {
        if (candidates.some((c) => c.charger.id === ch.id)) continue;
        const sp = ch.parkingSpaceId
          ? await this.chargingRepo.findParkingSpaceById(ch.parkingSpaceId)
          : null;
        candidates.push({ charger: ch, space: sp });
      }
    }

    let chosenPair: { charger: ChargingPoint; space: ParkingSpace } | null = null;
    for (const pair of candidates) {
      if (!pair.space) continue;
      if (linkedParking && pair.space.allowedVehicleType !== linkedParking.vehicleCategory &&
        pair.space.id !== oldSpace?.id) continue;
      const ok = await this.isPairFreeForWindow(
        pair.charger,
        pair.space,
        newChStart,
        newChEnd,
        newPkStart,
        newPkEnd,
        now,
        {
          excludeChargingCode: chargingCode,
          excludeParkingCode: parkingCode,
          allowOccupiedExistingSpace: isAlreadyParked && pair.space.id === oldSpace?.id,
        }
      );
      if (ok) {
        chosenPair = { charger: pair.charger, space: pair.space };
        break;
      }
    }

    if (!chosenPair) {
      throw new ConflictError(
        'No operational charging bay is available for the requested schedule.',
        ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
      );
    }

    const chargersAtHub = await this.chargingRepo.listChargersByHub(reservation.hubId);
    const portIndex = chargersAtHub.findIndex((c) => c.id === chosenPair!.charger.id) + 1;
    const newPort = portIndex > 0 ? portIndex : reservation.port ?? 1;

    if (linkedParking) {
      const bayChanged = chosenPair.space.id !== oldSpace?.id;
      const arriveBy = addMinutes(newPkStart, parkingPolicy.arriveGraceMinutes);
      const entersImmediateHold = !isAfter(newPkStart, now) && !isAfter(now, arriveBy);

      let oldHardwareRelease:
        | {
            parkingSpaceId: string;
            nextParkingStatus: ParkingSpaceStatus;
            chargingPointId?: string | undefined;
            nextChargerStatus?: ChargingPointStatus | undefined;
          }
        | undefined;
      if (
        !isAlreadyParked &&
        oldSpace &&
        oldCharger &&
        oldSpace.status === ParkingSpaceStatus.RESERVED &&
        (bayChanged || !entersImmediateHold)
      ) {
        const released = await this.resolveNextSlotReleaseStatuses(oldSpace.id, now);
        oldHardwareRelease = {
          parkingSpaceId: oldSpace.id,
          nextParkingStatus: released.nextParkingStatus,
          chargingPointId: oldCharger.id,
          nextChargerStatus: released.nextChargerStatus,
        };
      }

      const newHardwareReserve =
        !isAlreadyParked &&
        entersImmediateHold &&
        chosenPair.space.status === ParkingSpaceStatus.AVAILABLE
          ? {
              parkingSpaceId: chosenPair.space.id,
              chargingPointId: chosenPair.charger.id,
            }
          : undefined;

      await this.chargingRepo.rescheduleCombinedTx({
        parkingReservationId: linkedParking.id,
        parkingUpdates: {
          parkingSpaceId: chosenPair.space.id,
          startTime: newPkStart,
          endTime: newPkEnd,
          timezoneOffset,
        },
        chargingReservationId: reservation.id,
        chargingUpdates: {
          chargingPointId: chosenPair.charger.id,
          port: newPort,
          allocatedPowerKw: chosenPair.charger.maxPowerKw,
          startTime: newChStart,
          endTime: newChEnd,
          timezoneOffset,
        },
        ...(oldHardwareRelease ? { oldHardwareRelease } : {}),
        ...(newHardwareReserve ? { newHardwareReserve } : {}),
      });
    } else {
      await this.chargingRepo.updateReservation(reservation.id, {
        chargingPointId: chosenPair.charger.id,
        port: newPort,
        allocatedPowerKw: chosenPair.charger.maxPowerKw,
        startTime: newChStart,
        endTime: newChEnd,
        timezoneOffset,
      });
    }

    return this.getSessionDetail(chargingCode, actor, now);
  }

  /**
   * Handle fault reported directly against a ChargingPoint (1.A.5), synchronizing 1-1 mounted bay fault
   * reallocation cleanly without circular service dependencies.
   */
  async handleChargerFault(
    chargerId: string,
    reason?: string,
    now: Date = new Date()
  ): Promise<BayFaultResolutionDto> {
    return executeBayFaultReallocation({
      chargerId,
      reason,
      now,
      parkingRepo: this.parkingRepo,
      chargingRepo: this.chargingRepo,
      onFleetInterrupted: (hubId, payload) => {
        this.emitFleetQueueEvent(hubId, SOCKET_EVENTS.CHARGING_BAY_FAULT_ALERT, payload);
      },
    });
  }

  async sweepChargingSessions(
    now: Date = new Date()
  ): Promise<SweepChargingResponseDto> {
    const holdCutoff = subMinutes(now, chargingPolicy.portHoldMinutes);
    const [expiredMyEvHolds, activeFleetRecords] = await Promise.all([
      this.chargingRepo.findExpiredMyEvHolds(holdCutoff),
      this.chargingRepo.findActiveFleetChargingWithDetails(),
    ]);

    let expiredHoldCount = 0;
    let autoCompletedCount = 0;
    const releasedChargerIds: string[] = [];

    for (const { reservation, linkedParking } of expiredMyEvHolds) {
      const holdDeadline = addMinutes(
        new Date(reservation.startTime),
        chargingPolicy.portHoldMinutes
      );
      if (!isAfter(now, holdDeadline)) continue;

      await this.expireChargingReservation(reservation, linkedParking, now);
      releasedChargerIds.push(reservation.chargingPointId);
      expiredHoldCount++;
      // ADDED: Emit realtime update when worker expires a charging hold
      this.emitChargingRealtime(reservation.hubId, {
        action: 'expired',
        sessionId: this.resolveBookingCode(reservation),
        chargerId: reservation.chargingPointId,
      });

      if (linkedParking?.origin === ParkingReservationOrigin.CHARGING_BUNDLE && reservation.userId) {
        const windowDays = noShowPolicy.penaltyWindowDays;
        const since = subMinutes(now, windowDays * 24 * 60);
        const { count } = await this.parkingRepo.getUserNoShowInfo(reservation.userId, since);
        if (count >= noShowPolicy.maxNoShowsAllowed) {
          const penaltyEnd = addMinutes(now, noShowPolicy.penaltyDurationDays * 24 * 60);
          await this.parkingRepo.updateUserBlockedUntil(reservation.userId, penaltyEnd);
        }
      }
    }

    for (const { reservation, session, charger, space, vehicle } of activeFleetRecords) {
      if (!session || session.status !== ChargingSessionStatus.CHARGING) continue;

      const startSoc = reservation.batteryStart ?? 0;
      const targetSoc = reservation.targetBattery ?? chargingPolicy.targetBattery;
      const elapsedMs = Math.max(0, now.getTime() - new Date(session.startedAt).getTime());
      const gained = Math.floor(elapsedMs / (chargingPolicy.simulatedSecondsPerPercent * 1000));
      const updatedSoc = Math.min(targetSoc, startSoc + gained);

      if (updatedSoc >= targetSoc && reservation.vehicleId) {
        // 1.B.2: Auto-complete charging at targetBattery while keeping ParkingSpace & ChargingPoint OCCUPIED
        const spaceId = charger?.parkingSpaceId ?? space?.id ?? null;
        const chargedMinutes = Math.max(1, Math.round(elapsedMs / 60_000));
        const powerKw = reservation.allocatedPowerKw || charger?.maxPowerKw || 7.0;
        const totalEnergyKwh = Number(((chargedMinutes / 60) * powerKw).toFixed(2));

        await this.chargingRepo.stopFleetTx({
          chargingReservationId: reservation.id,
          chargingSessionId: session.id,
          chargingPointId: reservation.chargingPointId,
          parkingSpaceId: spaceId,
          vehicleId: reservation.vehicleId,
          endedAt: now,
          finalBattery: targetSoc,
          totalEnergyKwh,
          nextVehicleStatus: VehicleStatus.AVAILABLE,
          nextVehicleParkingSpaceId: spaceId,
          nextParkingStatus: ParkingSpaceStatus.OCCUPIED,
          nextChargerStatus: ChargingPointStatus.OCCUPIED,
        });

        autoCompletedCount++;
        releasedChargerIds.push(reservation.chargingPointId);

        const code = this.resolveBookingCode(reservation);
        const completedPayload = {
          sessionId: code,
          reservationId: reservation.id,
          vehicleId: reservation.vehicleId,
          vehicleCode: vehicle?.code ?? reservation.vehicleLabel ?? reservation.vehicleId,
          hubId: reservation.hubId,
          chargerId: reservation.chargingPointId,
          chargerCode: charger?.code ?? reservation.chargingPointId,
          slotId: spaceId,
          slotNumber: space?.slotNumber ?? null,
          status: 'COMPLETED',
          finalBattery: targetSoc,
          parkingSpaceStatus: ParkingSpaceStatus.OCCUPIED,
          chargingPointStatus: ChargingPointStatus.OCCUPIED,
          message: `Fleet vehicle ${vehicle?.code ?? ''} reached ${targetSoc}% at ${charger?.code ?? reservation.chargingPointId} (${space?.slotNumber ?? 'bay'}); bay remains OCCUPIED until dispatched or moved.`,
        };

        this.emitFleetQueueEvent(
          reservation.hubId,
          SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED,
          completedPayload
        );
        this.emitFleetQueueEvent(
          reservation.hubId,
          SOCKET_EVENTS.CHARGING_FLEET_COMPLETED,
          completedPayload
        );
      } else if (session.currentBattery !== updatedSoc) {
        await this.chargingRepo.updateSession(session.id, { currentBattery: updatedSoc });
      }
    }

    return {
      expiredHoldCount,
      autoCompletedCount,
      releasedChargerIds,
    };
  }

  private async fetchAndMapSessions(
    actor?: AuthUserPayload,
    userId?: string,
    hubId?: string,
    statusFilter?: string,
    page?: number,
    limit?: number
  ): Promise<{ items: ChargingSessionListItemDto[]; total: number }> {
    const effectiveUserId = actor?.role === Role.STUDENT ? actor.id : userId;

    const { items: reservations, total } = await this.chargingRepo.listReservations({
      ...(effectiveUserId !== undefined ? { userId: effectiveUserId } : {}),
      ...(hubId !== undefined ? { hubId } : {}),
      ...(statusFilter ? { flowStatus: statusFilter } : {}),
      source: 'MY_EV',
      excludeStatuses: [ReservationStatus.PENDING],
      ...(page !== undefined ? { page } : {}),
      ...(limit !== undefined ? { limit } : {}),
    });

    const items: ChargingSessionListItemDto[] = reservations.map((r) => {
      const session = r.session ?? null;
      const hub = r.hub ?? null;
      const charger = r.charger ?? null;
      const linkedParking = r.linkedParking ?? null;
      const space = r.space ?? null;
      const slotId = linkedParking?.parkingSpaceId ?? charger?.parkingSpaceId ?? space?.id ?? null;
      const flowStatus = this.resolveFlowStatus(r, session);
      const offset = r.timezoneOffset || '+07:00';
      const isMyEv = r.source === 'MY_EV';

      return {
        id: this.resolveBookingCode(r),
        reservationId: r.id,
        parkingReservationId: linkedParking?.id ?? r.parkingReservationId ?? null,
        parkingBookingCode: linkedParking?.bookingCode ?? null,
        origin: linkedParking?.origin,
        chargingSessionId: session?.id ?? null,
        userId: r.userId ?? null,
        hubId: r.hubId,
        hubName: hub?.name ?? r.hubId,
        chargerId: r.chargingPointId,
        chargerCode: charger?.code ?? r.chargingPointId,
        port: r.port ?? null,
        slotId,
        slotNumber: space?.slotNumber ?? null,
        source: r.source ?? 'MY_EV',
        vehicleLabel: r.vehicleLabel ?? 'Your EV',
        status: flowStatus,
        startTime: formatIsoWithOffset(new Date(r.startTime), offset),
        endTime: formatIsoWithOffset(new Date(r.endTime), offset),
        startedAt: session?.startedAt
          ? formatIsoWithOffset(new Date(session.startedAt), offset)
          : null,
        endedAt: session?.endedAt
          ? formatIsoWithOffset(new Date(session.endedAt), offset)
          : null,
        cancelledAt: r.cancelledAt
          ? formatIsoWithOffset(new Date(r.cancelledAt), offset)
          : null,
        totalEnergyKwh: session?.totalEnergyKwh ?? null,
        batteryStart: isMyEv ? null : (r.batteryStart ?? null),
        currentBattery: isMyEv ? null : (session?.currentBattery ?? r.batteryStart ?? null),
        targetBattery: isMyEv ? null : (r.targetBattery ?? chargingPolicy.targetBattery),
        finalBattery: isMyEv ? null : (session?.finalBattery ?? null),
      };
    });

    return { items, total };
  }

  async listSessions(
    actor?: AuthUserPayload,
    userId?: string,
    hubId?: string,
    statusFilter?: string
  ): Promise<ChargingSessionListItemDto[]> {
    const { items } = await this.fetchAndMapSessions(actor, userId, hubId, statusFilter);
    return items;
  }

  async listSessionsPaginated(
    actor: AuthUserPayload | undefined,
    userId: string | undefined,
    hubId: string | undefined,
    statusFilter: string | undefined,
    page: number,
    limit: number
  ): Promise<PaginatedResultDto<ChargingSessionListItemDto>> {
    const { items, total } = await this.fetchAndMapSessions(
      actor,
      userId,
      hubId,
      statusFilter,
      page,
      limit
    );
    return {
      items,
      pagination: buildPaginationMeta(page, limit, total),
    };
  }

  // =========================================================================
  // Batch 2 (Lượt 2): System Fleet Vehicles (HUB_VEHICLE) + SmartChargingPolicy
  // =========================================================================

  private emitFleetQueueEvent(hubId: string, event: string, payload: unknown): void {
    try {
      const bus = (globalThis as any).__EMH_EVENT_BUS__;
      if (bus && typeof bus.emit === 'function') {
        bus.emit(event, { hubId, payload });
      }
    } catch {
      // Event emission is best-effort for realtime listeners
    }
  }

  // ADDED: Shared post-transaction realtime emitter for charging mutations & expiry sweeps
  private emitChargingRealtime(hubId: string, payload: Record<string, unknown>): void {
    this.emitFleetQueueEvent(hubId, SOCKET_EVENTS.CHARGING_UPDATED, payload);
    this.emitFleetQueueEvent(hubId, SOCKET_EVENTS.HUB_RESOURCES_UPDATED, payload);
  }

  private resolveHubScope(requestedHubId?: string, actor?: AuthUserPayload): string {
    const trimmed = requestedHubId?.trim();
    if (actor?.role === Role.HUB_OPERATOR) {
      const managed = actor.managedHubId?.trim();
      if (trimmed && managed && trimmed !== managed) {
        throw new ForbiddenError(
          `Hub Operator can only manage fleet charging at assigned hub '${managed}'.`,
          HubErrorCode.HUB_ACCESS_FORBIDDEN
        );
      }
      if (trimmed) return trimmed;
      if (managed) return managed;
    }

    if (!trimmed) {
      throw new BadRequestError('hubId is required', HubErrorCode.HUB_NOT_FOUND);
    }
    return trimmed;
  }

  private async resolveEffectivePolicy(
    hubId: string,
    now: Date = new Date()
  ): Promise<ChargingPolicyDetailDto> {
    if (!this.policyRepo) {
      return resolveActivePolicyFromList([], hubId, now);
    }
    const allPolicies = await this.policyRepo.findAllPolicies();
    return resolveActivePolicyFromList(allPolicies, hubId, now);
  }

  private parseLeaveByToDate(leaveBy: string | null | undefined, now: Date): Date | null {
    if (!leaveBy || !leaveBy.trim()) return null;
    const raw = leaveBy.trim();
    const hhmmMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw);
    if (hhmmMatch) {
      const vn = getVietnamTimeParts(now);
      const targetMins = Number(hhmmMatch[1]) * 60 + Number(hhmmMatch[2]);
      const dayShiftMs = targetMins < vn.minutesOfDay - 60 ? 24 * 60 * 60_000 : 0;
      const baseDate = new Date(now.getTime() + 7 * 60 * 60_000 + dayShiftMs);
      const y = baseDate.getUTCFullYear();
      const m = String(baseDate.getUTCMonth() + 1).padStart(2, '0');
      const d = String(baseDate.getUTCDate()).padStart(2, '0');
      return new Date(`${y}-${m}-${d}T${hhmmMatch[1]}:${hhmmMatch[2]}:00+07:00`);
    }
    const parsed = new Date(raw);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }

  private async generateUniqueFleetCode(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const num = Math.floor(1000 + Math.random() * 9000);
      const code = `FLT-${num}`;
      const existing = await this.chargingRepo.findReservationByIdOrCode(code);
      if (!existing) return code;
    }
    return `FLT-${Date.now().toString().slice(-6)}`;
  }

  private static readonly FLEET_DEFAULT_HOLD_MINUTES = 60;

  /**
   * Finds the earliest available 60-minute placeholder charging window across usable chargers
   * (preferring FLEXIBLE / SHARED_ONLY bays). Used as initial slot before rebalanceFleetQueueForHub.
   */
  private async findEarliestFleetChargingSlot(
    chargers: ChargingPoint[],
    operationalChargers: ChargingPoint[],
    now: Date,
    durationMinutes: number = ChargingService.FLEET_DEFAULT_HOLD_MINUTES
  ): Promise<{
    charger: ChargingPoint;
    space: ParkingSpace | null;
    portNumber: number;
    startTime: Date;
    endTime: Date;
  }> {
    const horizonEnd = addMinutes(now, 24 * 60);
    const durationMs = durationMinutes * 60_000;
    const nowMs = now.getTime();

    interface CandidateSlot {
      charger: ChargingPoint;
      space: ParkingSpace | null;
      portNumber: number;
      startMs: number;
      isPreferredAllocation: boolean;
      isImmediatelyFree: boolean;
    }

    const candidates: CandidateSlot[] = [];

    for (const charger of operationalChargers) {
      const space = charger.parkingSpaceId
        ? await this.chargingRepo.findParkingSpaceById(charger.parkingSpaceId)
        : null;
      if (
        space &&
        (space.status === ParkingSpaceStatus.MAINTENANCE ||
          space.allocationType === SpaceAllocationType.PRIVATE_ONLY)
      ) {
        continue;
      }

      const [chargingConflicts, parkingConflicts] = await Promise.all([
        this.chargingRepo.findOverlappingReservationsForCharger(charger.id, now, horizonEnd),
        space
          ? this.chargingRepo.findOverlappingParkingForSpace(space.id, now, horizonEnd)
          : Promise.resolve([]),
      ]);

      const busyIntervals = [
        ...chargingConflicts.map((r) => ({
          start: new Date(r.startTime).getTime(),
          end: new Date(r.endTime).getTime(),
        })),
        ...parkingConflicts.map((r) => ({
          start: new Date(r.startTime).getTime(),
          end: new Date(r.endTime).getTime(),
        })),
      ].sort((a, b) => a.start - b.start);

      let candidateStartMs = nowMs;
      for (const interval of busyIntervals) {
        if (!Number.isFinite(interval.start) || !Number.isFinite(interval.end)) continue;
        if (interval.end <= candidateStartMs) continue;
        if (interval.start >= candidateStartMs + durationMs) break;
        candidateStartMs = Math.max(candidateStartMs, interval.end);
      }

      const isPreferredAllocation =
        space !== null &&
        (space.allocationType === SpaceAllocationType.FLEXIBLE ||
          space.allocationType === SpaceAllocationType.SHARED_ONLY);
      const isImmediatelyFree =
        candidateStartMs === nowMs &&
        charger.status === ChargingPointStatus.AVAILABLE &&
        (!space || space.status === ParkingSpaceStatus.AVAILABLE);

      const portIdx = chargers.findIndex((c) => c.id === charger.id);
      candidates.push({
        charger,
        space,
        portNumber: portIdx >= 0 ? portIdx + 1 : 1,
        startMs: candidateStartMs,
        isPreferredAllocation,
        isImmediatelyFree,
      });
    }

    if (candidates.length === 0) {
      const fallbackCharger = operationalChargers[0]!;
      const fallbackPort = chargers.findIndex((c) => c.id === fallbackCharger.id) + 1;
      return {
        charger: fallbackCharger,
        space: null,
        portNumber: fallbackPort > 0 ? fallbackPort : 1,
        startTime: now,
        endTime: new Date(nowMs + durationMs),
      };
    }

    candidates.sort((a, b) => {
      if (a.startMs !== b.startMs) return a.startMs - b.startMs;
      if (a.isImmediatelyFree !== b.isImmediatelyFree) return a.isImmediatelyFree ? -1 : 1;
      if (a.isPreferredAllocation !== b.isPreferredAllocation) {
        return a.isPreferredAllocation ? -1 : 1;
      }
      return a.portNumber - b.portNumber;
    });

    const best = candidates[0]!;
    return {
      charger: best.charger,
      space: best.space,
      portNumber: best.portNumber,
      startTime: new Date(best.startMs),
      endTime: new Date(best.startMs + durationMs),
    };
  }

  /**
   * Strategy 1 (O(1) DB Write + In-Memory Schedule Projection):
   * Read-only evaluation that scores PENDING HUB_VEHICLE items with 50/40/8/2 multi-tier scoring,
   * swaps queue order in memory, and projects 60-minute charging windows onto fleet-compatible
   * physical chargers without performing O(N) bulk DB updates.
   */
  async projectFleetQueueForHub(
    hubId: string,
    now: Date = new Date()
  ): Promise<FleetQueueResponseDto> {
    const hub = await this.chargingRepo.findHubById(hubId);
    if (!hub) {
      throw new NotFoundError(`Hub '${hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const [policy, fleetResult, activeAtHub, chargers, hubSpaces] = await Promise.all([
      this.resolveEffectivePolicy(hub.id, now),
      this.chargingRepo.listReservations({
        hubId: hub.id,
        source: 'HUB_VEHICLE',
        statuses: [ReservationStatus.PENDING, ReservationStatus.CHECKED_IN],
      }),
      this.chargingRepo.countActiveChargingSessions(hub.id),
      this.chargingRepo.listChargersByHub(hub.id),
      this.parkingRepo.findParkingSpacesByHubId(hub.id),
    ]);

    const vehicleIds = [
      ...new Set(fleetResult.items.map((r) => r.vehicleId).filter((v): v is string => Boolean(v))),
    ];
    const departureDeadlines = await this.chargingRepo.findVehicleDepartureDeadlines(
      vehicleIds,
      now
    );

    const spaceById = new Map<string, ParkingSpace>(hubSpaces.map((s) => [s.id, s]));
    const chargerById = new Map<string, ChargingPoint>(chargers.map((c) => [c.id, c]));

    const pendingRecords = fleetResult.items.filter((r) => r.status === ReservationStatus.PENDING);
    const activeRecords = fleetResult.items.filter(
      (r) => r.status === ReservationStatus.CHECKED_IN
    );

    const resolveDepartureTime = (r: (typeof fleetResult.items)[number]): Date | null => {
      const fromLinks = r.vehicleId ? departureDeadlines.get(r.vehicleId) ?? null : null;
      const fromLeaveBy = this.parseLeaveByToDate(r.leaveBy, now);
      if (fromLinks && fromLeaveBy) {
        return fromLinks.getTime() <= fromLeaveBy.getTime() ? fromLinks : fromLeaveBy;
      }
      return fromLinks ?? fromLeaveBy;
    };

    const scoredPending = pendingRecords.map((r) => {
      const startBat = r.batteryStart ?? Math.round(r.vehicle?.currentBatterySoc ?? 0);
      const depTime = resolveDepartureTime(r);
      const score = computeFleetQueuePriority(
        {
          batteryPercent: startBat,
          departureTime: depTime,
          createdAt: new Date(r.createdAt),
        },
        policy,
        now
      );
      return { raw: r, startBat, depTime, score };
    });

    scoredPending.sort((a, b) => {
      if (b.score.priorityScore !== a.score.priorityScore) {
        return b.score.priorityScore - a.score.priorityScore;
      }
      return new Date(a.raw.createdAt).getTime() - new Date(b.raw.createdAt).getTime();
    });

    const nowMs = now.getTime();
    const holdMs = ChargingService.FLEET_DEFAULT_HOLD_MINUTES * 60_000;
    const horizonEnd = addMinutes(now, 24 * 60);

    const fleetChargers = chargers.filter((c) => {
      if (!this.isUsableCharger(c)) return false;
      const sp = c.parkingSpaceId ? spaceById.get(c.parkingSpaceId) ?? null : null;
      if (
        sp &&
        (sp.status === ParkingSpaceStatus.MAINTENANCE ||
          sp.allocationType === SpaceAllocationType.PRIVATE_ONLY)
      ) {
        return false;
      }
      return true;
    });

    const portNumberByChargerId = new Map<string, number>(
      chargers.map((c, idx) => [c.id, idx + 1])
    );

    interface ChargerTimeline {
      charger: ChargingPoint;
      space: ParkingSpace | null;
      portNumber: number;
      isPreferredAllocation: boolean;
      isHardwareFreeNow: boolean;
      busy: Array<{ start: number; end: number }>;
    }

    const timelines: ChargerTimeline[] = await Promise.all(
      fleetChargers.map(async (charger) => {
        const space = charger.parkingSpaceId ? spaceById.get(charger.parkingSpaceId) ?? null : null;
        const [chConflicts, pkConflicts] = await Promise.all([
          this.chargingRepo.findOverlappingReservationsForCharger(
            charger.id,
            now,
            horizonEnd,
            undefined,
            { ignoreFleetPending: true }
          ),
          space
            ? this.chargingRepo.findOverlappingParkingForSpace(space.id, now, horizonEnd)
            : Promise.resolve([]),
        ]);

        const busy = [
          ...chConflicts.map((r) => ({
            start: new Date(r.startTime).getTime(),
            end: new Date(r.endTime).getTime(),
          })),
          ...pkConflicts.map((r) => ({
            start: new Date(r.startTime).getTime(),
            end: new Date(r.endTime).getTime(),
          })),
        ]
          .filter((b) => Number.isFinite(b.start) && Number.isFinite(b.end))
          .sort((a, b) => a.start - b.start);

        const isPreferredAllocation =
          space !== null &&
          (space.allocationType === SpaceAllocationType.FLEXIBLE ||
            space.allocationType === SpaceAllocationType.SHARED_ONLY);
        const isHardwareFreeNow =
          charger.status === ChargingPointStatus.AVAILABLE &&
          (!space || space.status === ParkingSpaceStatus.AVAILABLE) &&
          !busy.some((b) => b.start < nowMs + holdMs && b.end > nowMs);

        return {
          charger,
          space,
          portNumber: portNumberByChargerId.get(charger.id) ?? 1,
          isPreferredAllocation,
          isHardwareFreeNow,
          busy,
        };
      })
    );

    const immediateFreeChargersCount = timelines.filter((t) => t.isHardwareFreeNow).length;
    const readyToPlugInCount = Math.min(scoredPending.length, immediateFreeChargersCount);

    const projectedPendingItems: FleetQueueItemDto[] = [];

    for (let idx = 0; idx < scoredPending.length; idx++) {
      const entry = scoredPending[idx]!;
      const r = entry.raw;
      const targetBat = r.targetBattery ?? chargingPolicy.targetBattery;

      let chosenTimeline: ChargerTimeline | null = null;
      let chosenStartMs = nowMs;

      if (timelines.length > 0) {
        const options = timelines.map((tl) => {
          let candidateStart = nowMs;
          const sortedBusy = [...tl.busy].sort((a, b) => a.start - b.start);
          for (const interval of sortedBusy) {
            if (interval.end <= candidateStart) continue;
            if (interval.start >= candidateStart + holdMs) break;
            candidateStart = Math.max(candidateStart, interval.end);
          }
          return { tl, candidateStart };
        });

        options.sort((a, b) => {
          if (a.candidateStart !== b.candidateStart) return a.candidateStart - b.candidateStart;
          if (a.tl.isHardwareFreeNow !== b.tl.isHardwareFreeNow) {
            return a.tl.isHardwareFreeNow ? -1 : 1;
          }
          if (a.tl.isPreferredAllocation !== b.tl.isPreferredAllocation) {
            return a.tl.isPreferredAllocation ? -1 : 1;
          }
          return a.tl.portNumber - b.tl.portNumber;
        });

        const best = options[0]!;
        chosenTimeline = best.tl;
        chosenStartMs = best.candidateStart;
        best.tl.busy.push({ start: chosenStartMs, end: chosenStartMs + holdMs });
      }

      const assignedCharger =
        chosenTimeline?.charger ?? chargerById.get(r.chargingPointId) ?? r.charger ?? null;
      const assignedChargerId = assignedCharger?.id ?? r.chargingPointId;
      const assignedSpace =
        chosenTimeline?.space ??
        (assignedCharger?.parkingSpaceId
          ? spaceById.get(assignedCharger.parkingSpaceId)
          : undefined) ??
        r.space ??
        null;

      const nextStart = new Date(chosenStartMs);
      const nextEnd = new Date(chosenStartMs + holdMs);
      const rank = idx + 1;
      const canPlugInNow =
        idx < immediateFreeChargersCount &&
        Boolean(chosenTimeline?.isHardwareFreeNow) &&
        chosenStartMs <= nowMs + 1000;

      projectedPendingItems.push({
        sessionId: this.resolveBookingCode(r),
        reservationId: r.id,
        vehicleId: r.vehicleId ?? '',
        vehicleCode: r.vehicle?.code ?? r.vehicleLabel ?? 'UNKNOWN',
        hubId: r.hubId,
        hubName: hub.name,
        chargerId: assignedChargerId,
        chargerCode: assignedCharger?.code ?? assignedChargerId,
        slotId: assignedSpace?.id ?? null,
        slotNumber: assignedSpace?.slotNumber ?? null,
        status: 'PENDING',
        batteryStart: entry.startBat,
        currentBattery: entry.startBat,
        targetBattery: targetBat,
        appliedPolicyId: policy.id,
        priorityScore: entry.score.priorityScore,
        priorityReason: entry.score.priorityReason,
        rank,
        isTopEligible: rank <= readyToPlugInCount,
        canPlugInNow,
        departureTime: entry.depTime ? formatIsoWithOffset(entry.depTime, '+07:00') : null,
        scheduledStartTime: formatIsoWithOffset(nextStart, '+07:00'),
        scheduledEndTime: formatIsoWithOffset(nextEnd, '+07:00'),
        createdAt: formatIsoWithOffset(new Date(r.createdAt), '+07:00'),
        startedAt: null,
      });
    }

    const activeItems: FleetQueueItemDto[] = activeRecords.map((r) => {
      const startBat = r.batteryStart ?? Math.round(r.vehicle?.currentBatterySoc ?? 0);
      const targetBat = r.targetBattery ?? chargingPolicy.targetBattery;
      const session = r.session ?? null;
      let curBat = session?.currentBattery ?? startBat;
      if (session?.status === ChargingSessionStatus.CHARGING) {
        const elapsedMs = Math.max(0, now.getTime() - new Date(session.startedAt).getTime());
        const gained = Math.floor(elapsedMs / (chargingPolicy.simulatedSecondsPerPercent * 1000));
        curBat = Math.min(targetBat, startBat + gained);
      }
      const depTime = resolveDepartureTime(r);
      const score = computeFleetQueuePriority(
        {
          batteryPercent: curBat,
          departureTime: depTime,
          createdAt: new Date(r.createdAt),
        },
        policy,
        now
      );

      return {
        sessionId: this.resolveBookingCode(r),
        reservationId: r.id,
        vehicleId: r.vehicleId ?? '',
        vehicleCode: r.vehicle?.code ?? r.vehicleLabel ?? 'UNKNOWN',
        hubId: r.hubId,
        hubName: hub.name,
        chargerId: r.chargingPointId,
        chargerCode: r.charger?.code ?? r.chargingPointId,
        slotId: r.space?.id ?? null,
        slotNumber: r.space?.slotNumber ?? null,
        status: this.resolveFlowStatus(r, session),
        batteryStart: startBat,
        currentBattery: curBat,
        targetBattery: targetBat,
        appliedPolicyId: r.appliedPolicyId ?? policy.id,
        priorityScore: score.priorityScore,
        priorityReason: score.priorityReason,
        departureTime: depTime ? formatIsoWithOffset(depTime, '+07:00') : null,
        scheduledStartTime: formatIsoWithOffset(new Date(r.startTime), '+07:00'),
        scheduledEndTime: formatIsoWithOffset(new Date(r.endTime), '+07:00'),
        createdAt: formatIsoWithOffset(new Date(r.createdAt), '+07:00'),
        startedAt: session?.startedAt
          ? formatIsoWithOffset(new Date(session.startedAt), '+07:00')
          : null,
      };
    });

    const recommendedNext = projectedPendingItems.find((item) => item.canPlugInNow) ?? null;

    return {
      hubId: hub.id,
      appliedPolicy: {
        id: policy.id,
        name: policy.name,
        priority: policy.priority,
        minimumVehicleBatteryPercent: policy.minimumVehicleBatteryPercent,
      },
      activeChargingCount: activeAtHub,
      usableFleetChargersCount: fleetChargers.length,
      availableFleetChargersCount: immediateFreeChargersCount,
      canStartMoreSessions: immediateFreeChargersCount > 0,
      readyToPlugInCount,
      recommendedNextSessionId: recommendedNext?.sessionId ?? null,
      items: [...activeItems, ...projectedPendingItems],
    };
  }

  /**
   * Internal / Hub Operator trigger to queue a shared HUB_VEHICLE for charging when battery falls
   * below SmartChargingPolicy threshold. Performs O(1) single INSERT into PostgreSQL.
   */
  async createFleetChargingRequest(
    dto: CreateFleetChargingRequestDto,
    actor?: AuthUserPayload,
    now: Date = new Date()
  ): Promise<FleetQueueItemDto> {
    const hubId = this.resolveHubScope(dto.hubId, actor);
    const hub = await this.chargingRepo.findHubById(hubId);
    if (!hub) {
      throw new NotFoundError(`Hub '${hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const vehicle = await this.chargingRepo.findVehicleById(dto.vehicleId);
    if (!vehicle) {
      throw new NotFoundError(
        `Vehicle '${dto.vehicleId}' not found`,
        ReservationErrorCode.VEHICLE_NOT_AVAILABLE
      );
    }

    const existingActive = await this.chargingRepo.findActiveReservationByContext({
      vehicleId: vehicle.id,
    });
    if (existingActive) {
      throw new ConflictError(
        `Vehicle ${vehicle.code} already has an active fleet charging request (${this.resolveBookingCode(existingActive)}).`,
        ChargingErrorCode.ACTIVE_SESSION_EXISTS
      );
    }

    const policy = await this.resolveEffectivePolicy(hub.id, now);
    const batterySoc =
      dto.batterySoc !== undefined ? Number(dto.batterySoc) : vehicle.currentBatterySoc;
    if (!Number.isFinite(batterySoc) || batterySoc < 0 || batterySoc > 100) {
      throw new BadRequestError(
        'Invalid vehicle battery SoC (must be 0-100).',
        ChargingErrorCode.INVALID_BATTERY_LEVEL
      );
    }

    const triggerThreshold = policy.minimumVehicleBatteryPercent;
    if (!dto.force && batterySoc >= triggerThreshold) {
      throw new BadRequestError(
        `Vehicle ${vehicle.code} battery (${batterySoc}%) is not below fleet recharge threshold (${triggerThreshold}%).`,
        ChargingErrorCode.VEHICLE_BATTERY_NOT_ELIGIBLE
      );
    }

    const chargers = await this.chargingRepo.listChargersByHub(hub.id);
    const operationalChargers = chargers.filter((c) => this.isUsableCharger(c));
    if (operationalChargers.length === 0) {
      throw new BadRequestError(
        `${hub.name} has no operational charging point available.`,
        ChargingErrorCode.NO_COMPATIBLE_PORT_AT_HUB
      );
    }

    const scheduledSlot = await this.findEarliestFleetChargingSlot(
      chargers,
      operationalChargers,
      now,
      ChargingService.FLEET_DEFAULT_HOLD_MINUTES
    );
    const targetCharger = scheduledSlot.charger;
    const portNumber = scheduledSlot.portNumber;
    const bookingCode = await this.generateUniqueFleetCode();
    const targetBattery = dto.targetBattery ?? chargingPolicy.targetBattery;

    const parsedLeaveBy = this.parseLeaveByToDate(dto.leaveBy, now);
    const leaveByValue = parsedLeaveBy
      ? formatIsoWithOffset(parsedLeaveBy, '+07:00')
      : dto.leaveBy?.trim() || null;

    const reservation: ChargingReservation = {
      id: crypto.randomUUID(),
      bookingCode,
      userId: null,
      vehicleId: vehicle.id,
      parkingReservationId: null,
      hubId: hub.id,
      chargingPointId: targetCharger.id,
      appliedPolicyId: policy.id,
      source: 'HUB_VEHICLE',
      vehicleLabel: `Fleet ${vehicle.code}`,
      port: portNumber > 0 ? portNumber : 1,
      batteryStart: Math.round(batterySoc),
      targetBattery,
      leaveBy: leaveByValue,
      allocatedPowerKw: targetCharger.maxPowerKw,
      status: ReservationStatus.PENDING,
      startTime: scheduledSlot.startTime,
      endTime: scheduledSlot.endTime,
      cancelledAt: null,
      timezoneOffset: '+07:00',
      createdAt: now,
      updatedAt: now,
    };

    const created = await this.chargingRepo.createFleetRequestTx({
      reservation,
      vehicleId: vehicle.id,
      batterySoc: Math.round(batterySoc),
      hubId: hub.id,
    });

    const queueSnapshot = await this.projectFleetQueueForHub(hub.id, now);
    const createdItem = queueSnapshot.items.find((i) => i.reservationId === created.id);
    if (createdItem) {
      this.emitFleetQueueEvent(hub.id, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, createdItem);
      return createdItem;
    }

    const space =
      scheduledSlot.space ??
      (targetCharger.parkingSpaceId
        ? await this.parkingRepo.findParkingSpaceById(targetCharger.parkingSpaceId)
        : null);
    const fallbackScore = computeFleetQueuePriority(
      { batteryPercent: Math.round(batterySoc), departureTime: parsedLeaveBy, createdAt: now },
      policy,
      now
    );

    const item: FleetQueueItemDto = {
      sessionId: this.resolveBookingCode(created),
      reservationId: created.id,
      vehicleId: vehicle.id,
      vehicleCode: vehicle.code,
      hubId: hub.id,
      hubName: hub.name,
      chargerId: targetCharger.id,
      chargerCode: targetCharger.code,
      slotId: space?.id ?? null,
      slotNumber: space?.slotNumber ?? null,
      status: 'PENDING',
      batteryStart: Math.round(batterySoc),
      currentBattery: Math.round(batterySoc),
      targetBattery,
      appliedPolicyId: policy.id,
      priorityScore: fallbackScore.priorityScore,
      priorityReason: fallbackScore.priorityReason,
      scheduledStartTime: formatIsoWithOffset(created.startTime, '+07:00'),
      scheduledEndTime: formatIsoWithOffset(created.endTime, '+07:00'),
      createdAt: formatIsoWithOffset(created.createdAt, '+07:00'),
      startedAt: null,
    };

    this.emitFleetQueueEvent(hub.id, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, item);
    return item;
  }

  async listFleetQueue(
    requestedHubId?: string,
    actor?: AuthUserPayload,
    now: Date = new Date()
  ): Promise<FleetQueueResponseDto> {
    const hubId = this.resolveHubScope(requestedHubId, actor);
    return this.projectFleetQueueForHub(hubId, now);
  }

  async plugInFleetSession(
    idOrCode: string,
    dto?: FleetPlugInRequestDto,
    actor?: AuthUserPayload,
    now: Date = new Date()
  ): Promise<ChargingSessionDetailDto> {
    const reservation = await this.chargingRepo.findReservationByIdOrCode(idOrCode);
    if (!reservation || reservation.source !== 'HUB_VEHICLE') {
      throw new NotFoundError(
        `Fleet charging request '${idOrCode}' not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    this.resolveHubScope(reservation.hubId, actor);

    const existingSession = await this.chargingRepo.findSessionByReservationId(reservation.id);
    if (existingSession || reservation.status !== ReservationStatus.PENDING) {
      throw new BadRequestError(
        `Fleet charging request cannot be started from status: ${reservation.status}`,
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    const chargers = await this.chargingRepo.listChargersByHub(reservation.hubId);
    const windowEnd = addMinutes(now, ChargingService.FLEET_DEFAULT_HOLD_MINUTES);

    let chosenCharger: ChargingPoint | null = null;
    if (dto?.chargerId) {
      const explicit = await this.chargingRepo.findChargerById(dto.chargerId);
      if (!explicit || explicit.hubId !== reservation.hubId) {
        throw new NotFoundError(
          `Charger '${dto.chargerId}' not found at hub '${reservation.hubId}'`,
          ChargingErrorCode.CHARGING_POINT_NOT_FOUND
        );
      }
      chosenCharger = explicit;
    } else {
      const assigned = await this.chargingRepo.findChargerById(reservation.chargingPointId);
      const candidates = [
        ...(assigned ? [assigned] : []),
        ...chargers.filter((c) => c.id !== reservation.chargingPointId),
      ];
      for (const candidate of candidates) {
        if (!this.isUsableCharger(candidate) || !candidate.parkingSpaceId) continue;
        const space = await this.chargingRepo.findParkingSpaceById(candidate.parkingSpaceId);
        if (
          !space ||
          space.status !== ParkingSpaceStatus.AVAILABLE ||
          space.allocationType === SpaceAllocationType.PRIVATE_ONLY
        ) {
          continue;
        }
        const [chOverlap, pkOverlap] = await Promise.all([
          this.chargingRepo.findOverlappingReservationsForCharger(
            candidate.id,
            now,
            windowEnd,
            this.resolveBookingCode(reservation),
            { ignoreFleetPending: true }
          ),
          this.chargingRepo.findOverlappingParkingForSpace(space.id, now, windowEnd),
        ]);
        if (chOverlap.length === 0 && pkOverlap.length === 0) {
          chosenCharger = candidate;
          break;
        }
      }
    }

    if (!chosenCharger || !this.isUsableCharger(chosenCharger)) {
      throw new ConflictError(
        `No free fleet-compatible charger available right now at hub '${reservation.hubId}'.`,
        ChargingErrorCode.CHARGING_PORTS_FULL
      );
    }

    const targetSpace = chosenCharger.parkingSpaceId
      ? await this.chargingRepo.findParkingSpaceById(chosenCharger.parkingSpaceId)
      : null;
    if (
      !targetSpace ||
      targetSpace.status === ParkingSpaceStatus.MAINTENANCE ||
      targetSpace.status === ParkingSpaceStatus.OCCUPIED ||
      targetSpace.allocationType === SpaceAllocationType.PRIVATE_ONLY
    ) {
      throw new ConflictError(
        `Charger ${chosenCharger.code} parking bay is not free or not allocated for shared fleet charging.`,
        ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
      );
    }

    const [chOverlap, pkOverlap] = await Promise.all([
      this.chargingRepo.findOverlappingReservationsForCharger(
        chosenCharger.id,
        now,
        windowEnd,
        this.resolveBookingCode(reservation),
        { ignoreFleetPending: true }
      ),
      this.chargingRepo.findOverlappingParkingForSpace(targetSpace.id, now, windowEnd),
    ]);
    if (chOverlap.length > 0 || pkOverlap.length > 0) {
      throw new ConflictError(
        `Charger ${chosenCharger.code} (${targetSpace.slotNumber}) has a conflicting reservation right now.`,
        ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
      );
    }

    // Strict Policy Order Enforcement (No Override): only Top-K items matching free chargers may plug in
    const queueView = await this.projectFleetQueueForHub(reservation.hubId, now);
    const queueEntry = queueView.items.find((i) => i.reservationId === reservation.id);
    if (!queueView.canStartMoreSessions || !queueEntry?.canPlugInNow) {
      throw new ConflictError(
        `Vehicle cannot be plugged in out of policy order (only top ${queueView.availableFleetChargersCount} ranked vehicle(s) can plug in now).`,
        ChargingErrorCode.CHARGING_PORTS_FULL
      );
    }

    if (!reservation.vehicleId) {
      throw new BadRequestError(
        'Fleet charging request is missing vehicleId.',
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    const newSession: ChargingSession = {
      id: crypto.randomUUID(),
      chargingReservationId: reservation.id,
      startedAt: now,
      endedAt: null,
      currentBattery: reservation.batteryStart ?? 0,
      finalBattery: null,
      totalEnergyKwh: 0,
      status: ChargingSessionStatus.CHARGING,
      createdAt: now,
      updatedAt: now,
    };

    await this.chargingRepo.plugInFleetTx({
      chargingReservationId: reservation.id,
      chargingPointId: chosenCharger.id,
      parkingSpaceId: targetSpace.id,
      vehicleId: reservation.vehicleId,
      newChargingSession: newSession,
    });

    this.emitFleetQueueEvent(reservation.hubId, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, {
      sessionId: this.resolveBookingCode(reservation),
      status: ChargingSessionStatus.CHARGING,
    });

    return this.getSessionDetail(this.resolveBookingCode(reservation), actor, now);
  }

  async stopFleetSession(
    idOrCode: string,
    dto?: FleetStopRequestDto,
    actor?: AuthUserPayload,
    now: Date = new Date()
  ): Promise<StopChargingResponseDto> {
    const reservation = await this.chargingRepo.findReservationByIdOrCode(idOrCode);
    if (!reservation || reservation.source !== 'HUB_VEHICLE') {
      throw new NotFoundError(
        `Fleet charging session '${idOrCode}' not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    this.resolveHubScope(reservation.hubId, actor);

    const session = await this.chargingRepo.findSessionByReservationId(reservation.id);
    if (!session || session.status !== ChargingSessionStatus.CHARGING) {
      throw new BadRequestError(
        'Cannot stop fleet session that is not actively charging.',
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    const policy = await this.resolveEffectivePolicy(reservation.hubId, now);
    const startSoc = reservation.batteryStart ?? 0;
    const targetSoc = reservation.targetBattery ?? chargingPolicy.targetBattery;
    const elapsedMs = Math.max(0, now.getTime() - new Date(session.startedAt).getTime());
    const chargedDurationMinutes = Math.max(1, Math.round(elapsedMs / 60_000));
    const powerKw = reservation.allocatedPowerKw || 7.0;
    const totalEnergyKwh = Number(((chargedDurationMinutes / 60) * powerKw).toFixed(2));

    let finalBattery: number;
    if (dto?.finalBattery !== undefined) {
      if (!Number.isFinite(dto.finalBattery) || dto.finalBattery < 0 || dto.finalBattery > 100) {
        throw new BadRequestError(
          'finalBattery must be between 0 and 100.',
          ChargingErrorCode.INVALID_BATTERY_LEVEL
        );
      }
      finalBattery = Math.round(dto.finalBattery);
    } else {
      const gained = Math.floor(elapsedMs / (chargingPolicy.simulatedSecondsPerPercent * 1000));
      finalBattery = Math.min(targetSoc, startSoc + gained);
    }

    const charger = await this.chargingRepo.findChargerById(reservation.chargingPointId);
    const spaceId = charger?.parkingSpaceId ?? null;
    const released = spaceId
      ? await this.resolveNextSlotReleaseStatuses(spaceId, now)
      : {
          nextParkingStatus: ParkingSpaceStatus.AVAILABLE,
          nextChargerStatus: ChargingPointStatus.AVAILABLE,
        };

    const nextVehicleStatus =
      finalBattery >= policy.minimumVehicleBatteryPercent
        ? VehicleStatus.AVAILABLE
        : VehicleStatus.UNAVAILABLE;

    await this.chargingRepo.stopFleetTx({
      chargingReservationId: reservation.id,
      chargingSessionId: session.id,
      chargingPointId: reservation.chargingPointId,
      parkingSpaceId: spaceId,
      vehicleId: reservation.vehicleId!,
      endedAt: now,
      finalBattery,
      totalEnergyKwh,
      nextVehicleStatus,
      nextParkingStatus: released.nextParkingStatus,
      nextChargerStatus: released.nextChargerStatus,
    });

    this.emitFleetQueueEvent(reservation.hubId, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, {
      sessionId: this.resolveBookingCode(reservation),
      status: 'COMPLETED',
      finalBattery,
    });

    return {
      sessionId: this.resolveBookingCode(reservation),
      status: 'COMPLETED',
      parkingReleased: true,
      finalBattery,
      chargedDurationMinutes,
      totalEnergyKwh,
      endedAt: formatIsoWithOffset(now, '+07:00'),
    };
  }

  async cancelFleetQueueItem(
    idOrCode: string,
    actor?: AuthUserPayload,
    now: Date = new Date()
  ): Promise<CancelFleetQueueResponseDto> {
    const reservation = await this.chargingRepo.findReservationByIdOrCode(idOrCode);
    if (!reservation || reservation.source !== 'HUB_VEHICLE') {
      throw new NotFoundError(
        `Fleet charging request '${idOrCode}' not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    this.resolveHubScope(reservation.hubId, actor);

    const existingSession = await this.chargingRepo.findSessionByReservationId(reservation.id);
    if (existingSession || reservation.status !== ReservationStatus.PENDING) {
      throw new BadRequestError(
        `Only queued PENDING fleet requests can be removed (current status: ${reservation.status}).`,
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    if (!reservation.vehicleId) {
      throw new BadRequestError(
        'Fleet charging request is missing vehicleId.',
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    const [vehicle, policy] = await Promise.all([
      this.chargingRepo.findVehicleById(reservation.vehicleId),
      this.resolveEffectivePolicy(reservation.hubId, now),
    ]);

    const currentSoc = vehicle?.currentBatterySoc ?? reservation.batteryStart ?? 0;
    const nextVehicleStatus =
      currentSoc >= policy.minimumVehicleBatteryPercent
        ? VehicleStatus.AVAILABLE
        : VehicleStatus.UNAVAILABLE;

    await this.chargingRepo.cancelFleetRequestTx({
      chargingReservationId: reservation.id,
      vehicleId: reservation.vehicleId,
      nextVehicleStatus,
      cancelledAt: now,
    });

    const code = this.resolveBookingCode(reservation);
    this.emitFleetQueueEvent(reservation.hubId, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, {
      sessionId: code,
      status: ReservationStatus.CANCELLED,
    });

    return {
      sessionId: code,
      status: 'CANCELLED',
      vehicleStatus: nextVehicleStatus,
      cancelledAt: formatIsoWithOffset(now, '+07:00'),
    };
  }

  /**
   * Cross-Module Hook 2 (TripsService.confirmReturn & VehicleService.relocateVehicles):
   * Evaluates SmartChargingPolicy for a hub vehicle and, when battery falls below threshold,
   * creates a PENDING HUB_VEHICLE charging request (keeping VehicleStatus.UNAVAILABLE) and
   * rebalances the hub's charging queue. Hub operator plug-in stays guided/deferred.
   */
  async tryAutoChargeHubVehicle(
    vehicleId: string,
    hubId: string,
    now: Date = new Date()
  ): Promise<AutoChargeHookResult> {
    const [vehicle, policy] = await Promise.all([
      this.chargingRepo.findVehicleById(vehicleId),
      this.resolveEffectivePolicy(hubId, now),
    ]);
    const triggerThreshold = policy.minimumVehicleBatteryPercent;
    if (!vehicle) {
      return {
        queued: false,
        pluggedIn: false,
        thresholdPercent: triggerThreshold,
        appliedPolicyName: policy.name,
      };
    }

    if (vehicle.currentBatterySoc >= triggerThreshold) {
      return {
        queued: false,
        pluggedIn: false,
        thresholdPercent: triggerThreshold,
        appliedPolicyName: policy.name,
      };
    }

    const existingActive = await this.chargingRepo.findActiveReservationByContext({
      vehicleId: vehicle.id,
    });
    if (existingActive) {
      const charger = await this.chargingRepo.findChargerById(existingActive.chargingPointId);
      const space = charger?.parkingSpaceId
        ? await this.parkingRepo.findParkingSpaceById(charger.parkingSpaceId)
        : null;
      return {
        queued: true,
        pluggedIn: existingActive.status === ReservationStatus.CHECKED_IN,
        sessionId: this.resolveBookingCode(existingActive),
        chargerCode: charger?.code ?? existingActive.chargingPointId,
        slotNumber: space?.slotNumber ?? null,
        scheduledStartTime: formatIsoWithOffset(new Date(existingActive.startTime), '+07:00'),
        thresholdPercent: triggerThreshold,
        appliedPolicyName: policy.name,
      };
    }

    try {
      const queuedItem = await this.createFleetChargingRequest(
        {
          vehicleId: vehicle.id,
          hubId,
          batterySoc: vehicle.currentBatterySoc,
        },
        undefined,
        now
      );

      return {
        queued: true,
        pluggedIn: false,
        sessionId: queuedItem.sessionId,
        chargerCode: queuedItem.chargerCode,
        slotNumber: queuedItem.slotNumber ?? null,
        scheduledStartTime: queuedItem.scheduledStartTime ?? queuedItem.createdAt,
        thresholdPercent: triggerThreshold,
        appliedPolicyName: policy.name,
      };
    } catch (err) {
      console.warn(
        `[ChargingService] tryAutoChargeHubVehicle failed for vehicle ${vehicleId} at hub ${hubId}:`,
        err
      );
      return {
        queued: false,
        pluggedIn: false,
        thresholdPercent: triggerThreshold,
        appliedPolicyName: policy.name,
      };
    }
  }

  /**
   * Cross-Module Hook 1 (VehicleService.pickupVehicle):
   * Stops/cancels any active HUB_VEHICLE charging session or queue entry on pickup,
   * releasing the charger and parking bay before the vehicle transitions to IN_USE.
   */
  async interruptFleetChargingForPickup(
    vehicleId: string,
    now: Date = new Date()
  ): Promise<{ interrupted: boolean; sessionId?: string }> {
    const existing = await this.chargingRepo.findActiveReservationByContext({ vehicleId });
    if (!existing || existing.source !== 'HUB_VEHICLE') {
      return { interrupted: false };
    }

    const bookingCode = this.resolveBookingCode(existing);
    const session = await this.chargingRepo.findSessionByReservationId(existing.id);
    if (session && session.status === ChargingSessionStatus.CHARGING) {
      await this.stopFleetSession(bookingCode, undefined, undefined, now);
      return { interrupted: true, sessionId: bookingCode };
    }

    const charger = await this.chargingRepo.findChargerById(existing.chargingPointId);
    const spaceId = charger?.parkingSpaceId ?? null;
    const released = spaceId
      ? await this.resolveNextSlotReleaseStatuses(spaceId, now)
      : {
          nextParkingStatus: ParkingSpaceStatus.AVAILABLE,
          nextChargerStatus:
            charger && this.isUsableCharger(charger)
              ? charger.status
              : ChargingPointStatus.AVAILABLE,
        };

    await this.chargingRepo.cancelOrExpireChargingTx({
      chargingReservationId: existing.id,
      chargingPointId: existing.chargingPointId,
      targetStatus: ReservationStatus.CANCELLED,
      cancelledAt: now,
      cancelOrExpireParkingToo: false,
      nextChargerStatus: released.nextChargerStatus,
    });

    this.emitFleetQueueEvent(existing.hubId, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, {
      sessionId: bookingCode,
      status: ReservationStatus.CANCELLED,
    });

    return { interrupted: true, sessionId: bookingCode };
  }
}
