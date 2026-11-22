import { DispatchOrderStatus } from '@e-mobile-hub/shared/domain/enum';

export type DispatchUiStatus =
  | 'awaiting'
  | 'transit'
  | 'completed'
  | 'partial'
  | 'rejected'
  | 'cancelled';

export interface CreateDispatchOrderRequestDto {
  fromHubId?: string;
  fromId?: string;
  toHubId?: string;
  toId?: string;
  assignedTo?: string | null;
  scheduledDeparture?: string;
  vehicleIds?: string[];
  vehicleType?: string;
  kind?: string;
  quantity?: number;
  qty?: number;
  notes?: string | null;
}

export interface AcceptDispatchOrderRequestDto {
  vehicleIds?: string[];
  notes?: string | null;
}

export interface CompleteDispatchOrderRequestDto {
  deliveredCount?: number;
  moved?: number;
  deliveredVehicleIds?: string[];
  reason?: string | null;
  notes?: string | null;
}

export interface ListDispatchOrdersQueryDto {
  status?: string | undefined;
  hubId?: string | undefined;
  fromHubId?: string | undefined;
  toHubId?: string | undefined;
}

export interface DispatchOrderVehicleDto {
  id: string;
  code: string;
  vehicleTypeId: string;
  type: string;
  kind: string;
  status: string;
  currentBatterySoc: number;
}

export interface DispatchOrderDetailDto {
  id: string;
  code: string;
  orderStatus: DispatchOrderStatus;
  status: DispatchOrderStatus;
  uiStatus: DispatchUiStatus;
  fromHubId: string;
  fromHubCode: string;
  fromHubName: string;
  toHubId: string;
  toHubCode: string;
  toHubName: string;
  createdBy: string;
  assignedTo: string | null;
  assignedToName: string | null;
  hubOperatorName: string | null;
  scheduledDeparture: string;
  actualDeparture: string | null;
  completedAt: string | null;
  notes: string | null;
  shortReason: string | null;
  vehicleKind: string;
  vehicleCount: number;
  requestedCount: number;
  deliveredCount: number;
  isPartial: boolean;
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
  hubCode: string;
  name: string;
  availableVehicles: number;
  totalVehiclesAtHub: number;
  totalParkingCapacity: number;
  targetVehicles: number;
  floorVehicles: number;
  spareVehicles: number;
  delta: number;
  balanceStatus: 'SURPLUS' | 'BALANCED' | 'DEFICIT';
  hubOperatorName: string | null;
  availableByCategory: Record<string, number>;
}

export interface SuggestedDispatchPairDto {
  fromHubId: string;
  fromHubCode: string;
  fromHubName: string;
  toHubId: string;
  toHubCode: string;
  toHubName: string;
  suggestedVehicleCount: number;
  vehicleType: string;
  vehicleKind: string;
  availableVehicleIds: string[];
  beforePct: number;
  afterPct: number;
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
