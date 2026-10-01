import { IVehicleReservationRepository } from './reservations.repository';
import { VehicleReservation } from './reservation.model';
import { ReservationStatus } from '@e-mobile-hub/shared/domain/enum';
import { randomUUID } from 'crypto';
import { state } from '../../../state/memory/state';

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
      id: randomUUID(),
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
      id: existing.id, // Prevent Partial data from overwriting required ID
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
