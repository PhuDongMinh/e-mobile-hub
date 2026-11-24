import {
  IncidentSeverity,
  IncidentStatus,
  IncidentTargetType,
} from '@e-mobile-hub/shared/domain/enum';

export interface CreateIncidentRequestDto {
  targetType: 'VEHICLE' | 'CHARGING_POINT' | 'PARKING_SPACE' | string;
  targetId?: string | undefined;
  equipmentCode?: string | undefined;
  issueType?: string | undefined;
  title?: string | undefined;
  description: string;
  severity?: IncidentSeverity | string | undefined;
}

export interface IncidentResponseDto {
  id: string;
  code: string;
  hubId: string;
  hubName?: string | null;
  reporterId: string;
  targetType: IncidentTargetType | string;
  targetId: string;
  equipmentCode: string;
  vehicleId?: string | null;
  chargingPointId?: string | null;
  parkingSpaceId?: string | null;
  title: string;
  issueType: string;
  description: string;
  severity: IncidentSeverity | string;
  status: IncidentStatus | string;
  reportedAt: string;
  createdAt: string;
  resolvedAt?: string | null;
  resolutionResult?: string | null;
  // ADDED: Assigned technician / status fields for UI-14 Incident Management
  assignedTo?: string | null;
  assignedAt?: string | null;
  incidentStatus?: IncidentStatus | string;
  maintenanceTaskId?: string | null;
}

// ADDED: UI-14 Update / Triage / Dispatch / Dismiss incident payload
export interface UpdateIncidentRequestDto {
  severity?: IncidentSeverity | string;
  status?: IncidentStatus | string;
  incidentStatus?: IncidentStatus | string;
  assignedTo?: string | null;
  teamId?: string | null;
  // ADDED: Support UI-14 `team` field ("Team A" | "Team B" | "Team C")
  team?: string | null;
  resolutionResult?: string | null;
  reason?: string | null;
  note?: string | null;
}
