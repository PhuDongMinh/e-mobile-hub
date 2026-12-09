import crypto from 'crypto';
import { isChargerOnline, normalizePolicyPriority } from '@e-mobile-hub/shared/charging/policy';
// ADDED: Use shared accelerated systemClock for charging reservations, holds & session sweeps
import { systemClock } from '../../core/time/system-clock.js';
import {
  ChargingPointStatus,
  ChargingPolicyPriority,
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
import type { TripAutoChargingSummaryDto } from '../bookings/trips/trip.dto.js';
import { AuthUserPayload } from '../../core/auth/auth.middleware.js';
import { chargingPolicy, noShowPolicy, parkingPolicy } from '../../core/configs/config.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../core/errors/app.error.js';
import { generateUniqueEntityCode } from '../../core/utils/code-generator.util.js';
import {
  buildPaginationMeta,
  PaginatedResultDto,
} from '../../core/utils/pagination.util.js';
import {
  formatIsoWithOffset,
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
import type { Vehicle, VehicleType } from '../vehicles/vehicle.model.js';
import {
  allocateHubChargingPower,
  estimateBatterySocProgress,
  type HubPowerAllocationResult,
  type HubPowerSessionInput,
  resolveBatteryCapacityKwh,
  resolveHardwareCapKw,
  resolveVehicleMaxChargingPowerKw,
} from './charging-physics.util.js';
import {
  computeFleetQueuePriority,
  resolveActivePolicyFromList,
} from './charging-policy.service.js';
import {
  type BatchFleetChargingRequestDto,
  type BatchFleetChargingResponseDto,
  type BatchFleetPlugInRequestDto,
  type BatchFleetPlugInResponseDto,
  type BayAwaitingClearDto,
  CancelChargingResponseDto,
  CancelFleetQueueResponseDto,
  ChargerOptionDto,
  ChargingAvailabilityQueryDto,
  ChargingAvailabilityResponseDto,
  ChargingFlowDisplayStatus,
  ChargingPolicyDetailDto,
  ChargingSessionDetailDto,
  ChargingSessionListItemDto,
  type ClearBayResponseDto,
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
    return isChargerOnline(charger.status);
  }

  private isBayCompatibleForFleetVehicle(
    charger: ChargingPoint,
    space: ParkingSpace | null,
    vehicleCategory?: VehicleCategory | string | null
  ): boolean {
    if (!this.isUsableCharger(charger) || !space) return false;
    if (space.hubId !== charger.hubId) return false;
    if (
      space.status === ParkingSpaceStatus.MAINTENANCE ||
      space.allocationType === SpaceAllocationType.PRIVATE_ONLY
    ) {
      return false;
    }
    if (vehicleCategory && space.allowedVehicleType !== vehicleCategory) {
      return false;
    }
    return true;
  }

  private validateChargingWindow(
    startTimeStr: string,
    endTimeStr: string,
    now: Date = systemClock.now()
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
    return generateUniqueEntityCode({
      prefix: 'CHG',
      length: 6,
      exists: async (code) => Boolean(await this.chargingRepo.findReservationByIdOrCode(code)),
    });
  }

  private async generateUniqueParkingCode(): Promise<string> {
    return generateUniqueEntityCode({
      prefix: 'PK',
      length: 6,
      exists: async (code) => Boolean(await this.parkingRepo.findReservationByCode(code)),
    });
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
    now: Date = systemClock.now()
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
    now: Date = systemClock.now()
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
      isForced: false,
      allocatedPowerKw: resolveHardwareCapKw(
        chosenCharger.maxPowerKw,
        resolveVehicleMaxChargingPowerKw(dto.vehicleCategory || VehicleCategory.E_MOTORCYCLE)
      ),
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
    now: Date = systemClock.now()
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

    let liveEnergyKwh = session?.totalEnergyKwh ?? null;
    let liveCurrentBattery = session?.currentBattery ?? reservation.batteryStart ?? null;
    if (session && session.status === ChargingSessionStatus.CHARGING) {
      let batteryCapacityKwh = 3.9;
      if (reservation.vehicleId) {
        const vehicle = await this.chargingRepo.findVehicleById(reservation.vehicleId);
        const types = vehicle ? await this.chargingRepo.findVehicleTypes() : [];
        const vt = types.find((t) => t.id === vehicle?.vehicleTypeId) ?? null;
        batteryCapacityKwh = resolveBatteryCapacityKwh(vt?.category, vt?.batteryCapacityKwh);
      } else if (linkedParking) {
        batteryCapacityKwh = resolveBatteryCapacityKwh(linkedParking.vehicleCategory);
      }
      const progress = this.computeSessionProgress(reservation, session, batteryCapacityKwh, now);
      liveEnergyKwh = Number(progress.nextTotalEnergyKwh.toFixed(2));
      if (!isMyEv) {
        liveCurrentBattery = progress.nextSocPercent;
      }
    }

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
            current: liveCurrentBattery,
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
      totalEnergyKwh: liveEnergyKwh,
      allocatedPowerKw: reservation.allocatedPowerKw ?? null,
    };
  }

  async plugInSession(
    idOrCode: string,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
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

    await this.rebalanceHubChargingPower(reservation.hubId, now);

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
    now: Date = systemClock.now()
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
    const totalElapsedMs = Math.max(0, now.getTime() - startedMs);
    const chargedDurationMinutes = Math.max(1, Math.round(totalElapsedMs / 60_000));
    const checkpointMs = new Date(session.updatedAt ?? session.startedAt).getTime();
    const segmentElapsedMs = Math.max(0, now.getTime() - checkpointMs);
    const powerKw = reservation.allocatedPowerKw ?? 0;
    const segmentEnergy = Math.max(0, powerKw) * (segmentElapsedMs / 3_600_000);
    const totalEnergyKwh = Number(
      ((session.totalEnergyKwh ?? 0) + segmentEnergy).toFixed(2)
    );
    const finalBattery: number | null = null;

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

    await this.rebalanceHubChargingPower(reservation.hubId, now);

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
    now: Date = systemClock.now()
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
    now: Date = systemClock.now()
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

  private computeSessionProgress(
    reservation: ChargingReservation,
    session: ChargingSession,
    batteryCapacityKwh: number,
    now: Date
  ) {
    const checkpointMs = new Date(session.updatedAt ?? session.startedAt).getTime();
    const elapsedMs = Math.max(0, now.getTime() - checkpointMs);
    const isMyEv = reservation.source === 'MY_EV';
    return estimateBatterySocProgress({
      elapsedMs,
      allocatedPowerKw: reservation.allocatedPowerKw ?? 0,
      startingTotalEnergyKwh: session.totalEnergyKwh ?? 0,
      batteryStartSoc: isMyEv ? 0 : (reservation.batteryStart ?? 0),
      targetBatterySoc: isMyEv ? 100 : (reservation.targetBattery ?? chargingPolicy.targetBattery),
      batteryCapacityKwh: isMyEv ? 1000 : batteryCapacityKwh,
      speedMultiplier: isMyEv ? 1 : chargingPolicy.simulationSpeedMultiplier,
    });
  }

  /**
   * Event-triggered Hub Dynamic Power Sharing (Constrained Weighted Water-Filling + Piecewise Checkpointing).
   * Checkpoints accumulated energy onto every active session before updating `allocatedPowerKw`
   * so mid-session throttling never causes battery % or kWh jumps.
   */
  async rebalanceHubChargingPower(
    hubId: string,
    now: Date = systemClock.now()
  ): Promise<HubPowerAllocationResult | null> {
    const hub = await this.chargingRepo.findHubById(hubId);
    if (!hub) return null;

    const activeRecords = await this.chargingRepo.findActiveChargingForRebalance(hubId);
    if (activeRecords.length === 0) {
      return allocateHubChargingPower(hub.maxHubPowerKw ?? 40.0, []);
    }

    const fleetVehicleIds = [
      ...new Set(
        activeRecords
          .filter((r) => r.reservation.source === 'HUB_VEHICLE' && r.reservation.vehicleId)
          .map((r) => r.reservation.vehicleId!)
      ),
    ];

    const [policy, departureDeadlines] = await Promise.all([
      this.resolveEffectivePolicy(hubId, now),
      fleetVehicleIds.length > 0
        ? this.chargingRepo.findVehicleDepartureDeadlines(fleetVehicleIds, now)
        : Promise.resolve(new Map<string, Date>()),
    ]);

    const powerInputs: HubPowerSessionInput[] = activeRecords.map((rec) => {
      const r = rec.reservation;
      const batteryCapacity = resolveBatteryCapacityKwh(
        rec.vehicleType?.category ?? rec.linkedParking?.vehicleCategory ?? rec.space?.allowedVehicleType,
        rec.vehicleType?.batteryCapacityKwh
      );
      const progress = this.computeSessionProgress(r, rec.session, batteryCapacity, now);
      let priorityScore: number | null = null;
      let isBelowThreshold = false;
      if (r.source === 'HUB_VEHICLE') {
        const depTime = r.vehicleId ? (departureDeadlines.get(r.vehicleId) ?? null) : null;
        const computed = computeFleetQueuePriority(
          {
            batteryPercent: progress.nextSocPercent,
            departureTime: depTime,
            createdAt: new Date(r.createdAt),
            isForced: Boolean(r.isForced),
          },
          policy,
          now
        );
        priorityScore = computed.priorityScore;
        isBelowThreshold = computed.isBelowThreshold;
      }

      const category =
        rec.vehicleType?.category ??
        rec.linkedParking?.vehicleCategory ??
        rec.space?.allowedVehicleType ??
        null;

      return {
        reservationId: r.id,
        source: String(r.source ?? 'MY_EV'),
        vehicleCategory: category,
        chargerMaxPowerKw: rec.charger?.maxPowerKw ?? 7.0,
        vehicleMaxChargingPowerKw: rec.vehicleType?.maxChargingPowerKw ?? null,
        isForced: Boolean(r.isForced),
        isBelowThreshold,
        priorityScore,
      };
    });

    const allocation = allocateHubChargingPower(hub.maxHubPowerKw ?? 40.0, powerInputs);

    const checkpointUpdates = activeRecords.map((rec) => {
      const r = rec.reservation;
      const category =
        rec.vehicleType?.category ??
        rec.linkedParking?.vehicleCategory ??
        rec.space?.allowedVehicleType ??
        null;
      const capacityKwh = resolveBatteryCapacityKwh(category, rec.vehicleType?.batteryCapacityKwh);
      const progress = this.computeSessionProgress(r, rec.session, capacityKwh, now);
      const nextKw = allocation.allocations.get(r.id)?.allocatedPowerKw ?? r.allocatedPowerKw;
      const isMyEv = r.source === 'MY_EV';

      return {
        reservationId: r.id,
        sessionId: rec.session.id,
        allocatedPowerKw: nextKw,
        totalEnergyKwh: progress.nextTotalEnergyKwh,
        currentBattery: isMyEv ? null : progress.nextSocPercent,
        updatedAt: now,
      };
    });

    await this.chargingRepo.applyPowerAllocationCheckpointsTx(checkpointUpdates);
    return allocation;
  }

  /**
   * Rebalances active sessions across one Hub (or all Hubs with live sessions when hubId is null)
   * immediately when SmartChargingPolicy rules/ranks/schedules change (EC-01).
   */
  async rebalanceActiveHubsOnPolicyChange(
    hubId?: string | null,
    now: Date = systemClock.now()
  ): Promise<void> {
    const targetHubIds = hubId
      ? [hubId]
      : this.chargingRepo.findActiveChargingHubIds
        ? await this.chargingRepo.findActiveChargingHubIds()
        : [];
    for (const targetHubId of targetHubIds) {
      await this.rebalanceHubChargingPower(targetHubId, now);
      this.emitFleetQueueEvent(targetHubId, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, {
        action: 'policy_rebalanced',
        hubId: targetHubId,
      });
    }
  }

  /**
   * Handle fault reported directly against a ChargingPoint (1.A.5), synchronizing 1-1 mounted bay fault
   * reallocation cleanly without circular service dependencies.
   */
  async handleChargerFault(
    chargerId: string,
    reason?: string,
    now: Date = systemClock.now()
  ): Promise<BayFaultResolutionDto> {
    const charger = await this.chargingRepo.findChargerById(chargerId);
    const effectivePolicy = charger ? await this.resolveEffectivePolicy(charger.hubId, now) : null;
    const resolution = await executeBayFaultReallocation({
      chargerId,
      reason,
      now,
      parkingRepo: this.parkingRepo,
      chargingRepo: this.chargingRepo,
      minimumVehicleBatteryPercent: effectivePolicy?.minimumVehicleBatteryPercent,
      onFleetInterrupted: (hubId, payload) => {
        this.emitFleetQueueEvent(hubId, SOCKET_EVENTS.CHARGING_BAY_FAULT_ALERT, payload);
      },
    });
    if (charger) {
      await this.rebalanceHubChargingPower(charger.hubId, now);
    }
    return resolution;
  }

  async sweepChargingSessions(
    now: Date = systemClock.now()
  ): Promise<SweepChargingResponseDto> {
    const holdCutoff = subMinutes(now, chargingPolicy.portHoldMinutes);
    const [expiredMyEvHolds, activeFleetRecords] = await Promise.all([
      this.chargingRepo.findExpiredMyEvHolds(holdCutoff),
      this.chargingRepo.findActiveFleetChargingWithDetails(),
    ]);

    let expiredHoldCount = 0;
    let autoCompletedCount = 0;
    const releasedChargerIds: string[] = [];
    const affectedHubIds = new Set<string>();
    const progressedHubIds = new Set<string>();

    for (const { reservation, linkedParking } of expiredMyEvHolds) {
      const holdDeadline = addMinutes(
        new Date(reservation.startTime),
        chargingPolicy.portHoldMinutes
      );
      if (!isAfter(now, holdDeadline)) continue;

      await this.expireChargingReservation(reservation, linkedParking, now);
      releasedChargerIds.push(reservation.chargingPointId);
      expiredHoldCount++;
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

    const fleetVehicleIds = [
      ...new Set(activeFleetRecords.map((r) => r.reservation.vehicleId).filter((v): v is string => Boolean(v))),
    ];
    const pendingDispatchVehicleIds =
      await this.chargingRepo.findPendingDispatchVehicleIds(fleetVehicleIds);

    const policyByHub = new Map<string, ChargingPolicyDetailDto>();
    const getHubPolicy = async (hubId: string) => {
      const cached = policyByHub.get(hubId);
      if (cached) return cached;
      const p = await this.resolveEffectivePolicy(hubId, now);
      policyByHub.set(hubId, p);
      return p;
    };

    for (const { reservation, session, charger, space, vehicle, vehicleType } of activeFleetRecords) {
      if (!session || session.status !== ChargingSessionStatus.CHARGING) continue;
      // Ensure hubs with live charging rebalance on 60s sweep ticks when crossing schedule boundaries (EC-02)
      affectedHubIds.add(reservation.hubId);

      const targetSoc = reservation.targetBattery ?? chargingPolicy.targetBattery;
      const batteryCapacityKwh = resolveBatteryCapacityKwh(
        vehicleType?.category ?? space?.allowedVehicleType,
        vehicleType?.batteryCapacityKwh
      );
      const progress = this.computeSessionProgress(reservation, session, batteryCapacityKwh, now);

      if (progress.nextSocPercent >= targetSoc && reservation.vehicleId) {
        // Phase 1 Unified Post-Charge Completion:
        // Update Vehicle status while keeping currentParkingSpaceId, ParkingSpace & ChargingPoint OCCUPIED.
        const [spaceId, hubPolicy] = await Promise.all([
          Promise.resolve(charger?.parkingSpaceId ?? space?.id ?? null),
          getHubPolicy(reservation.hubId),
        ]);
        const nextVehicleStatus = pendingDispatchVehicleIds.has(reservation.vehicleId)
          ? VehicleStatus.RELOCATING
          : targetSoc >= hubPolicy.minimumVehicleBatteryPercent
            ? VehicleStatus.AVAILABLE
            : VehicleStatus.UNAVAILABLE;

        await this.chargingRepo.stopFleetTx({
          chargingReservationId: reservation.id,
          chargingSessionId: session.id,
          chargingPointId: reservation.chargingPointId,
          parkingSpaceId: spaceId,
          vehicleId: reservation.vehicleId,
          endedAt: now,
          finalBattery: targetSoc,
          totalEnergyKwh: Number(progress.nextTotalEnergyKwh.toFixed(2)),
          nextVehicleStatus,
          nextVehicleParkingSpaceId: spaceId,
          nextParkingStatus: spaceId ? ParkingSpaceStatus.OCCUPIED : ParkingSpaceStatus.AVAILABLE,
          nextChargerStatus: ChargingPointStatus.OCCUPIED,
        });

        autoCompletedCount++;
        releasedChargerIds.push(reservation.chargingPointId);
        affectedHubIds.add(reservation.hubId);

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
          message: `Fleet vehicle ${vehicle?.code ?? ''} reached ${targetSoc}% at ${charger?.code ?? reservation.chargingPointId} (${space?.slotNumber ?? 'bay'}); bay remains OCCUPIED until physically moved or auto-swapped.`,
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
        this.emitChargingRealtime(reservation.hubId, completedPayload);
      } else if (session.currentBattery !== progress.nextSocPercent) {
        await this.chargingRepo.updateSession(session.id, {
          currentBattery: progress.nextSocPercent,
          totalEnergyKwh: progress.nextTotalEnergyKwh,
        });
        progressedHubIds.add(reservation.hubId);
      }
    }

    for (const hubId of affectedHubIds) {
      await this.rebalanceHubChargingPower(hubId, now);
    }
    for (const hubId of progressedHubIds) {
      this.emitFleetQueueEvent(hubId, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, {
        action: 'sweep_progress',
        hubId,
      });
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

  private assertHubOperatorPhysicalAction(
    actor: AuthUserPayload | undefined,
    action: string
  ): void {
    if (actor && actor.role !== Role.HUB_OPERATOR) {
      throw new ForbiddenError(
        `Only Hub Operators can ${action} at their assigned hub.`,
        SystemErrorCode.FORBIDDEN
      );
    }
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
    now: Date = systemClock.now()
  ): Promise<ChargingPolicyDetailDto> {
    if (!this.policyRepo) {
      return resolveActivePolicyFromList([], hubId, now);
    }
    const allPolicies = await this.policyRepo.findAllPolicies();
    return resolveActivePolicyFromList(allPolicies, hubId, now);
  }

  private async generateUniqueFleetCode(): Promise<string> {
    return generateUniqueEntityCode({
      prefix: 'FLT',
      length: 6,
      exists: async (code) => Boolean(await this.chargingRepo.findReservationByIdOrCode(code)),
    });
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
    durationMinutes: number = ChargingService.FLEET_DEFAULT_HOLD_MINUTES,
    requiredVehicleCategory?: VehicleCategory | string | null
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
          space.allocationType === SpaceAllocationType.PRIVATE_ONLY ||
          (requiredVehicleCategory && space.allowedVehicleType !== requiredVehicleCategory))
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
    now: Date = systemClock.now()
  ): Promise<FleetQueueResponseDto> {
    const hub = await this.chargingRepo.findHubById(hubId);
    if (!hub) {
      throw new NotFoundError(`Hub '${hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const [policy, fleetResult, activeRebalanceRecords, chargers, hubSpaces, vehicleTypes] =
      await Promise.all([
        this.resolveEffectivePolicy(hub.id, now),
        this.chargingRepo.listReservations({
          hubId: hub.id,
          source: 'HUB_VEHICLE',
          statuses: [ReservationStatus.PENDING, ReservationStatus.CHECKED_IN],
        }),
        this.chargingRepo.findActiveChargingForRebalance(hub.id),
        this.chargingRepo.listChargersByHub(hub.id),
        this.parkingRepo.findParkingSpacesByHubId(hub.id),
        this.chargingRepo.findVehicleTypes(),
      ]);

    const vehicleIds = [
      ...new Set(fleetResult.items.map((r) => r.vehicleId).filter((v): v is string => Boolean(v))),
    ];
    const spaceIdsWithChargers = chargers
      .map((c) => c.parkingSpaceId)
      .filter((id): id is string => Boolean(id));

    const [departureDeadlines, occupantBySpaceId] = await Promise.all([
      this.chargingRepo.findVehicleDepartureDeadlines(vehicleIds, now),
      this.chargingRepo.findParkedVehiclesBySpaceIds(spaceIdsWithChargers),
    ]);

    const spaceById = new Map<string, ParkingSpace>(hubSpaces.map((s) => [s.id, s]));
    const chargerById = new Map<string, ChargingPoint>(chargers.map((c) => [c.id, c]));
    const vehicleTypeById = new Map<string, VehicleType>(vehicleTypes.map((vt) => [vt.id, vt]));

    const pendingRecords = fleetResult.items.filter((r) => r.status === ReservationStatus.PENDING);
    const activeRecords = fleetResult.items.filter(
      (r) => r.status === ReservationStatus.CHECKED_IN
    );

    const resolveDepartureTime = (r: (typeof fleetResult.items)[number]): Date | null => {
      return r.vehicleId ? (departureDeadlines.get(r.vehicleId) ?? null) : null;
    };

    const scoredPending = pendingRecords.map((r) => {
      const startBat = r.batteryStart ?? Math.round(r.vehicle?.currentBatterySoc ?? 0);
      const depTime = resolveDepartureTime(r);
      const isForced = Boolean(r.isForced);
      const score = computeFleetQueuePriority(
        {
          batteryPercent: startBat,
          departureTime: depTime,
          createdAt: new Date(r.createdAt),
          isForced,
        },
        policy,
        now
      );
      return { raw: r, startBat, depTime, isForced, score };
    });

    const isFifoPolicy = normalizePolicyPriority(policy.priority) === ChargingPolicyPriority.FIFO;
    scoredPending.sort((a, b) => {
      if (isFifoPolicy) {
        if (a.isForced !== b.isForced) return a.isForced ? -1 : 1;
        if (a.score.isBelowThreshold !== b.score.isBelowThreshold) {
          return a.score.isBelowThreshold ? -1 : 1;
        }
        const timeDiff = new Date(a.raw.createdAt).getTime() - new Date(b.raw.createdAt).getTime();
        if (timeDiff !== 0) return timeDiff;
        return a.startBat - b.startBat;
      }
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
      const sp = c.parkingSpaceId ? (spaceById.get(c.parkingSpaceId) ?? null) : null;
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
      occupantVehicleId: string | null;
      isPreferredAllocation: boolean;
      isHardwareFreeNow: boolean;
      isAutoSwapBay: boolean;
      consumedNow: boolean;
      busy: Array<{ start: number; end: number }>;
    }

    const timelines: ChargerTimeline[] = await Promise.all(
      fleetChargers.map(async (charger) => {
        const space = charger.parkingSpaceId ? (spaceById.get(charger.parkingSpaceId) ?? null) : null;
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

        const hasImmediateOverlap = busy.some((b) => b.start < nowMs + holdMs && b.end > nowMs);
        const occupant = space ? (occupantBySpaceId.get(space.id) ?? null) : null;
        const isAutoSwapBay = Boolean(
          space &&
            !hasImmediateOverlap &&
            occupant &&
            occupant.status !== VehicleStatus.CHARGING &&
            occupant.status !== VehicleStatus.IN_USE &&
            (charger.status === ChargingPointStatus.OCCUPIED ||
              charger.status === ChargingPointStatus.AVAILABLE) &&
            (space.status === ParkingSpaceStatus.OCCUPIED ||
              space.status === ParkingSpaceStatus.AVAILABLE)
        );
        const isTrulyFreeNow =
          !hasImmediateOverlap &&
          charger.status === ChargingPointStatus.AVAILABLE &&
          (!space || space.status === ParkingSpaceStatus.AVAILABLE);
        const isHardwareFreeNow = isTrulyFreeNow || isAutoSwapBay;

        return {
          charger,
          space,
          portNumber: portNumberByChargerId.get(charger.id) ?? 1,
          occupantVehicleId: occupant?.id ?? null,
          isPreferredAllocation,
          isHardwareFreeNow,
          isAutoSwapBay,
          consumedNow: false,
          busy,
        };
      })
    );

    const immediateFreeChargersCount = timelines.filter((t) => t.isHardwareFreeNow).length;
    const projectedPendingItems: FleetQueueItemDto[] = [];
    let readyToPlugInCount = 0;

    for (let idx = 0; idx < scoredPending.length; idx++) {
      const entry = scoredPending[idx]!;
      const r = entry.raw;
      const targetBat = r.targetBattery ?? chargingPolicy.targetBattery;
      const vt = r.vehicle?.vehicleTypeId
        ? (vehicleTypeById.get(r.vehicle.vehicleTypeId) ?? null)
        : null;
      const pendingCategory = vt?.category ?? null;

      let chosenTimeline: ChargerTimeline | null = null;
      let chosenStartMs = nowMs;

      const compatibleTimelines = timelines.filter(
        (tl) => !pendingCategory || !tl.space || tl.space.allowedVehicleType === pendingCategory
      );

      if (compatibleTimelines.length > 0) {
        const options = compatibleTimelines.map((tl) => {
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
          const aFree = a.tl.isHardwareFreeNow && !a.tl.consumedNow;
          const bFree = b.tl.isHardwareFreeNow && !b.tl.consumedNow;
          if (aFree !== bFree) return aFree ? -1 : 1;
          const aSelf = aFree && Boolean(r.vehicleId && a.tl.occupantVehicleId === r.vehicleId);
          const bSelf = bFree && Boolean(r.vehicleId && b.tl.occupantVehicleId === r.vehicleId);
          if (aSelf !== bSelf) return aSelf ? -1 : 1;
          if (a.tl.isAutoSwapBay !== b.tl.isAutoSwapBay) {
            return a.tl.isAutoSwapBay ? 1 : -1;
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
      const canPlugInNow = Boolean(
        chosenTimeline &&
          chosenTimeline.isHardwareFreeNow &&
          !chosenTimeline.consumedNow &&
          chosenStartMs <= nowMs + 1000
      );
      if (canPlugInNow && chosenTimeline) {
        chosenTimeline.consumedNow = true;
        readyToPlugInCount += 1;
      }

      projectedPendingItems.push({
        sessionId: this.resolveBookingCode(r),
        reservationId: r.id,
        vehicleId: r.vehicleId ?? '',
        vehicleCode: r.vehicle?.code ?? r.vehicleLabel ?? 'UNKNOWN',
        vehicleCategory: pendingCategory,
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
        isForced: entry.isForced,
        priorityScore: entry.score.priorityScore,
        priorityReason: entry.score.priorityReason,
        rank,
        isTopEligible: canPlugInNow,
        canPlugInNow,
        departureTime: entry.depTime ? formatIsoWithOffset(entry.depTime, '+07:00') : null,
        scheduledStartTime: formatIsoWithOffset(nextStart, '+07:00'),
        scheduledEndTime: formatIsoWithOffset(nextEnd, '+07:00'),
        createdAt: formatIsoWithOffset(new Date(r.createdAt), '+07:00'),
        startedAt: null,
      });
    }

    // Compute live physics progress and Hub Dynamic Power Sharing projection across all active sessions (HUB_VEHICLE + MY_EV)
    const activeScoreByResId = new Map<
      string,
      { curBat: number; depTime: Date | null; score: ReturnType<typeof computeFleetQueuePriority> }
    >();
    const activePowerInputs: HubPowerSessionInput[] = activeRebalanceRecords.map((rec) => {
      const r = rec.reservation;
      const category =
        rec.vehicleType?.category ??
        rec.linkedParking?.vehicleCategory ??
        rec.space?.allowedVehicleType ??
        null;
      const capacityKwh = resolveBatteryCapacityKwh(category, rec.vehicleType?.batteryCapacityKwh);
      const progress = this.computeSessionProgress(r, rec.session, capacityKwh, now);
      let priorityScore: number | null = null;
      let isBelowThreshold = false;
      if (r.source === 'HUB_VEHICLE') {
        const depTime = resolveDepartureTime(r);
        const score = computeFleetQueuePriority(
          {
            batteryPercent: progress.nextSocPercent,
            departureTime: depTime,
            createdAt: new Date(r.createdAt),
            isForced: Boolean(r.isForced),
          },
          policy,
          now
        );
        priorityScore = score.priorityScore;
        isBelowThreshold = score.isBelowThreshold;
        activeScoreByResId.set(r.id, { curBat: progress.nextSocPercent, depTime, score });
      }
      return {
        reservationId: r.id,
        source: String(r.source ?? 'MY_EV'),
        vehicleCategory: category,
        chargerMaxPowerKw: rec.charger?.maxPowerKw ?? 7.0,
        vehicleMaxChargingPowerKw: rec.vehicleType?.maxChargingPowerKw ?? null,
        isForced: Boolean(r.isForced),
        isBelowThreshold,
        priorityScore,
      };
    });

    const powerSnapshot = allocateHubChargingPower(hub.maxHubPowerKw ?? 40.0, activePowerInputs);

    const activeItems: FleetQueueItemDto[] = activeRecords.map((r) => {
      const startBat = r.batteryStart ?? Math.round(r.vehicle?.currentBatterySoc ?? 0);
      const targetBat = r.targetBattery ?? chargingPolicy.targetBattery;
      const session = r.session ?? null;
      const vt = r.vehicle?.vehicleTypeId
        ? (vehicleTypeById.get(r.vehicle.vehicleTypeId) ?? null)
        : null;
      const capacityKwh = resolveBatteryCapacityKwh(
        vt?.category ?? r.space?.allowedVehicleType,
        vt?.batteryCapacityKwh
      );

      let curBat = session?.currentBattery ?? startBat;
      if (session?.status === ChargingSessionStatus.CHARGING) {
        curBat =
          activeScoreByResId.get(r.id)?.curBat ??
          this.computeSessionProgress(r, session, capacityKwh, now).nextSocPercent;
      }

      const cached = activeScoreByResId.get(r.id);
      const depTime = cached?.depTime ?? resolveDepartureTime(r);
      const isForced = Boolean(r.isForced);
      const score =
        cached?.score ??
        computeFleetQueuePriority(
          {
            batteryPercent: curBat,
            departureTime: depTime,
            createdAt: new Date(r.createdAt),
            isForced,
          },
          policy,
          now
        );

      const alloc = powerSnapshot.allocations.get(r.id);
      return {
        sessionId: this.resolveBookingCode(r),
        reservationId: r.id,
        vehicleId: r.vehicleId ?? '',
        vehicleCode: r.vehicle?.code ?? r.vehicleLabel ?? 'UNKNOWN',
        vehicleCategory: vt?.category ?? r.space?.allowedVehicleType ?? null,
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
        batteryCapacityKwh: capacityKwh,
        totalEnergyKwh: session?.totalEnergyKwh ?? 0,
        batteryCheckpointAt: session
          ? new Date(session.updatedAt ?? session.startedAt).toISOString()
          : null,
        simulationSpeedMultiplier: chargingPolicy.simulationSpeedMultiplier,
        appliedPolicyId: r.appliedPolicyId ?? policy.id,
        isForced,
        allocatedPowerKw: alloc?.allocatedPowerKw ?? r.allocatedPowerKw,
        hardwareCapKw: alloc?.hardwareCapKw,
        isThrottled: alloc?.isThrottled ?? false,
        isPriorityHold: alloc?.isPriorityHold ?? false,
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

    const activeChargerIds = new Set(
      activeRebalanceRecords.map((rec) => rec.reservation.chargingPointId)
    );
    const pendingVehicleIds = new Set(
      scoredPending.map((entry) => entry.raw.vehicleId).filter((id): id is string => Boolean(id))
    );
    const baysAwaitingClear: BayAwaitingClearDto[] = [];
    for (const charger of chargers) {
      if (!charger.parkingSpaceId) continue;
      if (activeChargerIds.has(charger.id)) continue;
      const space = spaceById.get(charger.parkingSpaceId);
      if (!space) continue;
      const occupant = occupantBySpaceId.get(space.id);
      if (
        occupant &&
        !pendingVehicleIds.has(occupant.id) &&
        occupant.status !== VehicleStatus.CHARGING &&
        occupant.status !== VehicleStatus.IN_USE &&
        charger.status === ChargingPointStatus.OCCUPIED &&
        space.status === ParkingSpaceStatus.OCCUPIED
      ) {
        baysAwaitingClear.push({
          chargerId: charger.id,
          chargerCode: charger.code,
          slotId: space.id,
          slotNumber: space.slotNumber,
          vehicleId: occupant.id,
          vehicleCode: occupant.code,
          vehicleStatus: occupant.status,
        });
      }
    }

    const recommendedNext = projectedPendingItems.find((item) => item.canPlugInNow) ?? null;

    return {
      hubId: hub.id,
      appliedPolicy: {
        id: policy.id,
        name: policy.name,
        priority: policy.priority,
        minimumVehicleBatteryPercent: policy.minimumVehicleBatteryPercent,
      },
      maxHubPowerKw: powerSnapshot.maxHubPowerKw,
      totalRequestedPowerKw: powerSnapshot.totalRequestedPowerKw,
      totalAllocatedPowerKw: powerSnapshot.totalAllocatedPowerKw,
      isPowerSharingActive: powerSnapshot.isPowerSharingActive,
      activeChargingCount: activeRebalanceRecords.length,
      usableFleetChargersCount: fleetChargers.length,
      availableFleetChargersCount: immediateFreeChargersCount,
      canStartMoreSessions: immediateFreeChargersCount > 0,
      readyToPlugInCount,
      recommendedNextSessionId: recommendedNext?.sessionId ?? null,
      baysAwaitingClear,
      items: [...activeItems, ...projectedPendingItems],
    };
  }

  private async createSingleFleetRequestCore(
    dto: CreateFleetChargingRequestDto,
    options: { emitEvent: boolean; skipProject: boolean },
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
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

    const pendingDispatchIds = await this.chargingRepo.findPendingDispatchVehicleIds([vehicle.id]);
    const isPendingDispatchAtHub =
      pendingDispatchIds.has(vehicle.id) && vehicle.currentHubId === hub.id;

    if (
      vehicle.status === VehicleStatus.IN_USE ||
      vehicle.status === VehicleStatus.MAINTENANCE ||
      vehicle.status === VehicleStatus.RESERVED ||
      vehicle.status === VehicleStatus.CHARGING ||
      (vehicle.status === VehicleStatus.RELOCATING && !isPendingDispatchAtHub)
    ) {
      throw new ConflictError(
        `Vehicle ${vehicle.code} cannot be queued from status ${vehicle.status}.`,
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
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

    const [policy, vehicleTypes] = await Promise.all([
      this.resolveEffectivePolicy(hub.id, now),
      this.chargingRepo.findVehicleTypes(),
    ]);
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

    const vt = vehicleTypes.find((t) => t.id === vehicle.vehicleTypeId) ?? null;

    // Prefer the charger on the bay the vehicle is already parked at (e.g., Smart Return Routing)
    let parkedChargerSpace: ParkingSpace | null = null;
    const parkedCharger = vehicle.currentParkingSpaceId
      ? operationalChargers.find((c) => c.parkingSpaceId === vehicle.currentParkingSpaceId) ?? null
      : null;
    if (parkedCharger && parkedCharger.parkingSpaceId) {
      const candidateSpace = await this.chargingRepo.findParkingSpaceById(parkedCharger.parkingSpaceId);
      if (this.isBayCompatibleForFleetVehicle(parkedCharger, candidateSpace, vt?.category ?? null)) {
        parkedChargerSpace = candidateSpace;
      }
    }

    const scheduledSlot =
      parkedCharger && parkedChargerSpace
        ? {
            charger: parkedCharger,
            space: parkedChargerSpace,
            portNumber: Math.max(
              1,
              chargers.findIndex((c) => c.id === parkedCharger.id) + 1
            ),
            startTime: now,
            endTime: addMinutes(now, ChargingService.FLEET_DEFAULT_HOLD_MINUTES),
          }
        : await this.findEarliestFleetChargingSlot(
            chargers,
            operationalChargers,
            now,
            ChargingService.FLEET_DEFAULT_HOLD_MINUTES,
            vt?.category ?? null
          );
    const targetCharger = scheduledSlot.charger;
    const portNumber = scheduledSlot.portNumber;
    const bookingCode = await this.generateUniqueFleetCode();
    const targetBattery = dto.targetBattery ?? chargingPolicy.targetBattery;
    const hardwareCapKw = resolveHardwareCapKw(targetCharger.maxPowerKw, vt?.maxChargingPowerKw);
    const isForced = Boolean(dto.force);
    const nextVehicleStatus = isPendingDispatchAtHub
      ? VehicleStatus.RELOCATING
      : VehicleStatus.UNAVAILABLE;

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
      isForced,
      allocatedPowerKw: hardwareCapKw,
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
      nextVehicleStatus,
    });

    if (!options.skipProject) {
      const queueSnapshot = await this.projectFleetQueueForHub(hub.id, now);
      const createdItem = queueSnapshot.items.find((i) => i.reservationId === created.id);
      if (createdItem) {
        if (options.emitEvent) {
          this.emitFleetQueueEvent(hub.id, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, createdItem);
        }
        return createdItem;
      }
    }

    const space =
      scheduledSlot.space ??
      (targetCharger.parkingSpaceId
        ? await this.parkingRepo.findParkingSpaceById(targetCharger.parkingSpaceId)
        : null);
    const fallbackScore = computeFleetQueuePriority(
      { batteryPercent: Math.round(batterySoc), departureTime: null, createdAt: now, isForced },
      policy,
      now
    );

    const item: FleetQueueItemDto = {
      sessionId: this.resolveBookingCode(created),
      reservationId: created.id,
      vehicleId: vehicle.id,
      vehicleCode: vehicle.code,
      vehicleCategory: vt?.category ?? null,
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
      isForced,
      priorityScore: fallbackScore.priorityScore,
      priorityReason: fallbackScore.priorityReason,
      scheduledStartTime: formatIsoWithOffset(created.startTime, '+07:00'),
      scheduledEndTime: formatIsoWithOffset(created.endTime, '+07:00'),
      createdAt: formatIsoWithOffset(created.createdAt, '+07:00'),
      startedAt: null,
    };

    if (options.emitEvent) {
      this.emitFleetQueueEvent(hub.id, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, item);
    }
    return item;
  }

  /**
   * Internal / Hub Operator trigger to queue a shared HUB_VEHICLE for charging when battery falls
   * below SmartChargingPolicy threshold. Performs O(1) single INSERT into PostgreSQL.
   */
  async createFleetChargingRequest(
    dto: CreateFleetChargingRequestDto,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<FleetQueueItemDto> {
    return this.createSingleFleetRequestCore(
      dto,
      { emitEvent: true, skipProject: false },
      actor,
      now
    );
  }

  async createFleetChargingRequestsBatch(
    dto: BatchFleetChargingRequestDto,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<BatchFleetChargingResponseDto> {
    const hubId = this.resolveHubScope(dto.hubId, actor);
    const uniqueVehicleIds = [
      ...new Set((dto.vehicleIds ?? []).map((id) => String(id).trim()).filter(Boolean)),
    ];
    if (uniqueVehicleIds.length === 0) {
      throw new BadRequestError(
        'vehicleIds must contain at least one vehicle.',
        ChargingErrorCode.INVALID_POLICY_DATA
      );
    }

    const createdIds: string[] = [];
    const enqueuedFallback: FleetQueueItemDto[] = [];
    const skipped: Array<{ vehicleId: string; reason: string }> = [];

    for (const vehicleId of uniqueVehicleIds) {
      try {
        const item = await this.createSingleFleetRequestCore(
          {
            hubId,
            vehicleId,
            targetBattery: dto.targetBattery,
            force: dto.force,
          },
          { emitEvent: false, skipProject: true },
          actor,
          now
        );
        createdIds.push(item.reservationId);
        enqueuedFallback.push(item);
      } catch (err: any) {
        skipped.push({
          vehicleId,
          reason: err?.message || 'Unable to queue vehicle.',
        });
      }
    }

    let enqueued = enqueuedFallback;
    if (createdIds.length > 0) {
      const queueSnapshot = await this.projectFleetQueueForHub(hubId, now);
      const idSet = new Set(createdIds);
      const projected = queueSnapshot.items.filter((i) => idSet.has(i.reservationId));
      if (projected.length > 0) enqueued = projected;
      this.emitFleetQueueEvent(hubId, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, {
        action: 'batch_enqueued',
        count: createdIds.length,
        hubId,
      });
    }

    return { hubId, enqueued, skipped };
  }

  async listFleetQueue(
    requestedHubId?: string,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<FleetQueueResponseDto> {
    const hubId = this.resolveHubScope(requestedHubId, actor);
    return this.projectFleetQueueForHub(hubId, now);
  }

  private async executeFleetPlugInCore(
    reservation: ChargingReservation,
    options: {
      chargerId?: string | undefined;
      skipOrderCheck?: boolean | undefined;
      deferRebalance?: boolean | undefined;
      excludeChargerIds?: Set<string> | undefined;
    },
    now: Date
  ): Promise<{ bookingCode: string; chargerId: string; evictedVehicleId: string | null }> {
    const existingSession = await this.chargingRepo.findSessionByReservationId(reservation.id);
    if (existingSession || reservation.status !== ReservationStatus.PENDING) {
      throw new BadRequestError(
        `Fleet charging request cannot be started from status: ${reservation.status}`,
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }
    if (!reservation.vehicleId) {
      throw new BadRequestError(
        'Fleet charging request is missing vehicleId.',
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    const [vehicle, vehicleTypes, chargers] = await Promise.all([
      this.chargingRepo.findVehicleById(reservation.vehicleId),
      this.chargingRepo.findVehicleTypes(),
      this.chargingRepo.listChargersByHub(reservation.hubId),
    ]);
    const vehicleCategory =
      vehicle && vehicleTypes.find((t) => t.id === vehicle.vehicleTypeId)?.category;

    const windowEnd = addMinutes(now, ChargingService.FLEET_DEFAULT_HOLD_MINUTES);
    const spaceIds = chargers.map((c) => c.parkingSpaceId).filter((id): id is string => Boolean(id));
    const occupantBySpaceId = await this.chargingRepo.findParkedVehiclesBySpaceIds(spaceIds);

    const isSpaceAutoSwappable = (space: ParkingSpace): boolean => {
      if (space.status === ParkingSpaceStatus.AVAILABLE) return true;
      if (space.status !== ParkingSpaceStatus.OCCUPIED) return false;
      const occ = occupantBySpaceId.get(space.id);
      return Boolean(occ && occ.status !== VehicleStatus.CHARGING && occ.status !== VehicleStatus.IN_USE);
    };

    let chosenCharger: ChargingPoint | null = null;
    if (options.chargerId) {
      const explicit = await this.chargingRepo.findChargerById(options.chargerId);
      if (!explicit || explicit.hubId !== reservation.hubId) {
        throw new NotFoundError(
          `Charger '${options.chargerId}' not found at hub '${reservation.hubId}'`,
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

      // Pass 0: already parked on a compatible charger bay; Pass 1: AVAILABLE bay; Pass 2: Auto-Swap finished bay
      const parkedBayCharger = vehicle?.currentParkingSpaceId
        ? candidates.find((c) => c.parkingSpaceId === vehicle.currentParkingSpaceId) ?? null
        : null;
      const orderedCandidates = parkedBayCharger
        ? [parkedBayCharger, ...candidates.filter((c) => c.id !== parkedBayCharger.id)]
        : candidates;

      for (const allowAutoSwap of [false, true]) {
        for (const candidate of orderedCandidates) {
          if (options.excludeChargerIds?.has(candidate.id)) continue;
          if (!candidate.parkingSpaceId) continue;
          const space = await this.chargingRepo.findParkingSpaceById(candidate.parkingSpaceId);
          if (!this.isBayCompatibleForFleetVehicle(candidate, space, vehicleCategory)) continue;
          if (!allowAutoSwap && space!.status !== ParkingSpaceStatus.AVAILABLE) continue;
          if (allowAutoSwap && !isSpaceAutoSwappable(space!)) continue;

          const [chOverlap, pkOverlap] = await Promise.all([
            this.chargingRepo.findOverlappingReservationsForCharger(
              candidate.id,
              now,
              windowEnd,
              this.resolveBookingCode(reservation),
              { ignoreFleetPending: true }
            ),
            this.chargingRepo.findOverlappingParkingForSpace(space!.id, now, windowEnd),
          ]);
          if (chOverlap.length === 0 && pkOverlap.length === 0) {
            chosenCharger = candidate;
            break;
          }
        }
        if (chosenCharger) break;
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
      targetSpace.allocationType === SpaceAllocationType.PRIVATE_ONLY ||
      !isSpaceAutoSwappable(targetSpace)
    ) {
      throw new ConflictError(
        `Charger ${chosenCharger.code} parking bay is not free or not allocated for shared fleet charging.`,
        ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
      );
    }
    if (vehicleCategory && targetSpace.allowedVehicleType !== vehicleCategory) {
      throw new ConflictError(
        `Charger bay ${targetSpace.slotNumber} accepts ${targetSpace.allowedVehicleType}, incompatible with ${vehicle?.code ?? 'vehicle'} (${vehicleCategory}).`,
        ChargingErrorCode.NO_COMPATIBLE_PORT_AT_HUB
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

    if (!options.skipOrderCheck) {
      const queueView = await this.projectFleetQueueForHub(reservation.hubId, now);
      const queueEntry = queueView.items.find((i) => i.reservationId === reservation.id);
      if (!queueView.canStartMoreSessions || !queueEntry?.canPlugInNow) {
        throw new ConflictError(
          `Vehicle cannot be plugged in out of policy order (only top ${queueView.availableFleetChargersCount} ranked compatible vehicle(s) can plug in now).`,
          ChargingErrorCode.CHARGING_PORTS_FULL
        );
      }
    }

    const currentOccupant = occupantBySpaceId.get(targetSpace.id) ?? null;
    const evictOccupantVehicleId =
      currentOccupant && currentOccupant.id !== reservation.vehicleId ? currentOccupant.id : null;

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
      evictOccupantVehicleId,
      windowEnd,
      newChargingSession: newSession,
    });

    const bookingCode = this.resolveBookingCode(reservation);
    if (!options.deferRebalance) {
      await this.rebalanceHubChargingPower(reservation.hubId, now);
      this.emitFleetQueueEvent(reservation.hubId, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, {
        sessionId: bookingCode,
        status: ChargingSessionStatus.CHARGING,
        swappedOutVehicleId: evictOccupantVehicleId,
      });
      this.emitChargingRealtime(reservation.hubId, {
        action: 'fleet_plugged_in',
        sessionId: bookingCode,
        chargerId: chosenCharger.id,
      });
    }

    return {
      bookingCode,
      chargerId: chosenCharger.id,
      evictedVehicleId: evictOccupantVehicleId,
    };
  }

  async plugInFleetSession(
    idOrCode: string,
    dto?: FleetPlugInRequestDto,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<ChargingSessionDetailDto> {
    this.assertHubOperatorPhysicalAction(actor, 'plug in fleet vehicles');
    const reservation = await this.chargingRepo.findReservationByIdOrCode(idOrCode);
    if (!reservation || reservation.source !== 'HUB_VEHICLE') {
      throw new NotFoundError(
        `Fleet charging request '${idOrCode}' not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    this.resolveHubScope(reservation.hubId, actor);

    const { bookingCode } = await this.executeFleetPlugInCore(
      reservation,
      { chargerId: dto?.chargerId, skipOrderCheck: false, deferRebalance: false },
      now
    );

    return this.getSessionDetail(bookingCode, actor, now);
  }

  async plugInFleetSessionsBatch(
    dto: BatchFleetPlugInRequestDto,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<BatchFleetPlugInResponseDto> {
    this.assertHubOperatorPhysicalAction(actor, 'plug in fleet vehicles');
    const hubId = this.resolveHubScope(dto.hubId, actor);
    const queueView = await this.projectFleetQueueForHub(hubId, now);
    const pendingItems = queueView.items.filter((i) => i.status === 'PENDING');

    const requestedIds = Array.isArray(dto.sessionIds)
      ? [...new Set(dto.sessionIds.map((s) => String(s).trim()).filter(Boolean))]
      : [];

    const skipped: Array<{ sessionId: string; reason: string }> = [];
    let orderedCandidates = pendingItems.filter((i) => i.canPlugInNow);

    if (requestedIds.length > 0) {
      const requestedSet = new Set(requestedIds);
      const pendingByCode = new Map(pendingItems.map((i) => [i.sessionId, i]));
      for (const reqId of requestedIds) {
        if (!pendingByCode.has(reqId)) {
          skipped.push({
            sessionId: reqId,
            reason: 'Queue entry not found or not in PENDING status.',
          });
        }
      }
      orderedCandidates = pendingItems.filter((i) => requestedSet.has(i.sessionId));
    }

    const usedChargerIds = new Set<string>();
    const pluggedBookingCodes: string[] = [];

    for (const candidate of orderedCandidates) {
      const reservation = await this.chargingRepo.findReservationByIdOrCode(candidate.sessionId);
      if (!reservation) {
        skipped.push({ sessionId: candidate.sessionId, reason: 'Reservation not found.' });
        continue;
      }
      try {
        const res = await this.executeFleetPlugInCore(
          reservation,
          {
            skipOrderCheck: true,
            deferRebalance: true,
            excludeChargerIds: usedChargerIds,
          },
          now
        );
        usedChargerIds.add(res.chargerId);
        pluggedBookingCodes.push(res.bookingCode);
      } catch (err: any) {
        skipped.push({
          sessionId: candidate.sessionId,
          reason: err?.message || 'Unable to plug in vehicle.',
        });
      }
    }

    if (pluggedBookingCodes.length > 0) {
      await this.rebalanceHubChargingPower(hubId, now);
      this.emitFleetQueueEvent(hubId, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, {
        action: 'batch_plugged_in',
        count: pluggedBookingCodes.length,
        hubId,
      });
      this.emitChargingRealtime(hubId, {
        action: 'fleet_batch_plugged_in',
        hubId,
        count: pluggedBookingCodes.length,
      });
    }

    const pluggedIn = await Promise.all(
      pluggedBookingCodes.map((code) => this.getSessionDetail(code, actor, now))
    );

    return { hubId, pluggedIn, skipped };
  }

  async stopFleetSession(
    idOrCode: string,
    dto?: FleetStopRequestDto,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<StopChargingResponseDto> {
    this.assertHubOperatorPhysicalAction(actor, 'stop fleet charging sessions');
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

    const [policy, vehicle, vehicleTypes, pendingDispatchIds, charger] = await Promise.all([
      this.resolveEffectivePolicy(reservation.hubId, now),
      reservation.vehicleId ? this.chargingRepo.findVehicleById(reservation.vehicleId) : null,
      this.chargingRepo.findVehicleTypes(),
      reservation.vehicleId
        ? this.chargingRepo.findPendingDispatchVehicleIds([reservation.vehicleId])
        : Promise.resolve(new Set<string>()),
      this.chargingRepo.findChargerById(reservation.chargingPointId),
    ]);

    const vt = vehicle
      ? (vehicleTypes.find((t) => t.id === vehicle.vehicleTypeId) ?? null)
      : null;
    const spaceId = charger?.parkingSpaceId ?? null;
    const space = spaceId ? await this.chargingRepo.findParkingSpaceById(spaceId) : null;
    const batteryCapacityKwh = resolveBatteryCapacityKwh(
      vt?.category ?? space?.allowedVehicleType,
      vt?.batteryCapacityKwh
    );

    const progress = this.computeSessionProgress(reservation, session, batteryCapacityKwh, now);
    const totalElapsedMs = Math.max(0, now.getTime() - new Date(session.startedAt).getTime());
    const chargedDurationMinutes = Math.max(1, Math.round(totalElapsedMs / 60_000));
    const totalEnergyKwh = Number(progress.nextTotalEnergyKwh.toFixed(2));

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
      finalBattery = progress.nextSocPercent;
    }

    const nextVehicleStatus =
      reservation.vehicleId && pendingDispatchIds.has(reservation.vehicleId)
        ? VehicleStatus.RELOCATING
        : finalBattery >= policy.minimumVehicleBatteryPercent
          ? VehicleStatus.AVAILABLE
          : VehicleStatus.UNAVAILABLE;

    // Phase 1 Unified Post-Charge Completion:
    // Keep vehicle parked in currentParkingSpaceId and ParkingSpace + ChargingPoint OCCUPIED
    // until physically moved via Clear Bay, Auto-Swap, or Student Pickup.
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
      nextVehicleParkingSpaceId: spaceId,
      nextParkingStatus: spaceId ? ParkingSpaceStatus.OCCUPIED : ParkingSpaceStatus.AVAILABLE,
      nextChargerStatus: ChargingPointStatus.OCCUPIED,
    });

    await this.rebalanceHubChargingPower(reservation.hubId, now);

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
      finalBattery,
      parkingSpaceStatus: ParkingSpaceStatus.OCCUPIED,
      chargingPointStatus: ChargingPointStatus.OCCUPIED,
      message: `Charging stopped for ${vehicle?.code ?? code} (${finalBattery}%) at ${charger?.code ?? reservation.chargingPointId}; bay remains OCCUPIED until physically moved or auto-swapped.`,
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
    this.emitChargingRealtime(reservation.hubId, completedPayload);

    return {
      sessionId: code,
      status: 'COMPLETED',
      parkingReleased: false,
      finalBattery,
      chargedDurationMinutes,
      totalEnergyKwh,
      endedAt: formatIsoWithOffset(now, '+07:00'),
    };
  }

  /**
   * Phase 2 Explicit Operator Clear Bay:
   * Physically moves a completed fleet bike from the charging bay back to the Hub general pool
   * (`currentParkingSpaceId = null`) and updates [ParkingSpace, ChargingPoint] to AVAILABLE or RESERVED.
   */
  async clearChargingBay(
    chargerId: string,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<ClearBayResponseDto> {
    this.assertHubOperatorPhysicalAction(actor, 'clear charging bays');
    const charger = await this.chargingRepo.findChargerById(chargerId);
    if (!charger) {
      throw new NotFoundError(
        `Charging point '${chargerId}' not found`,
        ChargingErrorCode.CHARGING_POINT_NOT_FOUND
      );
    }

    this.resolveHubScope(charger.hubId, actor);

    const activeAtHub = await this.chargingRepo.findActiveChargingForRebalance(charger.hubId);
    const activeOnCharger = activeAtHub.find((r) => r.reservation.chargingPointId === charger.id);
    if (activeOnCharger) {
      throw new ConflictError(
        `Charger ${charger.code} currently has an active charging session (${this.resolveBookingCode(activeOnCharger.reservation)}). Stop charging before clearing bay.`,
        ChargingErrorCode.ACTIVE_SESSION_EXISTS
      );
    }

    const spaceId = charger.parkingSpaceId ?? null;
    const space = spaceId ? await this.parkingRepo.findParkingSpaceById(spaceId) : null;
    const occupantMap = spaceId
      ? await this.chargingRepo.findParkedVehiclesBySpaceIds([spaceId])
      : new Map<string, Vehicle>();
    const occupant = spaceId ? (occupantMap.get(spaceId) ?? null) : null;

    if (occupant && (occupant.status === VehicleStatus.CHARGING || occupant.status === VehicleStatus.IN_USE)) {
      throw new ConflictError(
        `Vehicle ${occupant.code} in bay ${space?.slotNumber ?? spaceId} is currently ${occupant.status}.`,
        ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
      );
    }

    if (space && !occupant && space.status === ParkingSpaceStatus.OCCUPIED) {
      const pkOverlaps = await this.chargingRepo.findOverlappingParkingForSpace(
        space.id,
        now,
        addMinutes(now, 5)
      );
      if (pkOverlaps.some((p) => p.status === ReservationStatus.CHECKED_IN)) {
        throw new ConflictError(
          `Parking bay ${space.slotNumber} is currently occupied by an active student parking session.`,
          ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT
        );
      }
    }

    const released = spaceId
      ? await this.resolveNextSlotReleaseStatuses(spaceId, now)
      : {
          nextParkingStatus: ParkingSpaceStatus.AVAILABLE,
          nextChargerStatus: ChargingPointStatus.AVAILABLE,
        };

    await this.chargingRepo.clearChargingBayTx({
      vehicleId: occupant?.id ?? null,
      chargingPointId: charger.id,
      parkingSpaceId: spaceId,
      nextParkingStatus: released.nextParkingStatus,
      nextChargerStatus: released.nextChargerStatus,
    });

    this.emitFleetQueueEvent(charger.hubId, SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED, {
      action: 'bay_cleared',
      chargerId: charger.id,
      clearedVehicleId: occupant?.id ?? null,
    });
    this.emitChargingRealtime(charger.hubId, {
      action: 'bay_cleared',
      chargerId: charger.id,
      slotId: spaceId,
    });

    return {
      chargerId: charger.id,
      chargerCode: charger.code,
      slotId: space?.id ?? null,
      slotNumber: space?.slotNumber ?? null,
      clearedVehicleId: occupant?.id ?? null,
      clearedVehicleCode: occupant?.code ?? null,
      nextParkingStatus: released.nextParkingStatus,
      nextChargerStatus: released.nextChargerStatus,
    };
  }

  async cancelFleetQueueItem(
    idOrCode: string,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<CancelFleetQueueResponseDto> {
    this.assertHubOperatorPhysicalAction(actor, 'remove queued fleet vehicles');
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

    const [vehicle, policy, pendingDispatchIds] = await Promise.all([
      this.chargingRepo.findVehicleById(reservation.vehicleId),
      this.resolveEffectivePolicy(reservation.hubId, now),
      this.chargingRepo.findPendingDispatchVehicleIds([reservation.vehicleId]),
    ]);

    const currentSoc = vehicle?.currentBatterySoc ?? reservation.batteryStart ?? 0;
    const nextVehicleStatus = pendingDispatchIds.has(reservation.vehicleId)
      ? VehicleStatus.RELOCATING
      : currentSoc >= policy.minimumVehicleBatteryPercent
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

  async getHubMinimumBatteryPercent(
    hubId: string,
    now: Date = systemClock.now()
  ): Promise<number> {
    const policy = await this.resolveEffectivePolicy(hubId, now);
    return policy.minimumVehicleBatteryPercent;
  }

  async getTripAutoChargingSummary(
    vehicleId: string,
    hubId: string,
    endBatterySoc: number,
    tripEndTime: Date
  ): Promise<TripAutoChargingSummaryDto | null> {
    const [active, policy] = await Promise.all([
      this.chargingRepo.findActiveReservationByContext({ vehicleId }),
      this.resolveEffectivePolicy(hubId, tripEndTime),
    ]);
    if (!active || active.source !== 'HUB_VEHICLE' || active.hubId !== hubId) {
      return null;
    }
    const charger = await this.chargingRepo.findChargerById(active.chargingPointId);
    const space = charger?.parkingSpaceId
      ? await this.parkingRepo.findParkingSpaceById(charger.parkingSpaceId)
      : null;
    return {
      triggered: true,
      sessionId: this.resolveBookingCode(active),
      chargerCode: charger?.code ?? active.chargingPointId,
      slotNumber: space?.slotNumber ?? null,
      scheduledStartTime: formatIsoWithOffset(new Date(active.startTime), '+07:00'),
      endBatterySoc,
      thresholdPercent: policy.minimumVehicleBatteryPercent,
      appliedPolicyName: policy.name,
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
    now: Date = systemClock.now()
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
    now: Date = systemClock.now()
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
