import { HubStatus } from '@e-mobile-hub/shared/domain/enum';

export interface HubActivitySummaryDto {
  hubId: string;
  name: string;
  status: HubStatus;
  vehiclesAvailable: number;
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
  totalParkingSpaces: number;
  totalChargingPoints: number;
  hubs: HubActivitySummaryDto[];
}
