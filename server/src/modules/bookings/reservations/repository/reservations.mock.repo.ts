import { 
  IVehicleReservationRepository, 
  IParkingReservationRepository, 
  IChargingReservationRepository 
} from './reservations.repo.js';
import { VehicleReservation, ParkingReservation, ChargingReservation } from '../reservation.model.js';
import { ReservationStatus, VehicleCategory } from '@e-mobile-hub/shared/domain/enum';
import { state } from '../../../../state/memory/state.js';

export class VehicleReservationMockRepository implements IVehicleReservationRepository {
  async findAll(): Promise<VehicleReservation[]> {
    return state.vehicleReservations;
  }

  async findById(id: string): Promise<VehicleReservation | null> {
    return state.vehicleReservations.find(r => r.id === id) || null;
  }

  async findByUserId(userId: string): Promise<VehicleReservation[]> {
    return state.vehicleReservations.filter(r => r.userId === userId);
  }

  async create(data: Partial<VehicleReservation>): Promise<VehicleReservation> {
    const newReservation: VehicleReservation = {
      id: data.id ?? `RES-V${Math.floor(100 + Math.random() * 900)}`,
      userId: data.userId!,
      vehicleId: data.vehicleId!,
      pickupHubId: data.pickupHubId!,
      destinationHubId: data.destinationHubId!,
      status: data.status ?? ReservationStatus.PENDING,
      startTime: data.startTime ?? new Date(),
      endTime: data.endTime ?? new Date(Date.now() + 15 * 60000), // Default 15 min timeout
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    
    state.vehicleReservations.push(newReservation);
    return newReservation;
  }

  async update(id: string, data: Partial<VehicleReservation>): Promise<VehicleReservation | null> {
    const index = state.vehicleReservations.findIndex(r => r.id === id);
    if (index === -1) return null;

    const existing = state.vehicleReservations[index];
    if (!existing) return null;

    state.vehicleReservations[index] = {
      ...existing,
      ...data,
      id: existing.id,
      updatedAt: new Date()
    } as VehicleReservation;
    
    return state.vehicleReservations[index];
  }

  async delete(id: string): Promise<boolean> {
    const index = state.vehicleReservations.findIndex(r => r.id === id);
    if (index === -1) return false;
    
    state.vehicleReservations.splice(index, 1);
    return true;
  }
}

export class ParkingReservationMockRepository implements IParkingReservationRepository {
  async findAll(): Promise<ParkingReservation[]> {
    return state.parkingReservations;
  }

  async findById(id: string): Promise<ParkingReservation | null> {
    return state.parkingReservations.find(r => r.id === id) || null;
  }

  async findByUserId(userId: string): Promise<ParkingReservation[]> {
    return state.parkingReservations.filter(r => r.userId === userId);
  }

  async create(data: Partial<ParkingReservation>): Promise<ParkingReservation> {
    const newReservation: ParkingReservation = {
      id: data.id ?? `RES-P${Math.floor(100 + Math.random() * 900)}`,
      userId: data.userId!,
      hubId: data.hubId!,
      parkingSpaceId: data.parkingSpaceId!,
      vehicleCategory: data.vehicleCategory ?? VehicleCategory.E_BIKE,
      status: data.status ?? ReservationStatus.PENDING,
      startTime: data.startTime ?? new Date(),
      endTime: data.endTime ?? new Date(Date.now() + 120 * 60000),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    
    state.parkingReservations.push(newReservation);
    return newReservation;
  }

  async update(id: string, data: Partial<ParkingReservation>): Promise<ParkingReservation | null> {
    const index = state.parkingReservations.findIndex(r => r.id === id);
    if (index === -1) return null;

    const existing = state.parkingReservations[index];
    if (!existing) return null;

    state.parkingReservations[index] = {
      ...existing,
      ...data,
      id: existing.id,
      updatedAt: new Date()
    } as ParkingReservation;
    
    return state.parkingReservations[index];
  }

  async delete(id: string): Promise<boolean> {
    const index = state.parkingReservations.findIndex(r => r.id === id);
    if (index === -1) return false;
    
    state.parkingReservations.splice(index, 1);
    return true;
  }
}

export class ChargingReservationMockRepository implements IChargingReservationRepository {
  async findAll(): Promise<ChargingReservation[]> {
    return state.chargingReservations;
  }

  async findById(id: string): Promise<ChargingReservation | null> {
    return state.chargingReservations.find(r => r.id === id) || null;
  }

  async findByUserId(userId: string): Promise<ChargingReservation[]> {
    return state.chargingReservations.filter(r => r.userId === userId);
  }

  async create(data: Partial<ChargingReservation>): Promise<ChargingReservation> {
    const newReservation: ChargingReservation = {
      id: data.id ?? `CR-${Math.floor(100 + Math.random() * 900)}`,
      userId: data.userId ?? null,
      vehicleId: data.vehicleId ?? null,
      hubId: data.hubId!,
      connectorId: data.connectorId!,
      appliedPolicyId: data.appliedPolicyId ?? null,
      startTime: data.startTime ?? new Date(),
      endTime: data.endTime ?? new Date(Date.now() + 60 * 60000),
      allocatedPowerKw: data.allocatedPowerKw ?? 7,
      status: data.status ?? ReservationStatus.PENDING,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    
    state.chargingReservations.push(newReservation);
    return newReservation;
  }

  async update(id: string, data: Partial<ChargingReservation>): Promise<ChargingReservation | null> {
    const index = state.chargingReservations.findIndex(r => r.id === id);
    if (index === -1) return null;

    const existing = state.chargingReservations[index];
    if (!existing) return null;

    state.chargingReservations[index] = {
      ...existing,
      ...data,
      id: existing.id,
      updatedAt: new Date()
    } as ChargingReservation;
    
    return state.chargingReservations[index];
  }

  async delete(id: string): Promise<boolean> {
    const index = state.chargingReservations.findIndex(r => r.id === id);
    if (index === -1) return false;
    
    state.chargingReservations.splice(index, 1);
    return true;
  }
}

export const vehicleReservationMockRepo = new VehicleReservationMockRepository();
export const parkingReservationMockRepo = new ParkingReservationMockRepository();
export const chargingReservationMockRepo = new ChargingReservationMockRepository();
