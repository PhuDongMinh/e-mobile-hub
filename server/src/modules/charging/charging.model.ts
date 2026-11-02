import { ChargingPointStatus, ChargingSessionStatus, ReservationStatus } from '@e-mobile-hub/shared/domain/enum';

export interface ChargingPoint {
  id: string;
  hubId: string;
  code: string; // Charging point code at the Hub (e.g., CP-01)
  model?: string | null;
  maxPowerKw: number;
  status: ChargingPointStatus;
  parkingSpaceId: string; // Mandatory foreign key: each charger is mounted at a physical parking space
  createdAt: Date;
  updatedAt: Date;
}

export interface ChargingSession {
  id: string; // e.g. CHG-4011
  hubId: string;
  hubName: string;
  chargerId: string | null;
  chargerCode: string;
  port: number | null;
  userId: string;
  source: 'MY_EV' | 'HUB_VEHICLE';
  vehicleLabel: string;
  bookingCode?: string | null;
  batteryStart: number;
  targetBattery: number; // default 80
  currentBattery?: number;
  leaveBy: string; // e.g. "17:30"
  status: ChargingSessionStatus;
  assignedAt?: Date | null;
  holdUntil?: Date | null;
  startedAt?: Date | null;
  endedAt?: Date | null;
  stoppedAt?: Date | null;
  finalBattery?: number | null;
  totalEnergyKwh?: number | null;
  rejectReason?: string | null;
  cancelledAt?: Date | null;
  timezoneOffset?: string; // e.g. '+07:00', 'Z'
  createdAt: Date;
  updatedAt: Date;
}

export interface ChargingReservation {
  id: string;
  userId?: string | null;
  vehicleId?: string | null;
  hubId: string;
  connectorId?: string | null;
  appliedPolicyId?: string | null;
  startTime: Date;
  endTime: Date;
  allocatedPowerKw: number;
  status: ReservationStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface SmartChargingPolicy {
  id: string;
  hubId?: string | null;
  name: string;
  parameters: any;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
