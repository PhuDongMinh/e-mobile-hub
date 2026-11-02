import {
  SpaceAllocationType,
  VehicleCategory,
  ParkingSpaceStatus,
  ReservationStatus,
} from '@e-mobile-hub/shared/domain/enum';

export interface ParkingSpace {
  id: string;
  hubId: string;
  slotNumber: string; // e.g., P-01
  allocationType: SpaceAllocationType; // 'PRIVATE_ONLY' | 'SHARED_ONLY' | 'FLEXIBLE'
  allowedVehicleType: VehicleCategory;
  status: ParkingSpaceStatus; // 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE'
  hasCharging?: boolean; // True if an EV charging point is mounted at this space
  createdAt: Date;
  updatedAt: Date;
}

export interface ParkingReservation {
  id: string; // UUID Primary Key
  bookingCode: string; // Business code (e.g., PK-7K23XD)
  userId: string;
  hubId: string;
  parkingSpaceId: string;
  vehicleCategory: VehicleCategory;
  status: ReservationStatus; // PENDING | CONFIRMED | CHECKED_IN | COMPLETED | CANCELLED | EXPIRED
  startTime: Date;
  endTime: Date;
  checkInAt?: Date | null; // Thời điểm xe vào ô đỗ thực tế (check-in)
  checkOutAt?: Date | null; // Thời điểm xe rời ô đỗ thực tế (check-out)
  cancelledAt?: Date | null;
  timezoneOffset?: string; // Captured timezone offset (e.g. '+07:00', 'Z')
  createdAt: Date;
  updatedAt: Date;
}
