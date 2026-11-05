import { ITripRepository } from './trips.repo.js';
import { Trip } from '../trip.model.js';
import { TripStatus } from '@e-mobile-hub/shared/domain/enum';
import { state } from '../../../../state/memory/state.js';

export class TripMockRepository implements ITripRepository {
  async findAll(): Promise<Trip[]> {
    return state.trips;
  }

  async findById(id: string): Promise<Trip | null> {
    return state.trips.find(t => t.id === id) || null;
  }

  async findByUserId(userId: string): Promise<Trip[]> {
    return state.trips.filter(t => {
      if (t.userId === userId) return true;
      // Also fallback to check through reservation if userId not directly on trip
      const res = state.vehicleReservations.find(r => r.id === t.reservationId);
      return res?.userId === userId;
    });
  }

  async findActiveByUserId(userId: string): Promise<Trip | null> {
    return (
      state.trips.find(t => {
        if (t.status !== TripStatus.ONGOING) return false;
        if (t.userId === userId) return true;
        const res = state.vehicleReservations.find(r => r.id === t.reservationId);
        return res?.userId === userId;
      }) || null
    );
  }

  async findByReservationId(reservationId: string): Promise<Trip | null> {
    return state.trips.find(t => t.reservationId === reservationId) || null;
  }

  async create(data: Partial<Trip>): Promise<Trip> {
    const newTrip: Trip = {
      id: data.id ?? `TRIP-${Math.floor(100000 + Math.random() * 900000)}`,
      userId: data.userId,
      vehicleId: data.vehicleId,
      reservationId: data.reservationId!,
      startHubId: data.startHubId!,
      startParkingSpaceId: data.startParkingSpaceId || 'parking-1',
      startTime: data.startTime ?? new Date(),
      startBatterySoc: data.startBatterySoc ?? 100,
      endHubId: data.endHubId ?? null,
      endParkingSpaceId: data.endParkingSpaceId ?? null,
      endTime: data.endTime ?? null,
      endBatterySoc: data.endBatterySoc ?? null,
      distanceKm: data.distanceKm ?? 0,
      status: data.status ?? TripStatus.ONGOING,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    state.trips.push(newTrip);
    return newTrip;
  }

  async update(id: string, data: Partial<Trip>): Promise<Trip | null> {
    const index = state.trips.findIndex(t => t.id === id);
    if (index === -1) return null;

    const existing = state.trips[index];
    if (!existing) return null;

    state.trips[index] = {
      ...existing,
      ...data,
      id: existing.id,
      updatedAt: new Date(),
    } as Trip;

    return state.trips[index];
  }

  async delete(id: string): Promise<boolean> {
    const index = state.trips.findIndex(t => t.id === id);
    if (index === -1) return false;

    state.trips.splice(index, 1);
    return true;
  }
}

export const tripMockRepo = new TripMockRepository();

