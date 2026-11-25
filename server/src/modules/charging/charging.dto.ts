import {
  ChargingSessionStatus,
  ParkingReservationOrigin,
  ReservationStatus,
  VehicleCategory,
} from '@e-mobile-hub/shared/domain/enum';

export type {
  PaginatedResultDto,
  PaginationMetaDto,
} from '../../core/utils/pagination.util.js';
export type {
  ChargingPriority,
  ChargingPolicyParameters,
  ChargingPolicyListItemDto,
  ChargingPolicyDetailDto,
  ChargingPolicyInputDto,
  ChargingPolicyStatusDto,
} from './charging-policy.dto.js';

export type ChargingFlowDisplayStatus =
  | ChargingSessionStatus
  | 'PENDING'
  | 'CONFIRMED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface NearbyAlternativeDto {
  hubId: string;
  hubName: string;
  availablePorts: number;
  distanceMeters: number | null | undefined;
  details: string;
}

export interface ChargerOptionDto {
  id: string;
  code: string;
  maxPowerKw: number;
  port: number;
  parkingSpaceId: string;
  slotNumber: string;
}

export interface ChargingAvailabilityQueryDto {
  hubId: string;
  startTime: string;
  endTime: string;
  chargerId?: string | undefined;
  bookingCode?: string | undefined;
  excludeBookingCode?: string | undefined;
}

export interface ChargingAvailableSuccessDto {
  isAvailable: true;
  message: string;
  availablePorts: number;
  charger: ChargerOptionDto;
  availableChargers: ChargerOptionDto[];
}

export interface ChargingUnavailableDto {
  isAvailable: false;
  message: string;
  availablePorts: 0;
  alternatives: {
    otherCharger: ChargerOptionDto | null;
    nearbyHubs: NearbyAlternativeDto[];
  };
}

export type ChargingAvailabilityResponseDto =
  | ChargingAvailableSuccessDto
  | ChargingUnavailableDto;

export interface SubmitChargingRequestDto {
  hubId: string;
  startTime: string;
  endTime: string;
  /**
   * Optional existing ParkingReservation code (e.g. re-booking charging on a charger-equipped bay PK-XXXX).
   * If provided for a bay without a mounted charger, the request is rejected.
   */
  bookingCode?: string | null | undefined;
  /**
   * Set true (or provide parkingStartTime/parkingEndTime) for Use Case B: Parking -> Need Charging -> Charging.
   * Allows charging [startTime, endTime] to be a >=30m sub-window inside [parkingStartTime, parkingEndTime].
   */
  fromParkingFlow?: boolean | undefined;
  parkingStartTime?: string | undefined;
  parkingEndTime?: string | undefined;
  slotId?: string | undefined;
  chargerId?: string | undefined;
  vehicleCategory?: VehicleCategory | undefined;
  vehicleLabel?: string | undefined;
  timezoneOffset?: string | undefined;
}

export interface SubmitChargingResponseDto {
  sessionId: string; // ChargingReservation.bookingCode (CHG-XXXX)
  reservationId: string;
  parkingReservationId: string;
  parkingBookingCode: string;
  origin: ParkingReservationOrigin;
  status: 'CONFIRMED';
  hubId: string;
  hubName: string;
  chargerId: string;
  chargerCode: string;
  port: number;
  slotId: string;
  slotNumber: string;
  startTime: string;
  endTime: string;
  arriveBy: string;
  parkingStartTime: string;
  parkingEndTime: string;
}

export interface ChargingSessionDetailDto {
  id: string; // ChargingReservation.bookingCode (CHG-XXXX) or id
  reservationId: string;
  parkingReservationId?: string | null | undefined;
  parkingBookingCode?: string | null | undefined;
  linkedParking?: {
    status: ReservationStatus;
    vehicleCategory: VehicleCategory;
    checkedIn: boolean;
    checkedOut: boolean;
  } | null;
  origin?: ParkingReservationOrigin | undefined;
  chargingSessionId?: string | null | undefined;
  status: ChargingFlowDisplayStatus;
  source: string;
  hubId: string;
  hubName: string;
  chargerId?: string | null | undefined;
  chargerCode: string;
  port?: number | null | undefined;
  slotId?: string | null | undefined;
  slotNumber?: string | null | undefined;
  vehicleLabel: string;
  battery?: {
    current: number | null;
    start: number | null;
    target: number | null;
    statusText: string;
  } | null | undefined;
  schedule: {
    startTime: string;
    endTime: string;
    holdUntil?: string | undefined;
    startedAt?: string | undefined;
    endedAt?: string | undefined;
    parkingStartTime?: string | undefined;
    parkingEndTime?: string | undefined;
  };
  noteCard: {
    tone: 'success' | 'neutral' | 'danger';
    title: string;
    description: string;
  };
  totalEnergyKwh?: number | null | undefined;
  allocatedPowerKw?: number | null | undefined;
}

export interface ChargingSessionListItemDto {
  id: string;
  reservationId: string;
  parkingReservationId?: string | null | undefined;
  parkingBookingCode?: string | null | undefined;
  origin?: ParkingReservationOrigin | undefined;
  chargingSessionId?: string | null | undefined;
  userId?: string | null | undefined;
  hubId: string;
  hubName: string;
  chargerId: string;
  chargerCode: string;
  port?: number | null | undefined;
  slotId?: string | null | undefined;
  slotNumber?: string | null | undefined;
  source: string;
  vehicleLabel: string;
  status: ChargingFlowDisplayStatus;
  startTime: string;
  endTime: string;
  startedAt?: string | null | undefined;
  endedAt?: string | null | undefined;
  cancelledAt?: string | null | undefined;
  totalEnergyKwh?: number | null | undefined;
  batteryStart?: number | null | undefined;
  currentBattery?: number | null | undefined;
  targetBattery?: number | null | undefined;
  finalBattery?: number | null | undefined;
}

export interface StopChargingResponseDto {
  sessionId: string;
  status: 'COMPLETED';
  origin?: ParkingReservationOrigin | undefined;
  parkingReleased: boolean;
  finalBattery?: number | null | undefined;
  chargedDurationMinutes: number;
  totalEnergyKwh: number;
  endedAt: string;
}

export interface CancelChargingResponseDto {
  sessionId: string;
  status: 'CANCELLED';
  origin?: ParkingReservationOrigin | undefined;
  parkingCancelled: boolean;
  cancelledAt: string;
  message: string;
}

export interface SweepChargingResponseDto {
  expiredHoldCount: number;
  autoCompletedCount: number;
  releasedChargerIds: string[];
}

export interface RescheduleChargingDto {
  startTime: string;
  endTime: string;
  chargerId?: string | undefined;
}

export interface CreateFleetChargingRequestDto {
  vehicleId: string;
  hubId: string;
  batterySoc?: number | undefined;
  targetBattery?: number | undefined;
  force?: boolean | undefined;
}

export interface BatchFleetChargingRequestDto {
  hubId: string;
  vehicleIds: string[];
  targetBattery?: number | undefined;
  force?: boolean | undefined;
}

export interface BatchFleetChargingResponseDto {
  hubId: string;
  enqueued: FleetQueueItemDto[];
  skipped: Array<{ vehicleId: string; reason: string }>;
}

export interface BatchFleetPlugInRequestDto {
  hubId: string;
  sessionIds?: string[] | undefined;
}

export interface BatchFleetPlugInResponseDto {
  hubId: string;
  pluggedIn: ChargingSessionDetailDto[];
  skipped: Array<{ sessionId: string; reason: string }>;
}

export interface FleetPlugInRequestDto {
  chargerId?: string | undefined;
}

export interface FleetStopRequestDto {
  finalBattery?: number | undefined;
}

export interface CancelFleetQueueResponseDto {
  sessionId: string;
  status: 'CANCELLED';
  vehicleStatus: string;
  cancelledAt: string;
}

export interface ClearBayResponseDto {
  chargerId: string;
  chargerCode: string;
  slotId: string | null;
  slotNumber: string | null;
  clearedVehicleId: string | null;
  clearedVehicleCode: string | null;
  nextParkingStatus: string;
  nextChargerStatus: string;
}

export interface BayAwaitingClearDto {
  chargerId: string;
  chargerCode: string;
  slotId: string;
  slotNumber: string;
  vehicleId: string;
  vehicleCode: string;
  vehicleStatus: string;
}

export interface FleetQueueItemDto {
  sessionId: string; // bookingCode e.g. FLT-XXXXXX or CHG-XXXXXX
  reservationId: string;
  vehicleId: string;
  vehicleCode: string;
  vehicleCategory?: string | null | undefined;
  hubId: string;
  hubName: string;
  chargerId: string;
  chargerCode: string;
  slotId?: string | null | undefined;
  slotNumber?: string | null | undefined;
  status: ChargingFlowDisplayStatus;
  batteryStart: number;
  currentBattery: number;
  targetBattery: number;
  batteryCapacityKwh?: number | undefined;
  totalEnergyKwh?: number | undefined;
  batteryCheckpointAt?: string | null | undefined;
  simulationSpeedMultiplier?: number | undefined;
  appliedPolicyId?: string | null | undefined;
  isForced?: boolean | undefined;
  allocatedPowerKw?: number | undefined;
  hardwareCapKw?: number | undefined;
  isThrottled?: boolean | undefined;
  isPriorityHold?: boolean | undefined;
  priorityScore: number;
  priorityReason: string;
  rank?: number | undefined;
  isTopEligible?: boolean | undefined;
  canPlugInNow?: boolean | undefined;
  departureTime?: string | null | undefined;
  scheduledStartTime?: string | undefined;
  scheduledEndTime?: string | undefined;
  createdAt: string;
  startedAt?: string | null | undefined;
}

export interface FleetQueueResponseDto {
  hubId: string;
  appliedPolicy: {
    id: string;
    name: string;
    priority: string;
    minimumVehicleBatteryPercent: number;
  };
  maxHubPowerKw?: number | undefined;
  totalRequestedPowerKw?: number | undefined;
  totalAllocatedPowerKw?: number | undefined;
  isPowerSharingActive?: boolean | undefined;
  activeChargingCount: number;
  usableFleetChargersCount: number;
  availableFleetChargersCount: number;
  canStartMoreSessions: boolean;
  readyToPlugInCount?: number | undefined;
  recommendedNextSessionId?: string | null | undefined;
  baysAwaitingClear?: BayAwaitingClearDto[] | undefined;
  items: FleetQueueItemDto[];
}
