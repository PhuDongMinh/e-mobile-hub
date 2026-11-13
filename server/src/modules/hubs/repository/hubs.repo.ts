import { Hub } from '../hub.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import { ParkingSpace } from '../../parking/parking.model.js';
import { ChargingPoint, ChargingConnector } from '../../charging/charging.model.js';
import { ParkingReservation, ChargingReservation } from '../../bookings/reservations/reservation.model.js';
import { IBaseRepository } from '../../../core/interfaces/base.repository.js';

export interface IHubRepository extends IBaseRepository<Hub> {
  findByNameSearch(keyword: string): Promise<Hub[]>;
  getVehiclesByHubId(hubId: string): Promise<Vehicle[]>;
  getVehicleTypes(): Promise<VehicleType[]>;
  getParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]>;
  getParkingReservationsByHubId(hubId: string): Promise<ParkingReservation[]>;
  getChargingPointsByHubId(hubId: string): Promise<ChargingPoint[]>;
  getChargingConnectorsByHubId(hubId: string): Promise<ChargingConnector[]>;
  getChargingConnectorsByPointId(pointId: string): Promise<ChargingConnector[]>;
  getChargingReservationsByHubId(hubId: string): Promise<ChargingReservation[]>;
  updateVehicleAtHub(hubId: string, vehicleId: string, data: Partial<Vehicle>): Promise<Vehicle | null>;
  updateParkingSpaceAtHub(hubId: string, spaceId: string, data: Partial<ParkingSpace>): Promise<ParkingSpace | null>;
  updateChargingPointAtHub(hubId: string, pointId: string, data: Partial<ChargingPoint>): Promise<ChargingPoint | null>;
}
