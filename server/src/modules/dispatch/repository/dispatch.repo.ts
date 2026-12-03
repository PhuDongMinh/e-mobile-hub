// CHANGED: Fixed relative import depth from repository/ subfolder and added replaceOrderItems + findAllUsers
import { IBaseRepository } from '../../../core/interfaces/base.repository.js';
import { DispatchOrder, DispatchOrderItem } from '../dispatch.model.js';
import { Hub } from '../../hubs/hub.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import { User } from '../../users/user.model.js';

export interface IDispatchRepository extends IBaseRepository<DispatchOrder> {
  findByCode(code: string): Promise<DispatchOrder | null>;
  findItemsByOrderId(dispatchOrderId: string): Promise<DispatchOrderItem[]>;
  createOrderItems(dispatchOrderId: string, vehicleIds: string[]): Promise<DispatchOrderItem[]>;
  replaceOrderItems?(dispatchOrderId: string, vehicleIds: string[]): Promise<DispatchOrderItem[]>;
  findHubById(hubId: string): Promise<Hub | null>;
  findAllHubs(): Promise<Hub[]>;
  findVehicleByIdOrCode(idOrCode: string): Promise<Vehicle | null>;
  findVehiclesByHubId(hubId: string): Promise<Vehicle[]>;
  /** Xe của nhiều hub trong một lần truy vấn; key là hubId như truyền vào, xe xếp theo code. */
  findVehiclesByHubIds(hubIds: string[]): Promise<Map<string, Vehicle[]>>;
  getVehicleTypes(): Promise<VehicleType[]>;
  updateVehicle(vehicleId: string, data: Partial<Vehicle>): Promise<Vehicle | null>;
  findUserById(userId: string): Promise<User | null>;
  findAllUsers?(): Promise<User[]>;
}
