import { IBaseRepository } from '../../../../core/interfaces/base.repository.js';
import { VehicleReservation, ParkingReservation, ChargingReservation } from '../reservation.model.js';

export interface IVehicleReservationRepository extends IBaseRepository<VehicleReservation> {
  findByUserId(userId: string): Promise<VehicleReservation[]>;
}

export interface IParkingReservationRepository extends IBaseRepository<ParkingReservation> {
  findByUserId(userId: string): Promise<ParkingReservation[]>;
}

export interface IChargingReservationRepository extends IBaseRepository<ChargingReservation> {
  findByUserId(userId: string): Promise<ChargingReservation[]>;
}
