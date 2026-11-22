import {
  SpaceAllocationType,
  VehicleCategory,
  ParkingSpaceStatus,
  ReservationStatus,
  ParkingReservationOrigin,
  ParkingSessionStatus,
} from '@e-mobile-hub/shared/domain/enum';

export interface ParkingSpace {
  id: string;
  hubId: string;
  slotNumber: string; // Slot code in the Hub (e.g., P-A01)
  allocationType: SpaceAllocationType; // default: 'SHARED_ONLY'
  allowedVehicleType: VehicleCategory; // default: 'E_MOTORCYCLE'
  status: ParkingSpaceStatus; // default: 'AVAILABLE'
  createdAt: Date;
  updatedAt: Date;
}

export interface ParkingReservation {
  id: string; // UUID Primary Key
  bookingCode?: string | null; // Business code (e.g., PK-7K23XD)
  userId: string; // Personal vehicle owner
  hubId: string;
  parkingSpaceId: string; // Specific slot reserved (UC-06 / UI-08)
  vehicleCategory: VehicleCategory;
  status: ReservationStatus; // CONFIRMED | CHECKED_IN | COMPLETED | CANCELLED | EXPIRED
  chargingRequested?: boolean; // O(1) indicator that an active ChargingReservation is linked
  origin?: ParkingReservationOrigin; // DIRECT_PARKING (UI-08) | CHARGING_BUNDLE (UI-09 direct)
  startTime: Date;
  endTime: Date;
  cancelledAt?: Date | null;
  timezoneOffset?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ParkingSession {
  id: string;
  parkingReservationId: string; // Unique, 1-to-1 auxiliary execution record
  checkInAt: Date; // Physical check-in timestamp
  checkOutAt?: Date | null; // Physical check-out timestamp (normal or early exit)
  status: ParkingSessionStatus; // PARKED | COMPLETED
  createdAt: Date;
  updatedAt: Date;
}
