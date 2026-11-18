import {
  ChargingPointStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { Hub } from '../../hubs/hub.model.js';
import {
  ParkingReservation,
  ParkingSession,
  ParkingSpace,
} from '../../parking/parking.model.js';
import { Vehicle } from '../../vehicles/vehicle.model.js';
import {
  ChargingPoint,
  ChargingReservation,
  ChargingSession,
} from '../charging.model.js';

export interface ActiveChargingContextQuery {
  userId?: string | null | undefined;
  parkingReservationId?: string | null | undefined;
  vehicleId?: string | null | undefined;
}

export interface ListChargingReservationsFilter {
  userId?: string | undefined;
  hubId?: string | undefined;
  status?: ReservationStatus | undefined;
  source?: string | undefined;
}

export interface CreateBundledChargingParams {
  parkingSpaceId: string;
  chargingPointId: string;
  newParkingReservation?: ParkingReservation | undefined;
  attachToExistingParkingReservationId?: string | undefined;
  chargingReservation: ChargingReservation;
  markHardwareReserved: boolean;
}

export interface PlugInCombinedParams {
  chargingReservationId: string;
  chargingPointId: string;
  parkingSpaceId?: string | null | undefined;
  autoCheckInParkingReservationId?: string | null | undefined;
  newParkingSession?: ParkingSession | null | undefined;
  newChargingSession: ChargingSession;
}

export interface StopCombinedParams {
  chargingReservationId: string;
  chargingSessionId: string;
  chargingPointId: string;
  parkingSpaceId?: string | null | undefined;
  parkingReservationId?: string | null | undefined;
  parkingSessionId?: string | null | undefined;
  closeParkingToo: boolean;
  nextParkingStatus: ParkingSpaceStatus;
  nextChargerStatus: ChargingPointStatus;
  endedAt: Date;
  finalBattery?: number | null | undefined;
  totalEnergyKwh: number;
}

export interface CancelOrExpireChargingParams {
  chargingReservationId: string;
  chargingPointId: string;
  targetStatus: ReservationStatus.CANCELLED | ReservationStatus.EXPIRED;
  cancelledAt?: Date | null | undefined;
  parkingReservationId?: string | null | undefined;
  parkingSpaceId?: string | null | undefined;
  cancelOrExpireParkingToo: boolean;
  nextParkingStatus?: ParkingSpaceStatus | undefined;
  nextChargerStatus: ChargingPointStatus;
}

export interface RescheduleCombinedParams {
  parkingReservationId: string;
  parkingUpdates: {
    parkingSpaceId?: string | undefined;
    startTime: Date;
    endTime: Date;
    timezoneOffset?: string | undefined;
  };
  chargingReservationId?: string | undefined;
  chargingUpdates?: {
    chargingPointId: string;
    port?: number | null | undefined;
    allocatedPowerKw?: number | undefined;
    startTime: Date;
    endTime: Date;
    timezoneOffset?: string | undefined;
  } | undefined;
  oldHardwareRelease?: {
    parkingSpaceId: string;
    nextParkingStatus: ParkingSpaceStatus;
    chargingPointId?: string | null | undefined;
    nextChargerStatus?: ChargingPointStatus | undefined;
  } | undefined;
  newHardwareReserve?: {
    parkingSpaceId: string;
    chargingPointId?: string | null | undefined;
  } | undefined;
}

export interface IChargingRepository {
  listChargersByHub(hubId: string): Promise<ChargingPoint[]>;
  findChargerById(chargerId: string): Promise<ChargingPoint | null>;
  findChargerByParkingSpaceId(parkingSpaceId: string): Promise<ChargingPoint | null>;
  updateChargerStatus(chargerId: string, status: ChargingPointStatus): Promise<ChargingPoint | null>;
  listAllChargers(): Promise<ChargingPoint[]>;

  findParkingSpaceById(spaceId: string): Promise<ParkingSpace | null>;
  updateParkingSpaceStatus(spaceId: string, status: ParkingSpaceStatus): Promise<ParkingSpace | null>;

  findHubById(hubId: string): Promise<Hub | null>;
  listHubs(): Promise<Hub[]>;

  // Schedule & Overlap checks (two tables: charging_reservations + parking_reservations)
  findOverlappingReservationsForCharger(
    chargingPointId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ChargingReservation[]>;
  findOverlappingParkingForSpace(
    parkingSpaceId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<ParkingReservation[]>;

  // Tier 1: ChargingReservation
  findActiveReservationByContext(query: ActiveChargingContextQuery): Promise<ChargingReservation | null>;
  findActiveReservationsByHub(hubId: string): Promise<ChargingReservation[]>;
  findActiveReservations(): Promise<ChargingReservation[]>;
  findActiveReservationsByParkingReservationId(parkingReservationId: string): Promise<ChargingReservation[]>;
  findReservationByIdOrCode(idOrCode: string): Promise<ChargingReservation | null>;
  createReservation(reservation: ChargingReservation): Promise<ChargingReservation>;
  updateReservation(id: string, updates: Partial<ChargingReservation>): Promise<ChargingReservation | null>;
  listReservations(filter?: ListChargingReservationsFilter): Promise<ChargingReservation[]>;

  // Tier 2: Auxiliary 1-1 ChargingSession (created on plug-in)
  findSessionByReservationId(chargingReservationId: string): Promise<ChargingSession | null>;
  findSessionById(sessionId: string): Promise<ChargingSession | null>;
  createSession(session: ChargingSession): Promise<ChargingSession>;
  updateSession(id: string, updates: Partial<ChargingSession>): Promise<ChargingSession | null>;

  // Atomic Paired Transactions (Parking + Charging consistency)
  createBundledReservationsTx(params: CreateBundledChargingParams): Promise<ChargingReservation>;
  plugInCombinedTx(params: PlugInCombinedParams): Promise<ChargingSession>;
  stopCombinedTx(params: StopCombinedParams): Promise<void>;
  cancelOrExpireChargingTx(params: CancelOrExpireChargingParams): Promise<void>;
  rescheduleCombinedTx(params: RescheduleCombinedParams): Promise<void>;

  // Fleet Vehicle (HUB_VEHICLE) operations
  findVehicleById(vehicleId: string): Promise<Vehicle | null>;
  updateVehicle(vehicleId: string, updates: Partial<Vehicle>): Promise<Vehicle | null>;
  countActiveChargingSessions(hubId?: string): Promise<number>;
  createFleetRequestTx(params: {
    reservation: ChargingReservation;
    vehicleId: string;
    batterySoc: number;
    hubId: string;
  }): Promise<ChargingReservation>;
  plugInFleetTx(params: {
    chargingReservationId: string;
    chargingPointId: string;
    parkingSpaceId?: string | null | undefined;
    vehicleId: string;
    newChargingSession: ChargingSession;
  }): Promise<ChargingSession>;
  stopFleetTx(params: {
    chargingReservationId: string;
    chargingSessionId: string;
    chargingPointId: string;
    parkingSpaceId?: string | null | undefined;
    vehicleId: string;
    endedAt: Date;
    finalBattery: number;
    totalEnergyKwh: number;
    nextVehicleStatus: VehicleStatus;
    nextVehicleParkingSpaceId?: string | null | undefined;
    nextParkingStatus: ParkingSpaceStatus;
    nextChargerStatus: ChargingPointStatus;
  }): Promise<void>;
}
