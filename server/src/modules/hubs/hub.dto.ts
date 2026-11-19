import type { HubServiceMode } from '@e-mobile-hub/shared/domain/enum';

export type { HubServiceMode };

export interface HubSummaryDto {
  id: string;
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
  totalParkingCapacity: number;
  status: string;
  updatedAt: string;
}

export interface SearchVehicleHubsQueryDto {
  search?: string | undefined;
  startTime?: string | undefined;
  endTime?: string | undefined;
}

export interface SearchParkingChargingHubsQueryDto {
  service?: HubServiceMode | string | undefined;
  startTime?: string | undefined;
  endTime?: string | undefined;
  search?: string | undefined;
}

export interface HubVehicleBreakdownDto {
  eBike: number;
  eMotorcycle: number;
  eMoped: number;
  totalAvailable: number;
}

export interface HubVehicleSearchItemDto extends HubSummaryDto {
  vehicles: HubVehicleBreakdownDto;
}

export interface SearchVehicleHubsResponseDto {
  hubs: HubVehicleSearchItemDto[];
}

export interface HubParkingAvailabilitySummaryDto {
  availableWithoutCharger: number;
  availableWithCharger: number;
  totalAvailable: number;
  occupiedSpaces: number;
  totalSpaces: number;
}

export interface HubChargingAvailabilitySummaryDto {
  availableChargers: number;
  totalChargers: number;
  maxPowerKw: number;
  status: 'available' | 'unavailable';
}

export interface HubParkingChargingSearchItemDto extends HubSummaryDto {
  parking: HubParkingAvailabilitySummaryDto;
  charging: HubChargingAvailabilitySummaryDto;
}

export interface SearchParkingChargingHubsResponseDto {
  hubs: HubParkingChargingSearchItemDto[];
  timeWindow: {
    startTime: string;
    endTime: string;
  };
}

export interface HubVehicleItemDto {
  id: string;
  code: string;
  plateNumber: string | null;
  vehicleTypeId: string;
  vehicleTypeName: string;
  category: 'E_BIKE' | 'E_MOTORCYCLE' | 'E_MOPED';
  status: string;
  battery: number;
  currentBatterySoc: number;
  range: number;
  totalDistanceKm: number;
  currentParkingSpaceId: string | null;
  updatedAt: string;
}

export interface HubVehicleDetailResponseDto {
  hub: HubVehicleSearchItemDto;
  vehicles: HubVehicleItemDto[];
}

export interface HubAttachedChargerSummaryDto {
  id: string;
  code: string;
  model: string | null;
  maxPowerKw: number;
  status: string;
  isAvailableInWindow: boolean;
}

export interface HubParkingSpaceOptionDto {
  id: string;
  slotNumber: string;
  allocationType: string;
  allowedVehicleType: string;
  status: string;
  isAvailableInWindow: boolean;
  hasCharger: boolean;
  charger: HubAttachedChargerSummaryDto | null;
  updatedAt: string;
}

export interface HubChargerOptionDto {
  id: string;
  code: string;
  model: string | null;
  maxPowerKw: number;
  status: string;
  isAvailableInWindow: boolean;
  parkingSpace: {
    id: string;
    slotNumber: string;
    allocationType: string;
    allowedVehicleType: string;
  } | null;
  updatedAt: string;
}

export interface HubParkingChargingDetailResponseDto {
  hub: HubSummaryDto;
  timeWindow: {
    startTime: string;
    endTime: string;
  };
  parkingSummary: {
    totalSpaces: number;
    availableWithoutCharger: number;
    availableWithCharger: number;
    totalAvailable: number;
  };
  parkingSpaces: HubParkingSpaceOptionDto[];
  chargingSummary: {
    totalChargers: number;
    availableChargers: number;
    maxPowerKw: number;
  };
  chargers: HubChargerOptionDto[];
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

export interface HubResourceChargingPointDto {
  id: string;
  code: string;
  model: string | null;
  maxPowerKw: number;
  parkingSpaceId: string | null;
  status: string;
  updatedAt: string;
}

export interface GetHubResourcesQueryDto {
  vehicleStatus?: string | undefined;
  parkingStatus?: string | undefined;
  chargingStatus?: string | undefined;
  search?: string | undefined;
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
