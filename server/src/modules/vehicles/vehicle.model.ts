import { VehicleCategory, /* ConnectorType, */ VehicleStatus } from '@e-mobile-hub/shared/domain/enum';

export interface VehicleType {
  id: string;
  name: string; // E.g., Trekk E-Bike Gen2, Dat Bike Weaver++
  category: VehicleCategory; // default: 'E_BIKE'
  batteryCapacityKwh: number; // Nominal battery capacity (kWh)
  maxRangeKm: number; // Maximum travel range (km)
  // [DEPRECATED / REMOVED FROM ENUM]: ConnectorType merged/removed in shared/src/domain/enum.ts
  // compatibleConnectorType: ConnectorType; // default: 'AC_STANDARD_PLUG' (Matches connector_type of charging_connectors)
  maxChargingPowerKw: number; // Maximum charging power intake (kW)
  createdAt: Date;
  updatedAt: Date;
}

export interface Vehicle {
  id: string;
  vehicleTypeId: string;
  code: string; // QR code on the vehicle body for scan-to-rent (UC-04)
  plateNumber?: string | null; // License plate number
  currentHubId?: string | null; // Hub where the vehicle is parked; NULL when in a trip (IN_USE) or relocating (RELOCATING)
  currentParkingSpaceId?: string | null; // Specific parking slot; points to a slot with allocation_type SHARED_ONLY or FLEXIBLE
  status: VehicleStatus; // default: 'AVAILABLE'
  currentBatterySoc: number; // default: 100.00 (Consider real-time vs periodic update)
  totalDistanceKm: number; // default: 0.00 (Total accumulated ODO for periodic maintenance)
  createdAt: Date;
  updatedAt: Date;
}
