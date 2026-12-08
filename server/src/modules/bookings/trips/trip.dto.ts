export interface ActiveTripResponseDto {
  tripId: string;
  vehicle: {
    id: string;
    code: string;
    type: string;
    label: string;
    currentBatteryPct: number;
  };
  startLocation: string;
  pickupHub: {
    id: string;
    name: string;
    latitude?: number;
    longitude?: number;
  };
  destinationHub?: {
    id: string;
    name: string;
    latitude?: number;
    longitude?: number;
  } | null;
  startTime: string;
  startedAt: number;
  elapsedTimeMinutes: number;
  currentBattery: number;
  status: string;
}

export interface ReturnChecksResponseDto {
  isWithinReturnZone: boolean;
  /** false khi chuyến chưa có dòng telemetry nào (IoT không chạy / hỏng); khi đó không được trả xe. */
  isPositionAvailable: boolean;
  /** Khoảng cách (m) từ vị trí telemetry mới nhất tới hub đích; null khi không có vị trí. */
  distanceToHubM: number | null;
  /** Bán kính vùng trả xe (m) đang áp dụng. */
  returnZoneRadiusM: number;
  returnHubId: string;
  returnHubName: string;
  isParkingSpaceAvailable: boolean;
  assignedParkingSlot: string | null;
  assignedParkingSpaceId: string | null;
  isVehicleLocked: boolean;
  isReadyToReturn: boolean;
  hubs?: Array<{ id: string; name: string }>;
}

export interface ConfirmReturnRequestDto {
  returnHubId: string;
  parkingSlot?: string;
  parkingSpaceId?: string;
  endBatterySoc?: number;
}

export interface TripAutoChargingSummaryDto {
  triggered: boolean;
  sessionId?: string | null;
  chargerCode?: string | null;
  slotNumber?: string | null;
  scheduledStartTime?: string | null;
  endBatterySoc: number;
  thresholdPercent: number;
  appliedPolicyName?: string | null;
}

export interface TripSummaryResponseDto {
  tripId: string;
  status: string;
  route: {
    pickUpHub: string;
    returnHub: string;
    startTime: string;
    endTime: string;
  };
  summary: {
    durationMinutes: number;
    distanceKm: number;
    batteryUsedPct: number;
    vehicleId: string;
  };
  pickupHub: {
    id: string;
    name: string;
  };
  returnHub: {
    id: string;
    name: string;
  };
  vehicle: {
    id: string;
    code: string;
    label: string;
  };
  slot?: string | null;
  durationMinutes: number;
  distanceKm: number;
  batteryUsed: number;
  startedAt: number;
  endedAt: number;
  autoCharging?: TripAutoChargingSummaryDto;
}

