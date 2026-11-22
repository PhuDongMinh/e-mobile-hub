import { ParkingReservationOrigin, VehicleCategory } from '@e-mobile-hub/shared/domain/enum';
export type {
  PaginatedResultDto,
  PaginationMetaDto,
} from '../../core/utils/pagination.util.js';

export interface CheckParkingAvailabilityQueryDto {
  hubId: string;
  slotId?: string | undefined;
  startTime: string;
  endTime: string;
  excludeBookingCode?: string | undefined;
  needCharging?: boolean | undefined;
}

export interface ParkingSlotOptionDto {
  id: string;
  hubId: string;
  slotNumber: string;
  allocationType: string;
  allowedVehicleType: VehicleCategory;
  status: string;
}

export interface SlotAlternativeDto {
  id: string;
  slotNumber: string;
  allocationType: string;
}

export interface ParkingUnavailableAlternativeDto {
  isAvailable: false;
  message: string;
  availableSpaces: number;
  conflictedSlot: {
    id: string;
    slotNumber: string;
  };
  alternatives: {
    otherSlot: SlotAlternativeDto | null;
  };
}

export interface ParkingAvailableSuccessDto {
  isAvailable: true;
  message: string;
  availableSpaces: number;
  slot: {
    id: string;
    slotNumber: string;
    allocationType: string;
  };
  availableSlots: SlotAlternativeDto[];
}

export type CheckParkingAvailabilityResponseDto =
  | ParkingAvailableSuccessDto
  | ParkingUnavailableAlternativeDto;

export interface PrepareChargingQueryDto {
  hubId: string;
  slotId?: string | undefined;
  startTime: string;
  endTime: string;
}

export interface PrepareChargingCandidateDto {
  slot: {
    id: string;
    slotNumber: string;
    allocationType: string;
  };
  charger: {
    id: string;
    code: string;
    maxPowerKw: number;
    port: number;
  };
}

export interface PrepareChargingAvailableDto {
  isAvailable: true;
  slotReassigned: boolean;
  message: string;
  originalSlotId?: string | null | undefined;
  originalSlotNumber?: string | null | undefined;
  resolvedSlot: {
    id: string;
    slotNumber: string;
    allocationType: string;
  };
  resolvedCharger: {
    id: string;
    code: string;
    maxPowerKw: number;
    port: number;
  };
  availableCandidates: PrepareChargingCandidateDto[];
  hubId: string;
  hubName: string;
  startTime: string;
  endTime: string;
}

export interface PrepareChargingUnavailableDto {
  isAvailable: false;
  slotReassigned: false;
  message: string;
  hubId: string;
  hubName: string;
  nearbyAlternatives: Array<{
    hubId: string;
    hubName: string;
    availablePorts: number;
  }>;
}

export type PrepareChargingResponseDto =
  | PrepareChargingAvailableDto
  | PrepareChargingUnavailableDto;

export interface CreateParkingReservationRequestDto {
  hubId: string;
  slotId?: string | undefined;
  startTime: string;
  endTime: string;
  vehicleCategory?: VehicleCategory | undefined;
}

export interface ParkingReservationItemDto {
  id: string;
  bookingCode: string;
  hubId: string;
  hubName: string;
  slotId: string;
  slotNumber: string;
  vehicleCategory: VehicleCategory;
  origin: ParkingReservationOrigin;
  chargingRequested: boolean;
  linkedChargingBookingCode?: string | null | undefined;
  startTime: string;
  endTime: string;
  arriveBy: string; // Derived: startTime + 15m
  freeCancellationUntil: string; // Derived: startTime - 60m
  status: string;
  checkInAt?: string | null | undefined;
  checkOutAt?: string | null | undefined;
  createdAt: string;
}

export interface ExtendParkingRequestDto {
  extensionMinutes: number;
}

export interface ChangeParkingTimeRequestDto {
  startTime: string;
  endTime: string;
  chargingStartTime?: string | undefined;
  chargingEndTime?: string | undefined;
  chargerId?: string | undefined;
}

export interface ExtendOptionItemDto {
  minutes: number;
  label: string;
  newEndTime: string;
  ok: boolean;
}

export type ParkingDisplayStatus =
  | 'BOOKED'
  | 'HELD'
  | 'PARKED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'COMPLETED';

export interface ParkingReservationDetailDto {
  id: string;
  bookingCode: string;
  hubId: string;
  hubName: string;
  slotId: string;
  slotNumber: string;
  slotKind: string;
  vehicleCategory: VehicleCategory;
  origin: ParkingReservationOrigin;
  chargingRequested: boolean;
  linkedChargingBookingCode?: string | null | undefined;
  startTime: string;
  endTime: string;
  arriveBy: string;
  freeCancellationUntil: string;
  status: string;
  displayStatus: ParkingDisplayStatus;
  checkInAt?: string | null | undefined;
  checkOutAt?: string | null | undefined;
  canCheckIn: boolean;
  canCancel: boolean;
  isFreeCancellation: boolean;
  canExtend: boolean;
  createdAt: string;
}

export interface CancelParkingReservationResponseDto {
  bookingCode: string;
  isFreeCancellation: boolean;
  message: string;
}

export interface SweepExpiredReservationsResponseDto {
  sweptCount: number;
  expiredBookingCodes: string[];
  timestamp: string;
}

export interface ReallocatedReservationItemDto {
  bookingCode: string;
  oldSlotId: string;
  oldSlotNumber: string;
  newSlotId?: string | undefined;
  newSlotNumber?: string | undefined;
  newChargerId?: string | undefined;
  newChargerCode?: string | undefined;
  chargingCancelledFallback?: boolean | undefined;
  reallocated: boolean;
  message: string;
}

export interface BayFaultReportRequestDto {
  reason?: string | undefined;
}

export interface BayFaultResolutionDto {
  slotId: string;
  slotNumber: string;
  chargerId?: string | null | undefined;
  chargerCode?: string | null | undefined;
  hubId: string;
  status: string;
  reason?: string | undefined;
  affectedReservationsCount: number;
  resolutions: ReallocatedReservationItemDto[];
}
