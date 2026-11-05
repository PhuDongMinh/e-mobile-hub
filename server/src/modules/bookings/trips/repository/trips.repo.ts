import { IBaseRepository } from '../../../../core/interfaces/base.repository.js';
import { Trip } from '../trip.model.js';

export interface ITripRepository extends IBaseRepository<Trip> {
  findByUserId(userId: string): Promise<Trip[]>;
  findActiveByUserId(userId: string): Promise<Trip | null>;
  findByReservationId(reservationId: string): Promise<Trip | null>;
}

