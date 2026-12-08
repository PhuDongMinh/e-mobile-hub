import { HubStatus } from '@e-mobile-hub/shared/domain/enum';

export interface Hub {
  id: string;
  name: string; // E.g., HUB_HCMUT, HUB_KTX_A
  latitude: number;
  longitude: number;
  address?: string | null;
  totalParkingCapacity: number; // default: 0
  maxHubPowerKw: number; // default: 40.0
  status: HubStatus; // default: 'ACTIVE'
  createdAt: Date;
  updatedAt: Date;
}
