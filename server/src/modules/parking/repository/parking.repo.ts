import {
  ParkingReservationOrigin,
  ParkingSpaceStatus,
  ReservationStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { Hub } from '../../hubs/hub.model.js';
import { User } from '../../users/user.model.js';
import { ParkingSpace, ParkingReservation, ParkingSession } from '../parking.model.js';

export interface ListParkingReservationsFilter {
  userId?: string | undefined;
  hubId?: string | undefined;
  status?: ReservationStatus | undefined;
  origin?: ParkingReservationOrigin | undefined;
}

export interface IParkingRepository {
  findHubById(hubId: string): Promise<Hub | null>;
  listHubs(): Promise<Hub[]>;
  findParkingSpaceById(spaceId: string): Promise<ParkingSpace | null>;
  findParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]>;
  /** Spaces eligible for plain private parking (no mounted ChargingPoint). */
  findEligibleParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]>;
  /** Spaces with an operational mounted ChargingPoint eligible for bundled parking + charging. */
  findChargingEligibleSpacesByHubId(hubId: string): Promise<ParkingSpace[]>;
  findConflictingReservations(
    slotId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ParkingReservation[]>;
  findReservationByCode(bookingCode: string): Promise<ParkingReservation | null>;
  findReservationById(id: string): Promise<ParkingReservation | null>;
  listReservations(filter?: ListParkingReservationsFilter): Promise<ParkingReservation[]>;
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

  // Auxiliary 1-1 ParkingSession (created on physical check-in)
  findSessionByReservationId(parkingReservationId: string): Promise<ParkingSession | null>;
  createSession(session: ParkingSession): Promise<ParkingSession>;
  updateSession(id: string, updates: Partial<ParkingSession>): Promise<ParkingSession | null>;
}
