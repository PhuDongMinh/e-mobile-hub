import state from '../../../state/memory/state.js';
import { MaintenanceTask, MaintenanceTeam } from '../maintenance.model.js';
import { Incident } from '../../incidents/incident.model.js';
import { Hub } from '../../hubs/hub.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import { ParkingSpace } from '../../parking/parking.model.js';
import { ChargingPoint } from '../../charging/charging.model.js';
import { IMaintenanceRepository } from './maintenance.repo.js';

// In-memory implementation over the shared app state (the MVP has no database yet).
export class MaintenanceMockRepository implements IMaintenanceRepository {
  async findAll(): Promise<MaintenanceTask[]> {
    return state.maintenanceTasks;
  }

  async findById(id: string): Promise<MaintenanceTask | null> {
    return state.maintenanceTasks.find((t) => t.id === id) ?? null;
  }

  async create(data: Partial<MaintenanceTask>): Promise<MaintenanceTask> {
    const now = new Date();
    const task = { createdAt: now, updatedAt: now, activity: [], ...data } as MaintenanceTask;
    state.maintenanceTasks.push(task);
    return task;
  }

  async update(id: string, data: Partial<MaintenanceTask>): Promise<MaintenanceTask | null> {
    const task = await this.findById(id);
    if (!task) return null;
    Object.assign(task, data, { updatedAt: new Date() });
    return task;
  }

  async delete(id: string): Promise<boolean> {
    const index = state.maintenanceTasks.findIndex((t) => t.id === id);
    if (index < 0) return false;
    state.maintenanceTasks.splice(index, 1);
    return true;
  }

  async findByAssignee(userId: string): Promise<MaintenanceTask[]> {
    return state.maintenanceTasks.filter((t) => t.assignedTo === userId);
  }

  async findTeamByUserId(userId: string): Promise<MaintenanceTeam | null> {
    return state.maintenanceTeams.find((team) => team.memberIds.includes(userId)) ?? null;
  }

  async findIncidentById(id: string): Promise<Incident | null> {
    return state.incidents.find((i) => i.id === id) ?? null;
  }

  async findHubById(id: string): Promise<Hub | null> {
    return state.hubs.find((h) => h.id === id) ?? null;
  }

  async findVehicleById(id: string): Promise<Vehicle | null> {
    return state.vehicles.find((v) => v.id === id) ?? null;
  }

  async findVehicleTypeById(id: string): Promise<VehicleType | null> {
    return state.vehicleTypes.find((t) => t.id === id) ?? null;
  }

  async findParkingSpaceById(id: string): Promise<ParkingSpace | null> {
    return state.parkingSpaces.find((p) => p.id === id) ?? null;
  }

  async findChargingPointById(id: string): Promise<ChargingPoint | null> {
    return state.chargingPoints.find((c) => c.id === id) ?? null;
  }
}

export const maintenanceRepository = new MaintenanceMockRepository();
