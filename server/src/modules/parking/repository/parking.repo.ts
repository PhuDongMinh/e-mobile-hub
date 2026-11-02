import { ParkingSpace, ParkingReservation } from '../parking.model.js';
import { Hub } from '../../hubs/hub.model.js';
import { User } from '../../users/user.model.js';
import { ParkingSpaceStatus } from '@e-mobile-hub/shared/domain/enum';

export interface IParkingRepository {
  findHubById(hubId: string): Promise<Hub | null>;
  findParkingSpaceById(spaceId: string): Promise<ParkingSpace | null>;
  findParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]>;
  findEligibleParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]>;
  findConflictingReservations(
    slotId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ParkingReservation[]>;
  findReservationByCode(bookingCode: string): Promise<ParkingReservation | null>;
  findReservationById(id: string): Promise<ParkingReservation | null>;
  createReservation(reservation: ParkingReservation): Promise<ParkingReservation>;
  updateReservation(id: string, updates: Partial<ParkingReservation>): Promise<ParkingReservation | null>;
  updateParkingSpaceStatus(spaceId: string, status: ParkingSpaceStatus): Promise<ParkingSpace | null>;
  findActiveOverlappingReservationsByHub(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ParkingReservation[]>;
  getUserNoShowInfo(userId: string, since: Date): Promise<{ count: number; latestExpiredAt?: Date | undefined }>;
  findExpiredReservations(graceCutoff: Date): Promise<ParkingReservation[]>;
  findUpcomingConfirmedReservationsBySlotId(slotId: string, now: Date): Promise<ParkingReservation[]>;
  findUserById(userId: string): Promise<User | null>;
  updateUserBlockedUntil(userId: string, blockedUntil: Date | null): Promise<boolean>;
}
