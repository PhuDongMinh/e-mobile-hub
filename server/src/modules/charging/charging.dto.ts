import { ChargingSessionStatus } from '@e-mobile-hub/shared/domain/enum';

export interface NearbyAlternativeDto {
  hubId: string;
  hubName: string;
  availablePorts: number;
  distanceMeters: number | null | undefined;
  details: string;
}

export interface ChargingPreviewQueryDto {
  hubId: string;
  vehicleSource: 'MY_EV' | 'HUB_VEHICLE';
  battery: number;
  leaveBy: string; // e.g. "17:30"
  bookingCode?: string | null | undefined;
  preferredChargerId?: string | null | undefined;
}

export interface ChargingPreviewResponseDto {
  state: 'ASSIGNED' | 'UNAVAILABLE' | 'REJECTED';
  title: string;
  description: string;
  charger?: {
    id: string;
    code: string;
    powerKw: number;
    port: number;
  } | null | undefined;
  nearbyAlternatives?: NearbyAlternativeDto[] | undefined;
}

export interface SubmitChargingRequestDto {
  hubId: string;
  vehicleSource: 'MY_EV' | 'HUB_VEHICLE';
  battery: number;
  leaveBy: string;
  bookingCode?: string | null | undefined;
  vehicleLabel?: string | undefined;
  preferredChargerId?: string | null | undefined;
  timezoneOffset?: string | undefined;
}

export interface SubmitChargingResponseDto {
  sessionId: string;
  status: 'CONFIRMED';
  hubId: string;
  hubName: string;
  chargerId: string;
  chargerCode: string;
  port: number;
  batteryStart: number;
  targetBattery: number;
  assignedAt: string;
  holdUntil: string;
}

export interface ChargingSessionDetailDto {
  id: string;
  status: ChargingSessionStatus;
  hubId: string;
  hubName: string;
  chargerId?: string | null | undefined;
  chargerCode: string;
  port?: number | null | undefined;
  vehicleLabel: string;
  bookingCode?: string | null | undefined;
  battery: {
    current: number;
    start: number;
    target: number;
    statusText: string;
  };
  schedule: {
    assignedAt?: string | undefined;
    holdUntil?: string | undefined;
    startedAt?: string | undefined;
    endedAt?: string | undefined;
    remainingMinutes?: number | undefined;
    leaveBy: string;
  };
  noteCard: {
    tone: 'success' | 'neutral' | 'danger';
    title: string;
    description: string;
  };
  totalEnergyKwh?: number | null | undefined;
}

export interface StopChargingResponseDto {
  sessionId: string;
  status: 'COMPLETED';
  finalBattery: number;
  chargedDurationMinutes: number;
  totalEnergyKwh: number;
  endedAt: string;
}

export interface CancelChargingResponseDto {
  sessionId: string;
  status: 'CANCELLED';
  cancelledAt: string;
  message: string;
}

export interface SweepChargingResponseDto {
  expiredHoldCount: number;
  autoCompletedCount: number;
  releasedChargerIds: string[];
}
