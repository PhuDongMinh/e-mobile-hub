export interface VehicleTelemetryLog {
  id: string;
  vehicleId: string;
  tripId?: string | null; // Assigned ID if currently in a specific trip
  timestamp: Date; // default: now()
  latitude: number;
  longitude: number;
  speedKmh: number; // default: 0.00
  currentBatterySoc: number;
  isCharging: boolean; // default: false
}

export interface HubStateLog {
  id: string;
  hubId: string;
  timestamp: Date; // default: now() (Recorded periodically via background worker / IoT heartbeat)
  occupiedParkingSlots: number; // default: 0
  availableVehiclesCount: number; // default: 0
  activeChargingPowerKw: number; // default: 0.00
  gridLoadPercentage: number; // default: 0.00
}
