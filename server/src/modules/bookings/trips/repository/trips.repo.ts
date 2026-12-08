import { TripStatus, VehicleCategory } from '@e-mobile-hub/shared/domain/enum';
import { IBaseRepository } from '../../../../core/interfaces/base.repository.js';
import { Hub } from '../../../hubs/hub.model.js';
import { ParkingSpace } from '../../../parking/parking.model.js';
import { Vehicle, VehicleReservation, VehicleType } from '../../../vehicles/vehicle.model.js';
import { Trip } from '../trip.model.js';

export interface TripRecord extends Trip {
  vehicle?: (Vehicle & { vehicleType?: VehicleType | null | undefined }) | null | undefined;
  startHub?: Hub | null | undefined;
  endHub?: Hub | null | undefined;
  endParkingSpace?: ParkingSpace | null | undefined;
  reservation?:
    | (VehicleReservation & { destinationHub?: Hub | null | undefined })
    | null
    | undefined;
}

export interface ConfirmReturnTxParams {
  tripId: string;
  reservationId: string;
  vehicleId: string;
  returnHubId: string;
  preferredSpaceId?: string | undefined;
  preferCharger?: boolean | undefined;
  endTime: Date;
  distanceKm: number;
  endBatterySoc: number;
}

/** Vị trí mới nhất của xe trong một chuyến, lấy từ VehicleTelemetryLog. */
export interface TripPositionRecord {
  latitude: number;
  longitude: number;
  timestamp: Date;
}

export interface ITripRepository extends IBaseRepository<Trip> {
  findByUserId(userId: string): Promise<Trip[]>;
  findActiveByUserId(userId: string): Promise<TripRecord | null>;
  findByReservationId(reservationId: string): Promise<Trip | null>;
  findByIdDetailed(tripId: string): Promise<TripRecord | null>;
  listDetailed(filter?: {
    userId?: string | undefined;
    status?: TripStatus | undefined;
  }): Promise<TripRecord[]>;
  findHubById(hubId: string): Promise<Hub | null>;
  listActiveHubs(): Promise<Hub[]>;
  findAvailableReturnSpaces(
    hubId: string,
    category?: VehicleCategory,
    options?: { preferCharger?: boolean | undefined }
  ): Promise<ParkingSpace[]>;
  /** Dòng telemetry mới nhất của chuyến; null khi IoT chưa từng gửi vị trí cho chuyến này. */
  findLatestTripPosition(tripId: string, vehicleId: string): Promise<TripPositionRecord | null>;
  /** Trạng thái khóa hiện tại của xe (Vehicle.isLocked); null khi không tìm thấy xe. */
  findVehicleLockState(vehicleId: string): Promise<boolean | null>;
  confirmReturnTx(params: ConfirmReturnTxParams): Promise<{
    trip: TripRecord;
    assignedSpace: ParkingSpace;
  }>;
}
