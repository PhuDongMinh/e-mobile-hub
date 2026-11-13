import {
  ConnectorStatus,
  ConnectorType,
} from '@e-mobile-hub/shared/domain/enum';

export type HubServiceMode = 'ride' | 'parking' | 'charging';

export interface SearchHubsRequestDto {
  service?: HubServiceMode | string;
  search?: string;
  locationName?: string;
  lat?: number;
  lng?: number;
  latitude?: number;
  longitude?: number;
  startLat?: number;
  startLng?: number;
  destLat?: number;
  destLng?: number;
  destinationLat?: number;
  destinationLng?: number;
  dropoffLat?: number;
  dropoffLng?: number;
  radius?: number;
  maxDistance?: number;
  startTime?: string;
  endTime?: string;
}

export interface HubLocationDto {
  latitude: number;
  longitude: number;
}

export interface HubVehicleBreakdownDto {
  'e-bike': number;
  'e-motocycle': number;
  'e-motorcycle': number;
  'e-moped': number;
}

export interface HubRideResourcesDto {
  vehicles: HubVehicleBreakdownDto;
  parkingSpace: number;
  charginPoint: number;
  chargingPoint: number;
}

export interface HubParkingSummaryDto {
  availSpace: number;
  occupiedSpace: number;
  totalSpace: number;
}

export interface HubChargingSummaryDto {
  availablePorts: number;
  totalPorts: number;
  queueLength: number;
  powerKw: number;
  status: 'available' | 'unavailable';
}

export interface HubSearchResultItemDto {
  id: string;
  hubId: string;
  name: string;
  address?: string | null;
  latitude: number;
  longitude: number;
  location: HubLocationDto;
  distance?: number;
  distanceM?: number;
  totalParkingCapacity: number;
  resources: HubRideResourcesDto;
  parking: HubParkingSummaryDto;
  charging: HubChargingSummaryDto;
  status: string;
  updatedAt: string;
}

export interface SearchHubsResponseDto {
  success: boolean;
  data: {
    hubs: HubSearchResultItemDto[];
    dropoffHubs?: HubSearchResultItemDto[];
  };
  hubs: HubSearchResultItemDto[];
  dropoffHubs?: HubSearchResultItemDto[];
  meta: {
    service: string;
    radiusM?: number;
    startTime?: string;
    endTime?: string;
    total: number;
    dropoffTotal?: number;
  };
}

export interface HubVehicleItemDto {
  id: string;
  code: string;
  vehicleTypeId: string;
  type: 'E-BIKE' | 'E-MOTORCYCLE' | 'E_MOPED';
  status: string;
  battery: number;
  currentBatterySoc: number;
  range: number;
  totalDistanceKm: number;
  updatedAt: string;
}

export interface HubSlotItemDto {
  id: string;
  code?: string;
  slotNumber?: string;
  description: string;
  allocationType?: string;
  allowedVehicleType?: string;
  powerKw?: number;
  status: string;
}

// ============================================================================
// UI-12: Hub Resource Detail (System Operator & Hub Operator)
// ============================================================================

export interface HubResourceParkingSpaceDto {
  id: string;
  slotNumber: string;
  allocationType: string;
  allowedVehicleType: string;
  status: string;
  updatedAt: string;
}

export interface HubResourceVehicleDto {
  id: string;
  code: string;
  plateNumber: string | null;
  vehicleTypeId: string;
  type: string;
  status: string;
  currentBatterySoc: number;
  currentParkingSpaceId: string | null;
  totalDistanceKm: number;
  updatedAt: string;
}

export interface HubResourceConnectorDto {
  id: string;
  connectorNumber: number;
  type: ConnectorType;
  status: ConnectorStatus;
  maxOutputPowerKw: number;
  parkingSpaceId: string | null;
  updatedAt: string;
}

export interface HubResourceChargingPointDto {
  id: string;
  code: string;
  model: string | null;
  maxPowerKw: number;
  status: string;
  connectors: HubResourceConnectorDto[];
  updatedAt: string;
}

export interface GetHubResourcesQueryDto {
  vehicleStatus?: string;
  parkingStatus?: string;
  chargingStatus?: string;
  search?: string;
}

export interface HubResourceDetailResponseDto {
  success: boolean;
  status: 'success';
  message: string;
  data: {
    hubId: string;
    name: string;
    address: string | null;
    status: string;
    totalParkingCapacity: number;
    summary: {
      vehiclesAvailable: number;
      vehiclesTotal: number;
      parkingAvailable: number;
      parkingUsed: number;
      parkingTotal: number;
      chargingOperational: number;
      chargingTotal: number;
    };
    parkingSpaces: HubResourceParkingSpaceDto[];
    vehicles: HubResourceVehicleDto[];
    chargingPoints: HubResourceChargingPointDto[];
  };
}
