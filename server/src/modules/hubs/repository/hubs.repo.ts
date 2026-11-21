import { IBaseRepository } from '../../../core/interfaces/base.repository.js';
import { ChargingPoint, ChargingReservation } from '../../charging/charging.model.js';
import { ParkingReservation, ParkingSpace } from '../../parking/parking.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import { Hub } from '../hub.model.js';

export interface IHubRepository extends IBaseRepository<Hub> {
  findActiveHubs(search?: string): Promise<Hub[]>;
  findByNameSearch(keyword: string): Promise<Hub[]>;
  getVehicleTypes(): Promise<VehicleType[]>;
  getVehiclesByHubId(hubId: string): Promise<Vehicle[]>;
  getVehiclesForHubs(hubIds: string[]): Promise<Vehicle[]>;
  getParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]>;
  getParkingSpacesForHubs(hubIds: string[]): Promise<ParkingSpace[]>;
  getChargingPointsByHubId(hubId: string): Promise<ChargingPoint[]>;
  getChargingPointsForHubs(hubIds: string[]): Promise<ChargingPoint[]>;
  getParkingReservationsByHubId(hubId: string): Promise<ParkingReservation[]>;
  getChargingReservationsByHubId(hubId: string): Promise<ChargingReservation[]>;
  getOverlappingParkingReservations(
    hubIds: string[],
    startTime: Date,
    endTime: Date
  ): Promise<ParkingReservation[]>;
  getOverlappingChargingReservations(
    hubIds: string[],
    startTime: Date,
    endTime: Date
  ): Promise<ChargingReservation[]>;
  updateVehicleAtHub(hubId: string, vehicleId: string, data: Partial<Vehicle>): Promise<Vehicle | null>;
  updateParkingSpaceAtHub(
    hubId: string,
    spaceId: string,
    data: Partial<ParkingSpace>
  ): Promise<ParkingSpace | null>;
  updateChargingPointAtHub(
    hubId: string,
    pointId: string,
    data: Partial<ChargingPoint>
  ): Promise<ChargingPoint | null>;
  // ADDED: Create a charging point at a hub in PostgreSQL (UI-12)
  createChargingPointAtHub?(
    hubId: string,
    data: Partial<ChargingPoint>
  ): Promise<ChargingPoint>;
}
