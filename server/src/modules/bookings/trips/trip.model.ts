import { TripStatus } from '@e-mobile-hub/shared/domain/enum';

export interface Trip {
  id: string;
  reservationId: string; // Unique, 1-to-1 with vehicle_reservations
  startHubId: string;
  startParkingSpaceId: string;
  startTime: Date; // default: now()
  startBatterySoc: number;
  endHubId?: string | null; // NOT NULL if vehicle must return to hub regardless of incident
  endParkingSpaceId?: string | null;
  endTime?: Date | null;
  endBatterySoc?: number | null;
  distanceKm: number; // default: 0.00
  status: TripStatus; // default: 'ONGOING'
  createdAt: Date;
  updatedAt: Date;
}