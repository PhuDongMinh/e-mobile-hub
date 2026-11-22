import { HubStatus } from '@e-mobile-hub/shared/domain/enum';
import {
  HubBalanceSummaryDto,
  SuggestedDispatchPairDto,
} from '../dispatch/dispatch.dto.js';

export interface HubActivitySummaryDto {
  hubId: string;
  hubCode: string;
  name: string;
  status: HubStatus;
  vehiclesAvailable: number;
  totalVehiclesAtHub: number;
  totalVehiclesLimit: number;
  parkingUsed: number;
  parkingTotal: number;
  chargingOnline: number;
  chargingTotal: number;
  openIncidentsCount: number;
  hubOperatorName: string | null;
}

export interface NetworkOverviewDto {
  totalHubs: number;
  totalSharedVehicles: number;
  totalAvailableVehicles: number;
  totalParkingSpaces: number;
  totalChargingPoints: number;
  hubs: HubActivitySummaryDto[];
  hubBalances?: HubBalanceSummaryDto[];
  suggestedPairs?: SuggestedDispatchPairDto[];
}
