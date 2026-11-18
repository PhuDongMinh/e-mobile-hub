import { ReservationStatus } from '@e-mobile-hub/shared/domain/enum';

export type { ParkingReservation } from '../../parking/parking.model.js';
export type {
  ChargingReservation,
  SmartChargingPolicy,
} from '../../charging/charging.model.js';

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
