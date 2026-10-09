import { IBaseRepository } from '../../core/interfaces/base.repository';
import { Vehicle } from './vehicle.model';

export interface IVehicleRepository extends IBaseRepository<Vehicle> {
  // Domain specific methods
  findByHubId(hubId: string): Promise<Vehicle[]>;
}
