import { ParkingSessionStatus, ChargingSessionStatus } from '@e-mobile-hub/shared/domain/enum';

export interface ParkingSession {
  id: string;
  parkingReservationId: string; // Unique, 1-to-1
  checkInAt: Date; // default: now()
  checkOutAt?: Date | null;
  status: ParkingSessionStatus; // default: 'ACTIVE'
  createdAt: Date;
  updatedAt: Date;
}

export interface ChargingSession {
  id: string;
  chargingReservationId: string; // Unique, 1-to-1
  checkInAt: Date; // default: now()
  checkOutAt?: Date | null;
  totalEnergyKwh: number; // default: 0.00
  status: ChargingSessionStatus; // default: 'CHARGING'
  createdAt: Date;
  updatedAt: Date;
}
