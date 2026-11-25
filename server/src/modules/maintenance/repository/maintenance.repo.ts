import { MaintenanceTask, MaintenanceTeam } from '../maintenance.model.js';
import { Incident } from '../../incidents/incident.model.js';
import { Hub } from '../../hubs/hub.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import { ParkingSpace } from '../../parking/parking.model.js';
import { ChargingPoint } from '../../charging/charging.model.js';
import { IBaseRepository } from '../../../core/interfaces/base.repository.js';

export interface IMaintenanceRepository extends IBaseRepository<MaintenanceTask> {
  findByAssignee(userId: string): Promise<MaintenanceTask[]>;
  findTeamByUserId(userId: string): Promise<MaintenanceTeam | null>;
  findIncidentById(id: string): Promise<Incident | null>;
  findHubById(id: string): Promise<Hub | null>;
  findVehicleById(id: string): Promise<Vehicle | null>;
  findVehicleTypeById(id: string): Promise<VehicleType | null>;
  findParkingSpaceById(id: string): Promise<ParkingSpace | null>;
  findChargingPointById(id: string): Promise<ChargingPoint | null>;
  // ADDED: UI-18 Unlock repaired equipment & mark incident RESOLVED upon task completion
  resolveIncidentAndUnlockEquipment?(incidentId: string, resolutionText: string): Promise<void>;
}
