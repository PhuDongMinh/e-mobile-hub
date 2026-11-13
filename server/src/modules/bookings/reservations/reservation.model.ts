import { ReservationStatus, VehicleCategory } from '@e-mobile-hub/shared/domain/enum';

export interface VehicleReservation {
  id: string;
  userId: string;
  vehicleId: string; // Specific vehicle assigned by the system
  pickupHubId: string; // Hub where the vehicle is picked up
  destinationHubId: string; // Expected return hub
  status: ReservationStatus; // default: 'PENDING'
  startTime: Date; // Time the vehicle is reserved
  endTime: Date; // Timeout for no-show
  createdAt: Date;
  updatedAt: Date;
}

export interface ParkingReservation {
  id: string;
  userId: string; // Personal vehicle owner
  hubId: string;
  parkingSpaceId: string; // Specific slot reserved (UC-06)
  vehicleCategory: VehicleCategory;
  status: ReservationStatus; // default: 'PENDING'
  startTime: Date;
  endTime: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChargingReservation {
  id: string;
  userId?: string | null; // Personal vehicle charging
  vehicleId?: string | null; // System vehicle charging
  hubId: string;
  // [UPDATED - Option A]: Replaced ChargingConnector FK with ChargingPoint FK
  // connectorId: string; // Specific connector reserved
  chargingPointId: string; // Specific charging point reserved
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
