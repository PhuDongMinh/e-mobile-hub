import { IncidentTargetType, IncidentSeverity, IncidentStatus } from '@e-mobile-hub/shared/domain/enum';

export interface Incident {
  id: string;
  code: string; // Incident code (e.g., INC-2026-0042)
  hubId: string; // Hub where the incident occurred
  reporterId: string; // User/Student who reported
  assignedTo?: string | null; // Maintenance Staff ID
  targetType: IncidentTargetType;
  vehicleId?: string | null; // Assigned if targetType = VEHICLE
  chargingPointId?: string | null; // Assigned if targetType = CHARGING_POINT
  // [DEPRECATED / REMOVED]: IncidentTargetType.CONNECTOR & ChargingConnector were removed
  // connectorId?: string | null; // Assigned if targetType = CONNECTOR
  parkingSpaceId?: string | null; // Assigned if targetType = PARKING_SPACE
  title: string;
  description: string;
  images?: string[] | null; // Array of image URLs
  severity: IncidentSeverity; // default: 'MEDIUM'
  status: IncidentStatus; // default: 'REPORTED'
  reportedAt: Date; // default: now()
  assignedAt?: Date | null;
  startedAt?: Date | null; // Time when technician started repairing
  resolvedAt?: Date | null;
  resolutionResult?: string | null; // Notes on repair result, replaced parts
  createdAt: Date;
  updatedAt: Date;
}
