import { SpaceAllocationType, VehicleCategory, ParkingSpaceStatus } from '@e-mobile-hub/shared/domain/enum';

export interface ParkingSpace {
  id: string;
  hubId: string;
  slotNumber: string; // Slot code in the Hub (e.g., P-A01)
  allocationType: SpaceAllocationType; // default: 'SHARED_ONLY'
  allowedVehicleType: VehicleCategory; // default: 'E_MOTORCYCLE'
  status: ParkingSpaceStatus; // default: 'AVAILABLE'
  createdAt: Date;
  updatedAt: Date;
}
