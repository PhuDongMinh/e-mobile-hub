import {
  ChargingPointStatus,
  ChargingSessionStatus,
  ReservationStatus,
} from '@e-mobile-hub/shared/domain/enum';
import type { ChargingPolicyParameters } from './charging-policy.dto.js';

export type ChargingVehicleSource = 'MY_EV' | 'HUB_VEHICLE';

export interface ChargingPoint {
  id: string;
  hubId: string;
  parkingSpaceId?: string | null; // Optional 1-1 link to the physical parking space hosting this charger
  code: string; // Charging point code at the Hub (e.g., CP-01)
  model?: string | null;
  maxPowerKw: number;
  status: ChargingPointStatus; // default: 'AVAILABLE'
  // ADDED: live busy flag derived from active charging sessions / reservations
  busy?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChargingReservation {
  id: string;
  bookingCode?: string | null; // Business code (e.g., CHG-4011), returned as sessionId in UI-09
  userId?: string | null; // Personal vehicle charging or renter
  vehicleId?: string | null; // System vehicle charging (source = HUB_VEHICLE)
  parkingReservationId?: string | null; // Linked ParkingReservation (source = MY_EV)
  hubId: string;
  chargingPointId: string; // Specific charging point reserved
  appliedPolicyId?: string | null; // Smart Charging policy assigned
  source?: ChargingVehicleSource | string;
  vehicleLabel?: string | null;
  port?: number | null;
  batteryStart?: number | null;
  targetBattery?: number | null;
  isForced?: boolean;
  allocatedPowerKw: number; // default: 0.00
  status: ReservationStatus; // CONFIRMED (port hold) -> CHECKED_IN (plugged in) -> COMPLETED / CANCELLED / EXPIRED
  startTime: Date; // Assigned / hold start time
  endTime: Date; // Hold deadline (+10 min for UI-09 on-demand)
  cancelledAt?: Date | null;
  timezoneOffset?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChargingSession {
  id: string;
  chargingReservationId: string; // Unique, 1-to-1 auxiliary execution record created on plug-in
  startedAt: Date; // Physical plug-in timestamp
  endedAt?: Date | null; // Physical stop/unplug timestamp
  currentBattery?: number | null;
  finalBattery?: number | null;
  totalEnergyKwh: number; // default: 0.00
  status: ChargingSessionStatus; // CHARGING | COMPLETED
  createdAt: Date;
  updatedAt: Date;
}

export interface SmartChargingPolicy {
  id: string;
  hubId?: string | null; // NULL = Network-wide; HAS ID = Specific to this Hub
  name: string;
  parameters: ChargingPolicyParameters;
  priorityRank?: number | null; // 1 = highest priority (active custom policies), 999 = POL-001, null = inactive
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
