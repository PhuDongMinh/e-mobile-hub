import { Role, TripStatus } from '@e-mobile-hub/shared/domain/enum';
import {
  HubErrorCode,
  SystemErrorCode,
  TripErrorCode,
} from '@e-mobile-hub/shared/domain/error-codes';
import { AuthUserPayload } from '../../../core/auth/auth.middleware.js';
import { chargingPolicy, config } from '../../../core/configs/config.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../../../core/errors/app.error.js';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import { eventBus } from '../../../core/events/EventBus.js';
// ADDED: Use shared accelerated systemClock for trip duration & return timestamps
import { systemClock } from '../../../core/time/system-clock.js';
import type { VehicleChargingHook } from '../../vehicles/vehicle.service.js';
import type { Hub } from '../../hubs/hub.model.js';
import { ITripRepository, TripRecord } from './repository/trips.repo.js';
import {
  ActiveTripResponseDto,
  ConfirmReturnRequestDto,
  ReturnChecksResponseDto,
  TripAutoChargingSummaryDto,
  TripSummaryResponseDto,
} from './trip.dto.js';

function calculateDistanceKm(
  lat1?: number | null,
  lon1?: number | null,
  lat2?: number | null,
  lon2?: number | null,
  elapsedMinutes: number = 15
): number {
  if (lat1 != null && lon1 != null && lat2 != null && lon2 != null) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const straightKm = R * c;
    if (straightKm > 0.2) {
      return Math.max(0.2, Math.round(straightKm * 1.3 * 10) / 10);
    }
  }
  return Math.max(0.1, Math.round(elapsedMinutes * 0.1 * 10) / 10);
}

/** Khoảng cách (mét) giữa 2 toạ độ trên mặt cầu. */
function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

/** Kết quả kiểm tra vị trí + khóa xe, dùng chung cho return-checks và confirmReturn. */
interface ReturnEvaluation {
  returnHub: Hub;
  isPositionAvailable: boolean;
  distanceToHubM: number | null;
  isWithinReturnZone: boolean;
  isVehicleLocked: boolean;
}

function toTripSummaryDto(trip: TripRecord): TripSummaryResponseDto {
  const durationMinutes = trip.endTime
    ? Math.max(
        1,
        Math.round(
          (new Date(trip.endTime).getTime() - new Date(trip.startTime).getTime()) / 60000
        )
      )
    : Math.max(
        0,
        Math.floor((systemClock.nowMs() - new Date(trip.startTime).getTime()) / 60000)
      );

  const batteryUsed =
    trip.endBatterySoc != null
      ? Math.max(0, Math.round(trip.startBatterySoc - trip.endBatterySoc))
      : Math.max(0, Math.round(durationMinutes / 2));

  const vehicleTypeName = trip.vehicle?.vehicleType?.name ?? 'E-Vehicle';
  const vehicleCode = trip.vehicle?.code ?? trip.vehicleId ?? 'EV';

  return {
    tripId: trip.id,
    status: trip.status,
    route: {
      pickUpHub: trip.startHub?.name ?? trip.startHubId,
      returnHub:
        trip.endHub?.name ?? (trip.status === TripStatus.ONGOING ? 'In Progress' : 'Returned'),
      startTime: new Date(trip.startTime).toISOString(),
      endTime: trip.endTime
        ? new Date(trip.endTime).toISOString()
        : systemClock.now().toISOString(),
    },
    summary: {
      durationMinutes,
      distanceKm: trip.distanceKm,
      batteryUsedPct: batteryUsed,
      vehicleId: vehicleCode,
    },
    pickupHub: {
      id: trip.startHub?.id ?? trip.startHubId,
      name: trip.startHub?.name ?? trip.startHubId,
    },
    returnHub: {
      id: trip.endHub?.id ?? trip.endHubId ?? '',
      name: trip.endHub?.name ?? 'Return Hub',
    },
    vehicle: {
      id: trip.vehicle?.id ?? trip.vehicleId ?? '',
      code: vehicleCode,
      label: `${vehicleTypeName} ${vehicleCode}`.trim(),
    },
    slot: trip.endParkingSpace?.slotNumber ?? null,
    durationMinutes,
    distanceKm: trip.distanceKm,
    batteryUsed,
    startedAt: new Date(trip.startTime).getTime(),
    endedAt: trip.endTime ? new Date(trip.endTime).getTime() : systemClock.nowMs(),
  };
}

export class TripsService {
  constructor(
    private readonly repo: ITripRepository,
    private readonly chargingHook?: Pick<
      VehicleChargingHook,
      'tryAutoChargeHubVehicle' | 'getHubMinimumBatteryPercent' | 'getTripAutoChargingSummary'
    >,
    private readonly returnZoneRadiusM: number = config.tracking.returnZoneRadiusM
  ) {}

  /**
   * Chỉ được trả xe tại hub đích của chuyến. Vị trí lấy từ dòng telemetry mới nhất của chuyến
   * (không dùng trạng thái in-memory của TrackingService); khóa lấy từ Vehicle.isLocked.
   */
  private async evaluateReturn(
    trip: TripRecord,
    requestedHubId?: string
  ): Promise<ReturnEvaluation> {
    const destinationHubId = trip.endHubId || trip.reservation?.destinationHubId || null;
    if (!destinationHubId) {
      throw new BadRequestError(
        'Trip has no destination hub, so it cannot be returned.',
        TripErrorCode.RETURN_HUB_NOT_FOUND
      );
    }

    const targetHubId = requestedHubId || destinationHubId;
    const returnHub = await this.repo.findHubById(targetHubId);
    if (!returnHub) {
      throw new NotFoundError(
        `Return Hub '${targetHubId}' not found`,
        HubErrorCode.HUB_NOT_FOUND
      );
    }
    if (returnHub.id !== destinationHubId) {
      throw new BadRequestError(
        `Vehicle can only be returned at the trip's destination hub '${destinationHubId}'.`,
        TripErrorCode.WRONG_RETURN_HUB,
        { destinationHubId, requestedHubId: returnHub.id }
      );
    }

    const vehicleId = trip.vehicleId ?? trip.reservation?.vehicleId ?? null;
    const [position, locked] = vehicleId
      ? await Promise.all([
          this.repo.findLatestTripPosition(trip.id, vehicleId),
          this.repo.findVehicleLockState(vehicleId),
        ])
      : [null, null];

    const distanceToHubM = position
      ? Math.round(
          haversineM(position.latitude, position.longitude, returnHub.latitude, returnHub.longitude) * 10
        ) / 10
      : null;

    return {
      returnHub,
      isPositionAvailable: position !== null,
      distanceToHubM,
      isWithinReturnZone: distanceToHubM !== null && distanceToHubM <= this.returnZoneRadiusM,
      isVehicleLocked: locked === true,
    };
  }

  private computeReturnMetrics(
    trip: TripRecord,
    returnHub: { latitude: number; longitude: number },
    now: Date,
    explicitEndBatterySoc?: number
  ) {
    const elapsedMinutes = Math.max(
      1,
      Math.round((now.getTime() - new Date(trip.startTime).getTime()) / 60000)
    );
    const distanceKm = calculateDistanceKm(
      trip.startHub?.latitude,
      trip.startHub?.longitude,
      returnHub.latitude,
      returnHub.longitude,
      elapsedMinutes
    );

    const maxRangeKm =
      trip.vehicle?.vehicleType?.maxRangeKm && trip.vehicle.vehicleType.maxRangeKm > 0
        ? trip.vehicle.vehicleType.maxRangeKm
        : 50;
    const distanceBatteryUsed = Math.round((distanceKm / maxRangeKm) * 100);
    const timeBatteryUsed = Math.round(elapsedMinutes / 2);
    const calculatedBatteryUsed = Math.min(
      trip.startBatterySoc,
      Math.max(2, distanceBatteryUsed, timeBatteryUsed)
    );
    const simulatedSoc =
      explicitEndBatterySoc !== undefined && Number.isFinite(Number(explicitEndBatterySoc))
        ? Math.max(4, Math.min(100, Math.round(Number(explicitEndBatterySoc))))
        : undefined;
    const endBatterySoc =
      simulatedSoc !== undefined
        ? simulatedSoc
        : Math.max(5, Math.round(trip.startBatterySoc - calculatedBatteryUsed));

    return { elapsedMinutes, distanceKm, endBatterySoc };
  }

  private assertTripOwnership(trip: TripRecord, actor?: AuthUserPayload): void {
    if (actor?.role === Role.STUDENT && trip.userId && trip.userId !== actor.id) {
      throw new ForbiddenError(
        'You do not have permission to access or modify this trip.',
        SystemErrorCode.FORBIDDEN
      );
    }
  }

  async getActiveTrip(
    userIdOrActor: string | AuthUserPayload
  ): Promise<ActiveTripResponseDto | null> {
    const userId =
      typeof userIdOrActor === 'string' ? userIdOrActor : userIdOrActor.id;
    const trip = await this.repo.findActiveByUserId(userId);
    if (!trip) return null;

    const elapsedMinutes = Math.max(
      0,
      Math.floor((systemClock.nowMs() - new Date(trip.startTime).getTime()) / 60000)
    );
    const batteryUsed = Math.round(elapsedMinutes / 2);
    const currentBattery = Math.max(5, Math.round((trip.startBatterySoc ?? 100) - batteryUsed));

    const vehicleTypeName = trip.vehicle?.vehicleType?.name ?? 'E-Vehicle';
    const vehicleCode = trip.vehicle?.code ?? 'EV';
    const destHub = trip.endHub ?? trip.reservation?.destinationHub ?? null;

    return {
      tripId: trip.id,
      vehicle: {
        id: trip.vehicle?.id ?? trip.vehicleId ?? '',
        code: vehicleCode,
        type: vehicleTypeName,
        label: `${vehicleTypeName} ${vehicleCode}`,
        currentBatteryPct: currentBattery,
      },
      startLocation: trip.startHub?.name ?? trip.startHubId,
      pickupHub: {
        id: trip.startHub?.id ?? trip.startHubId,
        name: trip.startHub?.name ?? trip.startHubId,
        ...(trip.startHub?.latitude !== undefined
          ? { latitude: trip.startHub.latitude }
          : {}),
        ...(trip.startHub?.longitude !== undefined
          ? { longitude: trip.startHub.longitude }
          : {}),
      },
      destinationHub: destHub
        ? {
            id: destHub.id,
            name: destHub.name,
            latitude: destHub.latitude,
            longitude: destHub.longitude,
          }
        : null,
      startTime: new Date(trip.startTime).toISOString(),
      startedAt: new Date(trip.startTime).getTime(),
      elapsedTimeMinutes: elapsedMinutes,
      currentBattery,
      status: trip.status,
    };
  }

  async listTrips(
    actor?: AuthUserPayload,
    userId?: string,
    status?: string
  ): Promise<TripSummaryResponseDto[]> {
    const effectiveUserId = actor?.role === Role.STUDENT ? actor.id : userId;
    const parsedStatus = status
      ? (status.trim().toUpperCase() as TripStatus)
      : undefined;

    const trips = await this.repo.listDetailed({
      ...(effectiveUserId !== undefined ? { userId: effectiveUserId } : {}),
      ...(parsedStatus && Object.values(TripStatus).includes(parsedStatus)
        ? { status: parsedStatus }
        : {}),
    });

    return trips.map(toTripSummaryDto);
  }

  async getTripById(tripId: string, actor?: AuthUserPayload): Promise<TripSummaryResponseDto> {
    const trip = await this.repo.findByIdDetailed(tripId);
    if (!trip) {
      throw new NotFoundError(
        `Trip with ID '${tripId}' not found`,
        TripErrorCode.TRIP_NOT_FOUND
      );
    }
    this.assertTripOwnership(trip, actor);
    const summary = toTripSummaryDto(trip);
    if (
      trip.status === TripStatus.COMPLETED &&
      trip.vehicleId &&
      trip.endHubId &&
      this.chargingHook?.getTripAutoChargingSummary
    ) {
      try {
        const autoCharging = await this.chargingHook.getTripAutoChargingSummary(
          trip.vehicleId,
          trip.endHubId,
          trip.endBatterySoc ?? 0,
          trip.endTime ? new Date(trip.endTime) : systemClock.now()
        );
        if (autoCharging) {
          return { ...summary, autoCharging };
        }
      } catch {
        // Non-fatal hydration fallback
      }
    }
    return summary;
  }

  async checkReturnConditions(
    tripId: string,
    requestedHubId?: string,
    actor?: AuthUserPayload
  ): Promise<ReturnChecksResponseDto> {
    const trip = await this.repo.findByIdDetailed(tripId);
    if (!trip) {
      throw new NotFoundError(
        `Trip with ID '${tripId}' not found`,
        TripErrorCode.TRIP_NOT_FOUND
      );
    }
    this.assertTripOwnership(trip, actor);

    if (trip.status !== TripStatus.ONGOING) {
      throw new BadRequestError(
        `Trip is already ${trip.status}`,
        TripErrorCode.TRIP_NOT_ONGOING
      );
    }

    const {
      returnHub,
      isPositionAvailable,
      distanceToHubM,
      isWithinReturnZone,
      isVehicleLocked,
    } = await this.evaluateReturn(trip, requestedHubId);

    const now = systemClock.now();
    const { endBatterySoc } = this.computeReturnMetrics(trip, returnHub, now);
    const minBattery =
      (await this.chargingHook?.getHubMinimumBatteryPercent?.(returnHub.id, now)) ??
      chargingPolicy.priorityBattery;
    const preferCharger = endBatterySoc < minBattery;

    const [availableBays, allHubs] = await Promise.all([
      this.repo.findAvailableReturnSpaces(returnHub.id, trip.vehicle?.vehicleType?.category, {
        preferCharger,
      }),
      this.repo.listActiveHubs(),
    ]);

    const isParkingSpaceAvailable = availableBays.length > 0;
    const assignedParkingSlot = isParkingSpaceAvailable ? availableBays[0]!.slotNumber : null;
    const assignedParkingSpaceId = isParkingSpaceAvailable ? availableBays[0]!.id : null;
    // Không có vị trí => isWithinReturnZone = false nên không bao giờ sẵn sàng trả xe
    const isReadyToReturn = isWithinReturnZone && isParkingSpaceAvailable && isVehicleLocked;

    return {
      isWithinReturnZone,
      isPositionAvailable,
      distanceToHubM,
      returnZoneRadiusM: this.returnZoneRadiusM,
      returnHubId: returnHub.id,
      returnHubName: returnHub.name,
      isParkingSpaceAvailable,
      assignedParkingSlot,
      assignedParkingSpaceId,
      isVehicleLocked,
      isReadyToReturn,
      hubs: allHubs.map((h) => ({ id: h.id, name: h.name })),
    };
  }

  /**
   * UI-07: POST /api/v1/trips/:tripId/return
   * Completes trip inside an atomic Postgres transaction and triggers Hook 2
   * (tryAutoChargeHubVehicle) when remaining battery falls below threshold (< 30%).
   */
  async confirmReturn(
    tripId: string,
    dto: ConfirmReturnRequestDto,
    actor?: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<TripSummaryResponseDto> {
    const trip = await this.repo.findByIdDetailed(tripId);
    if (!trip) {
      throw new NotFoundError(
        `Trip with ID '${tripId}' not found`,
        TripErrorCode.TRIP_NOT_FOUND
      );
    }
    this.assertTripOwnership(trip, actor);

    if (trip.status !== TripStatus.ONGOING) {
      throw new BadRequestError(
        `Trip is not in ONGOING status (current: ${trip.status})`,
        TripErrorCode.TRIP_NOT_ONGOING
      );
    }

    // Chạy lại đúng các kiểm tra của return-checks phía server; không tin kết quả client gửi lên
    const { returnHub, isPositionAvailable, distanceToHubM, isWithinReturnZone, isVehicleLocked } =
      await this.evaluateReturn(trip, dto.returnHubId);
    if (!isWithinReturnZone) {
      throw new BadRequestError(
        isPositionAvailable
          ? `Vehicle is ${distanceToHubM} m from ${returnHub.name}; it must be within ${this.returnZoneRadiusM} m to return.`
          : 'Vehicle position is unavailable for this trip; it cannot be returned yet.',
        TripErrorCode.OUTSIDE_RETURN_ZONE,
        { isPositionAvailable, distanceToHubM, returnZoneRadiusM: this.returnZoneRadiusM }
      );
    }
    if (!isVehicleLocked) {
      throw new BadRequestError(
        'Vehicle is not locked. Lock the vehicle before returning it.',
        TripErrorCode.VEHICLE_NOT_LOCKED
      );
    }

    const { distanceKm, endBatterySoc } = this.computeReturnMetrics(
      trip,
      returnHub,
      now,
      dto.endBatterySoc
    );
    const minBattery =
      (await this.chargingHook?.getHubMinimumBatteryPercent?.(returnHub.id, now)) ??
      chargingPolicy.priorityBattery;
    const preferCharger = endBatterySoc < minBattery;

    const vehicleId = trip.vehicleId ?? trip.reservation?.vehicleId;
    if (!vehicleId) {
      throw new BadRequestError(
        'Trip is missing linked vehicleId',
        TripErrorCode.TRIP_NOT_FOUND
      );
    }

    const { trip: completedTrip } = await this.repo.confirmReturnTx({
      tripId: trip.id,
      reservationId: trip.reservationId,
      vehicleId,
      returnHubId: returnHub.id,
      preferredSpaceId: dto.parkingSpaceId || dto.parkingSlot,
      preferCharger,
      endTime: now,
      distanceKm,
      endBatterySoc,
    });

    // Hook 2: Always evaluate active SmartChargingPolicy threshold and queue HUB_VEHICLE if eligible
    let autoCharging: TripAutoChargingSummaryDto = {
      triggered: false,
      sessionId: null,
      chargerCode: null,
      slotNumber: null,
      scheduledStartTime: null,
      endBatterySoc,
      thresholdPercent: chargingPolicy.priorityBattery,
      appliedPolicyName: null,
    };
    if (this.chargingHook) {
      try {
        const hookResult = await this.chargingHook.tryAutoChargeHubVehicle(
          vehicleId,
          returnHub.id,
          now
        );
        autoCharging = {
          triggered: hookResult.queued,
          sessionId: hookResult.sessionId ?? null,
          chargerCode: hookResult.chargerCode ?? null,
          slotNumber: hookResult.slotNumber ?? null,
          scheduledStartTime: hookResult.scheduledStartTime ?? null,
          endBatterySoc,
          thresholdPercent: hookResult.thresholdPercent ?? chargingPolicy.priorityBattery,
          appliedPolicyName: hookResult.appliedPolicyName ?? null,
        };
      } catch (err) {
        console.warn(
          `[TripsService] Hook 2 auto-charge check failed for vehicle ${vehicleId} at ${returnHub.id}:`,
          err
        );
      }
    }

    // CHANGED: Use canonical SOCKET_EVENTS contract on trip completion
    eventBus?.emit?.(SOCKET_EVENTS.TRIP_COMPLETED, {
      hubId: returnHub.id,
      payload: {
        trip: completedTrip,
        vehicle: completedTrip.vehicle,
        returnHub,
      },
    });
    if (completedTrip.vehicle) {
      eventBus?.emit?.(SOCKET_EVENTS.VEHICLE_STATUS_CHANGED, {
        hubId: returnHub.id,
        payload: completedTrip.vehicle,
      });
    }
    eventBus?.emit?.(SOCKET_EVENTS.HUB_RESOURCES_UPDATED, { hubId: returnHub.id });

    return {
      ...toTripSummaryDto(completedTrip),
      autoCharging,
    };
  }

  async notifyHubFull(
    tripId: string,
    hubId: string,
    actor?: AuthUserPayload
  ): Promise<{ success: boolean; message: string }> {
    const trip = await this.repo.findByIdDetailed(tripId);
    if (!trip) {
      throw new NotFoundError(
        `Trip with ID '${tripId}' not found`,
        TripErrorCode.TRIP_NOT_FOUND
      );
    }
    this.assertTripOwnership(trip, actor);

    const hub = await this.repo.findHubById(hubId);
    if (!hub) {
      throw new NotFoundError(`Hub '${hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    eventBus?.emit?.('hub:fullAlert', { tripId, hubId: hub.id, hubName: hub.name });
    return {
      success: true,
      message: `Hub operator has been informed that ${hub.name} has no available parking.`,
    };
  }
}
