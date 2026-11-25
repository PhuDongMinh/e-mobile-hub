import {
  ReservationStatus,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';

export interface ListVehiclesQueryDto {
  hubId?: string | undefined;
  status?: VehicleStatus | string | undefined;
  category?: VehicleCategory | string | undefined;
}

export interface VehicleDto {
  id: string;
  code: string;
  plateNumber: string | null;
  vehicleTypeId: string;
  vehicleTypeName: string;
  category: VehicleCategory;
  maxRangeKm: number;
  maxChargingPowerKw: number;
  currentHubId: string | null;
  currentHubName: string | null;
  currentParkingSpaceId: string | null;
  currentSlotNumber: string | null;
  status: VehicleStatus;
  currentBatterySoc: number;
  rangeKm: number;
  totalDistanceKm: number;
  updatedAt: string;
}

export interface VehicleTripEstimateDto {
  pickupHubId: string;
  pickupHubName: string;
  destinationHubId: string;
  destinationHubName: string;
  estimatedDistanceKm: number;
  estimatedBatteryUsedPct: number;
  requiredBatterySoc: number;
  isBatterySufficient: boolean;
}

export interface VehicleDetailDto extends VehicleDto {
  tripEstimate: VehicleTripEstimateDto | null;
}

export interface RelocateVehiclesRequestDto {
  vehicleIds: string[];
  targetHubId: string;
}

export interface RelocateVehiclesResponseDto {
  targetHubId: string;
  targetHubName: string;
  relocatedCount: number;
  vehicles: Array<{
    id: string;
    code: string;
    currentParkingSpaceId: string | null;
    currentBatterySoc: number;
    status: VehicleStatus;
    autoChargeTriggered: boolean;
  }>;
}

export interface CreateVehicleReservationRequestDto {
  userId?: string | undefined;
  vehicleId: string;
  pickupHubId: string;
  destinationHubId: string;
}

export interface VehicleReservationItemDto {
  id: string;
  reservationId: string;
  userId: string;
  status: ReservationStatus;
  vehicle: {
    id: string;
    code: string;
    name: string;
    category: VehicleCategory;
    battery: number;
    rangeKm: number;
  };
  pickupHub: {
    id: string;
    name: string;
    address: string | null;
    latitude: number;
    longitude: number;
  };
  destinationHub: {
    id: string;
    name: string;
    address: string | null;
    latitude: number;
    longitude: number;
  };
  startTime: string;
  heldUntil: string;
  createdAt: string;
  updatedAt: string;
}

export interface PickupVehicleRequestDto {
  reservationId?: string | undefined;
  vehicleCode: string;
  destinationHubId?: string | undefined;
  userId?: string | undefined;
}

export interface PickupVehicleResponseDto {
  reservationId: string;
  tripId: string;
  mode: 'reservedPickup' | 'directPickup';
  chargingInterrupted: boolean;
  vehicle: {
    id: string;
    code: string;
    type: string;
    category: VehicleCategory;
    battery: number;
    rangeKm: number;
  };
  pickupHub: {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
  };
  destinationHub: {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
  } | null;
  reservationStatus: ReservationStatus;
  pickedUpAt: string;
}

export interface CancelVehicleReservationResponseDto {
  reservationId: string;
  status: ReservationStatus;
  vehicleId: string;
  cancelledAt: string;
}
