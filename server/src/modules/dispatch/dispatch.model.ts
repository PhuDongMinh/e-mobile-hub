import { DispatchOrderStatus } from '@e-mobile-hub/shared/domain/enum';

export interface DispatchOrder {
  id: string;
  code: string; // Order code (e.g., DO-20260930-001)
  fromHubId: string; // Origin Hub (Surplus vehicles)
  toHubId: string; // Destination Hub (Deficit vehicles)
  createdBy: string; // Operator who created the dispatch order (UC-11)
  assignedTo?: string | null; // Staff/Driver responsible for transport
  status: DispatchOrderStatus; // default: 'PENDING'
  scheduledDeparture: Date; // Expected departure time
  actualDeparture?: Date | null;
  completedAt?: Date | null;
  notes?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DispatchOrderItem {
  id: string;
  dispatchOrderId: string;
  vehicleId: string; // Specific vehicle loaded for transport
  createdAt: Date;
}
