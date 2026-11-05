import { DispatchOrderStatus } from '@e-mobile-hub/shared/domain/enum';

export interface CreateDispatchOrderRequestDto {
  fromHubId: string;
  toHubId: string;
  assignedTo?: string | null;
  scheduledDeparture?: string;
  vehicleIds: string[];
  notes?: string | null;
}

export interface ListDispatchOrdersQueryDto {
  status?: string;
  hubId?: string;
  fromHubId?: string;
  toHubId?: string;
}

export interface DispatchOrderVehicleDto {
  id: string;
  code: string;
  vehicleTypeId: string;
  type: string;
  status: string;
  currentBatterySoc: number;
}

export interface DispatchOrderDetailDto {
  id: string;
  code: string;
  orderStatus: DispatchOrderStatus;
  status: DispatchOrderStatus;
  fromHubId: string;
  fromHubName: string;
  toHubId: string;
  toHubName: string;
  createdBy: string;
  assignedTo: string | null;
  assignedToName: string | null;
  scheduledDeparture: string;
  actualDeparture: string | null;
  completedAt: string | null;
  notes: string | null;
  vehicleCount: number;
  vehicleIds: string[];
  vehicles: DispatchOrderVehicleDto[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateDispatchOrderResponseDto {
  success: boolean;
  status: 'success';
  message: string;
  data: DispatchOrderDetailDto;
}

export interface HubBalanceSummaryDto {
  hubId: string;
  name: string;
  availableVehicles: number;
  totalParkingCapacity: number;
  targetVehicles: number;
  delta: number;
  balanceStatus: 'SURPLUS' | 'BALANCED' | 'DEFICIT';
}

export interface SuggestedDispatchPairDto {
  fromHubId: string;
  fromHubName: string;
  toHubId: string;
  toHubName: string;
  suggestedVehicleCount: number;
  availableVehicleIds: string[];
  reason: string;
}

export interface ListDispatchOrdersResponseDto {
  success: boolean;
  status: 'success';
  data: {
    items: DispatchOrderDetailDto[];
    totalItems: number;
    hubBalances: HubBalanceSummaryDto[];
    suggestedPairs: SuggestedDispatchPairDto[];
  };
}
