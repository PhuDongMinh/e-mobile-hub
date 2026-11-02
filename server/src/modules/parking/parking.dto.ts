import { VehicleCategory } from '@e-mobile-hub/shared/domain/enum';

export interface CheckParkingAvailabilityQueryDto {
  hubId: string;
  slotId?: string | undefined;
  startTime: string;
  endTime: string;
  excludeBookingCode?: string | undefined;
}

export interface SlotAlternativeDto {
  id: string;
  slotNumber: string;
  allocationType: string;
}

/**
 * DTO chuyên biệt trả về khi ô đỗ yêu cầu KHÔNG khả dụng (bị trùng lịch)
 * Kèm thông tin ô đỗ thay thế (alternative) trong cùng trạm gửi lên FE.
 */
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

/**
 * DTO trả về khi ô đỗ hoặc trạm hoàn toàn khả dụng
 */
export interface ParkingAvailableSuccessDto {
  isAvailable: true;
  message: string;
  availableSpaces: number;
  slot: {
    id: string;
    slotNumber: string;
    allocationType: string;
  };
}

export type CheckParkingAvailabilityResponseDto =
  | ParkingAvailableSuccessDto
  | ParkingUnavailableAlternativeDto;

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
  startTime: string;
  endTime: string;
  arriveBy: string; // Phái sinh: startTime + 15m
  freeCancellationUntil: string; // Phái sinh: startTime - 60m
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
}

export interface ExtendOptionItemDto {
  minutes: number;
  label: string;
  newEndTime: string;
  ok: boolean;
}

export interface ParkingReservationDetailDto {
  id: string;
  bookingCode: string;
  hubId: string;
  hubName: string;
  slotId: string;
  slotNumber: string;
  slotKind: string;
  vehicleCategory: VehicleCategory;
  startTime: string;
  endTime: string;
  arriveBy: string;
  freeCancellationUntil: string;
  status: string;
  displayStatus: 'BOOKED' | 'HELD' | 'PARKED' | 'EXPIRED' | 'CANCELLED' | 'COMPLETED';
  checkInAt?: string | null | undefined;
  checkOutAt?: string | null | undefined;
  canCheckIn: boolean;
  canCancel: boolean;
  isFreeCancellation: boolean;
  canExtend: boolean;
  extendOptions: ExtendOptionItemDto[];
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
  reallocated: boolean;
  message: string;
}

export interface BayFaultReportRequestDto {
  reason?: string | undefined;
}

export interface BayFaultResolutionDto {
  slotId: string;
  slotNumber: string;
  hubId: string;
  status: string;
  reason?: string | undefined;
  affectedReservationsCount: number;
  resolutions: ReallocatedReservationItemDto[];
}
