import { DispatchOrderStatus } from '@e-mobile-hub/shared/domain/enum';
import { IBaseRepository } from '../../../core/interfaces/base.repository.js';
import { DispatchOrder, DispatchOrderItem } from '../dispatch.model.js';
import { Hub } from '../../hubs/hub.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import { User } from '../../users/user.model.js';

export interface DispatchOrderItemVehicleDetail {
  item: DispatchOrderItem;
  vehicle: Vehicle;
  vehicleType: VehicleType | null;
}

export interface DispatchOrderAggregate {
  order: DispatchOrder;
  fromHub: Hub | null;
  toHub: Hub | null;
  assignee: User | null;
  items: DispatchOrderItemVehicleDetail[];
}

export interface DispatchOrderFilter {
  statuses?: DispatchOrderStatus[];
  hubId?: string;
  fromHubId?: string;
  toHubId?: string;
  operatorManagedHubId?: string;
}

export interface CreateDispatchOrderRecordInput {
  code: string;
  fromHubId: string;
  toHubId: string;
  createdBy: string;
  assignedTo: string | null;
  status: DispatchOrderStatus;
  scheduledDeparture: Date;
  notes: string | null;
  vehicleIds: string[];
}

export interface IDispatchRepository extends IBaseRepository<DispatchOrder> {
  findByCode(code: string): Promise<DispatchOrder | null>;
  findItemsByOrderId(dispatchOrderId: string): Promise<DispatchOrderItem[]>;
  createOrderItems(dispatchOrderId: string, vehicleIds: string[]): Promise<DispatchOrderItem[]>;
  findHubById(hubId: string): Promise<Hub | null>;
  findAllHubs(): Promise<Hub[]>;
  findVehicleByIdOrCode(idOrCode: string): Promise<Vehicle | null>;
  findAllVehicles(): Promise<Vehicle[]>;
  findVehiclesByHubId(hubId: string): Promise<Vehicle[]>;
  getVehicleTypes(): Promise<VehicleType[]>;
  updateVehicle(vehicleId: string, data: Partial<Vehicle>): Promise<Vehicle | null>;
  findUserById(userId: string): Promise<User | null>;
  getNextOrderCode(datePart: string): Promise<string>;
  findAllWithDetails(filter?: DispatchOrderFilter): Promise<DispatchOrderAggregate[]>;
  findAggregateById(idOrCode: string): Promise<DispatchOrderAggregate | null>;
  createOrderWithItems(input: CreateDispatchOrderRecordInput): Promise<DispatchOrderAggregate>;
  acceptOrderTransition(orderId: string, actualDeparture: Date): Promise<DispatchOrderAggregate | null>;
  completeOrderTransition(
    orderId: string,
    actualDeparture: Date,
    completedAt: Date
  ): Promise<DispatchOrderAggregate | null>;
  cancelOrderTransition(orderId: string, notes?: string | null): Promise<DispatchOrderAggregate | null>;
}
