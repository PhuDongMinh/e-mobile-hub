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
  statuses?: ReservationStatus[] | undefined;
  origin?: ParkingReservationOrigin | undefined;
  page?: number | undefined;
  limit?: number | undefined;
}

export interface ParkingReservationRecord extends ParkingReservation {
  hub?: Hub | null | undefined;
  parkingSpace?: ParkingSpace | null | undefined;
  session?: ParkingSession | null | undefined;
  activeChargingBookingCode?: string | null | undefined;
}

export interface ListParkingReservationsResult {
  items: ParkingReservationRecord[];
  total: number;
}

export interface CreatePlainReservationTxParams {
  reservation: ParkingReservation;
  maxAdvanceQuota: number;
  markSpaceReserved: boolean;
}

export interface ChangeReservationWindowTxParams {
  reservationId: string;
  /** Khoảng phải còn trống; gia hạn chỉ cần xét phần thêm vào. */
  checkFrom: Date;
  startTime?: Date | undefined;
  endTime: Date;
  timezoneOffset?: string | undefined;
  conflictMessage: string;
}

export interface CheckInParkingTxParams {
  reservationId: string;
  parkingSpaceId: string;
  session: ParkingSession;
}

export interface CancelOrEndParkingTxParams {
  reservationId: string;
  expectedStatus: ReservationStatus.CONFIRMED | ReservationStatus.CHECKED_IN;
  targetStatus: ReservationStatus.CANCELLED | ReservationStatus.COMPLETED;
  parkingSpaceId: string;
  cancelledAt?: Date | undefined;
  parkingSessionId?: string | undefined;
  checkOutAt?: Date | undefined;
  now: Date;
  arriveGraceMinutes: number;
}

export interface SweepExpiredParkingTxParams {
  reservationId: string;
  userId: string;
  parkingSpaceId: string;
  now: Date;
  arriveGraceMinutes: number;
  noShowSince: Date;
  maxNoShowsAllowed: number;
  penaltyEnd: Date;
}

export interface ReallocateFaultedReservationTxParams {
  parkingReservationId: string;
  activeChargingId?: string | undefined;
  newParkingSpaceId?: string | undefined;
  cancelReservation: boolean;
  clearChargingRequested: boolean;
  now: Date;
  markNewSpaceReserved: boolean;
}

export interface IParkingRepository {
  findHubById(hubId: string): Promise<Hub | null>;
  listHubs(): Promise<Hub[]>;
  findParkingSpaceById(spaceId: string): Promise<ParkingSpace | null>;
  listAllSpaces(hubId?: string): Promise<ParkingSpace[]>;
  findParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]>;
  /** Spaces eligible for plain private parking (no mounted ChargingPoint). */
  findEligibleParkingSpacesByHubId(hubId: string): Promise<ParkingSpace[]>;
  countEligibleParkingSpacesByHubId(hubId: string): Promise<number>;
  /** Spaces with an operational mounted ChargingPoint eligible for bundled parking + charging. */
  findChargingEligibleSpacesByHubId(hubId: string): Promise<ParkingSpace[]>;
  findConflictingReservations(
    slotId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ParkingReservation[]>;
  findConflictingSpaceIdsForHub(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<Set<string>>;
  findReservationByCode(bookingCode: string): Promise<ParkingReservation | null>;
  findReservationById(id: string): Promise<ParkingReservation | null>;
  listReservations(filter?: ListParkingReservationsFilter): Promise<ListParkingReservationsResult>;
  updateReservation(id: string, updates: Partial<ParkingReservation>): Promise<ParkingReservation | null>;
  updateParkingSpaceStatus(spaceId: string, status: ParkingSpaceStatus): Promise<ParkingSpace | null>;
  countActiveOverlappingPlainReservations(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<number>;
  getUserNoShowInfo(userId: string, since: Date): Promise<{ count: number; latestExpiredAt?: Date | undefined }>;
  findExpiredReservations(graceCutoff: Date): Promise<ParkingReservation[]>;
  findUpcomingConfirmedReservationsBySlotId(slotId: string, now: Date): Promise<ParkingReservation[]>;
  findUserById(userId: string): Promise<User | null>;
  updateUserBlockedUntil(userId: string, blockedUntil: Date | null): Promise<boolean>;

  // Auxiliary 1-1 ParkingSession (created on physical check-in)
  findSessionByReservationId(parkingReservationId: string): Promise<ParkingSession | null>;
  updateSession(id: string, updates: Partial<ParkingSession>): Promise<ParkingSession | null>;

  // Atomic transactions & race guards
  createPlainReservationTx(params: CreatePlainReservationTxParams): Promise<ParkingReservation>;
  changeReservationWindowTx(params: ChangeReservationWindowTxParams): Promise<void>;
  checkInParkingTx(params: CheckInParkingTxParams): Promise<ParkingReservation>;
  cancelOrEndParkingTx(params: CancelOrEndParkingTxParams): Promise<void>;
  sweepExpiredParkingReservationTx(params: SweepExpiredParkingTxParams): Promise<{ swept: boolean }>;
  reallocateFaultedReservationTx(params: ReallocateFaultedReservationTxParams): Promise<void>;
}
