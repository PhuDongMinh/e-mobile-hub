import { ReservationStatus } from '@e-mobile-hub/shared/domain/enum';

export interface ChargingPoint {
  id: string;
  hubId: string;
  code: string; // Charging point code at the Hub (e.g., CP-01)
  model?: string | null;
  maxPowerKw: number;
  status: any;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChargingReservation {
  id: string;
  userId?: string | null; // Personal vehicle charging
  vehicleId?: string | null; // System vehicle charging
  hubId: string;
  connectorId?: string | null; // Specific connector reserved (null if not yet assigned)
  appliedPolicyId?: string | null; // Smart Charging policy assigned
  startTime: Date; // Expected start time
  endTime: Date; // Expected end time
  allocatedPowerKw: number; // default: 0.00
  status: ReservationStatus; // default: 'PENDING'
  createdAt: Date;
  updatedAt: Date;
}

export interface SmartChargingPolicy {
  id: string;
  hubId?: string | null; // NULL = Network-wide; HAS ID = Specific to this Hub (UC-13)
  name: string; // E.g., Dormitory peak hour configuration
  parameters: any; // Key-value resource configs (e.g., {"max_power_kw": 50.0})
  isActive: boolean; // default: true
  createdAt: Date;
  updatedAt: Date;
}
