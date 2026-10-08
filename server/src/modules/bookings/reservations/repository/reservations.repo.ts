import { IBaseRepository } from '../../../../core/interfaces/base.repository';
import { VehicleReservation } from '../reservation.model';

export interface IVehicleReservationRepository extends IBaseRepository<VehicleReservation> {
  // Add any specific methods for VehicleReservation here, e.g.,
  findByUserId(userId: string): Promise<VehicleReservation[]>;
}
