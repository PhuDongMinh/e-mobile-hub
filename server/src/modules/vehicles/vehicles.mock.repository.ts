import { IVehicleRepository } from './vehicles.repository';
import { Vehicle } from './vehicle.model';
import { state } from '../../state/memory/state';
import { randomUUID } from 'crypto';
import { VehicleStatus } from '@e-mobile-hub/shared/domain/enum';

export class VehicleMockRepository implements IVehicleRepository {
  async findAll(): Promise<Vehicle[]> {
    return state.vehicles;
  }

  async findById(id: string): Promise<Vehicle | null> {
    return state.vehicles.find(v => v.id === id) || null;
  }

  async findByHubId(hubId: string): Promise<Vehicle[]> {
    return state.vehicles.filter(v => v.currentHubId === hubId);
  }

  async create(data: Partial<Vehicle>): Promise<Vehicle> {
    const newVehicle: Vehicle = {
      id: randomUUID(),
      vehicleTypeId: data.vehicleTypeId!,
      code: data.code!,
      status: data.status ?? VehicleStatus.AVAILABLE,
      currentBatterySoc: data.currentBatterySoc ?? 100,
      totalDistanceKm: data.totalDistanceKm ?? 0,
      createdAt: new Date(),
      updatedAt: new Date(),
      currentHubId: data.currentHubId ?? null,
      currentParkingSpaceId: data.currentParkingSpaceId ?? null,
      plateNumber: data.plateNumber ?? null
    };
    state.vehicles.push(newVehicle);
    return newVehicle;
  }

  async update(id: string, data: Partial<Vehicle>): Promise<Vehicle | null> {
    const index = state.vehicles.findIndex(v => v.id === id);
    if (index === -1) return null;
    
    const existing = state.vehicles[index];
    if (!existing) return null;

    state.vehicles[index] = {
      ...existing,
      ...data,
      id: existing.id,
      updatedAt: new Date()
    } as Vehicle;
    
    return state.vehicles[index];
  }

  async delete(id: string): Promise<boolean> {
    const index = state.vehicles.findIndex(v => v.id === id);
    if (index === -1) return false;
    state.vehicles.splice(index, 1);
    return true;
  }
}
