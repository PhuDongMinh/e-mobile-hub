export interface CreateVehicleReservationRequest {
  userId: string;
  vehicleId: string;
  pickupHubId: string;
  destinationHubId: string;
}

export interface CreateVehicleReservationResponse {
  success: boolean;
  message: string;
  data?: any;
}

export interface GetReservationsQueryDto {
  type?: 'vehicle' | 'parking' | 'charging' | undefined;
  userId?: string | undefined;
  status?: string | undefined;
}

export interface VehicleReservationItemDto {
  reservationId: string;
  type: 'vehicle';
  vehicle: {
    vehicleId: string;
    name: string;
    code: string;
    category?: string | undefined;
    battery?: number | undefined;
  };
  hub: {
    hubId: string;
    name: string;
    address?: string | undefined;
  };
  destinationHub?: {
    hubId: string;
    name: string;
  } | null | undefined;
  status: string;
  heldUntil: string;
  startTime: string;
  createdAt: string;
}

export interface ParkingReservationItemDto {
  reservationId: string;
  type: 'parking';
  parkingSpace: {
    spaceId: string;
    slotNumber?: string | undefined;
    hubId: string;
    hubName: string;
  };
  startTime: string;
  endTime: string;
  arrivalDeadline: string;
  status: string;
}

export interface ChargingRequestItemDto {
  requestId: string;
  type: 'charging';
  charger: {
    chargerId: string;
    code?: string | undefined;
    hubId: string;
    hubName: string;
  };
  queuePosition?: number | undefined;
  battery?: number | undefined;
  confirmedAt?: string | null | undefined;
  status: string;
  createdAt?: string | undefined;
}

export interface PickupReservationRequestDto {
  reservationId?: string | undefined;
  vehicleId?: string | undefined;
  vehicleCode: string;
  userId?: string | undefined;
}

export interface CancelReservationResponseDto {
  reservationId: string;
  status: string;
  vehicleId?: string | undefined;
  cancelledAt: string;
}
