import {
  ReservationStatus,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { IBaseRepository } from '../../core/interfaces/base.repository.js';
import { Hub } from '../hubs/hub.model.js';
import { ParkingSpace } from '../parking/parking.model.js';
import { Trip } from '../bookings/trips/trip.model.js';
import { Vehicle, VehicleReservation, VehicleType } from './vehicle.model.js';

export interface VehicleFilter {
  hubId?: string | undefined;
  status?: VehicleStatus | undefined;
  category?: VehicleCategory | undefined;
}

export interface VehicleRecord extends Vehicle {
  vehicleType?: VehicleType | null | undefined;
  currentHub?: Hub | null | undefined;
  currentParkingSpace?: ParkingSpace | null | undefined;
}

export interface VehicleReservationFilter {
  userId?: string | undefined;
  status?: ReservationStatus | undefined;
  statuses?: ReservationStatus[] | undefined;
  page?: number | undefined;
  limit?: number | undefined;
}

export interface VehicleReservationRecord extends VehicleReservation {
  vehicle?: VehicleRecord | null | undefined;
  pickupHub?: Hub | null | undefined;
  destinationHub?: Hub | null | undefined;
}

export interface ListVehicleReservationsResult {
  items: VehicleReservationRecord[];
  total: number;
}

export interface IVehicleRepository extends IBaseRepository<Vehicle> {
  findMany(filter?: VehicleFilter): Promise<VehicleRecord[]>;
  findByIdOrCode(idOrCode: string): Promise<VehicleRecord | null>;
  findByHubId(hubId: string): Promise<Vehicle[]>;
  findHubById(hubId: string): Promise<Hub | null>;
  findVehicleTypeById(id: string): Promise<VehicleType | null>;

  // Expired hold cleanup
  expireStaleVehicleHolds(now: Date): Promise<number>;

  // VehicleReservation queries & atomic mutations
  findActiveHoldOrOngoingTripForUser(
    userId: string,
    now: Date
  ): Promise<{ activeHold: VehicleReservation | null; activeTrip: Trip | null }>;
  findReservationById(id: string): Promise<VehicleReservationRecord | null>;
  findActiveHoldForVehicle(vehicleId: string, now: Date): Promise<VehicleReservation | null>;
  listReservations(filter: VehicleReservationFilter): Promise<ListVehicleReservationsResult>;

  reserveVehicleTx(params: {
    userId: string;
    vehicleId: string;
    pickupHubId: string;
    destinationHubId: string;
    startTime: Date;
    endTime: Date;
  }): Promise<VehicleReservationRecord>;

  cancelReservationTx(params: {
    reservationId: string;
    vehicleId: string;
    now: Date;
  }): Promise<VehicleReservation>;

  pickupVehicleTx(params: {
    userId: string;
    vehicleId: string;
    existingReservationId?: string | undefined;
    pickupHubId: string;
    destinationHubId: string;
    currentParkingSpaceId: string | null;
    startBatterySoc: number;
    expectedVehicleStatuses: VehicleStatus[];
    now: Date;
  }): Promise<{ reservation: VehicleReservation; trip: Trip }>;

  relocateVehiclesTx(params: {
    vehicleIds: string[];
    targetHubId: string;
  }): Promise<VehicleRecord[]>;
}
