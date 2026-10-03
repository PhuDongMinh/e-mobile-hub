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
