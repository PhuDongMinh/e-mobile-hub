import {
  ReservationStatus,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';

export interface VehicleType {
  id: string;
  name: string;
  category: VehicleCategory;
  batteryCapacityKwh: number;
  maxRangeKm: number;
  maxChargingPowerKw: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface Vehicle {
  id: string;
  vehicleTypeId: string;
  code: string;
  plateNumber?: string | null;
  currentHubId?: string | null;
  currentParkingSpaceId?: string | null;
  status: VehicleStatus;
  currentBatterySoc: number;
  totalDistanceKm: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface VehicleReservation {
  id: string;
  userId: string;
  vehicleId: string;
  pickupHubId: string;
  destinationHubId: string;
  status: ReservationStatus;
  startTime: Date;
  endTime: Date;
  createdAt: Date;
  updatedAt: Date;
}
