import { IncidentSeverity, IncidentStatus, IncidentTargetType, MaintenanceTaskStatus } from '@e-mobile-hub/shared/domain/enum';

export interface CreateIncidentDto {
  targetType: IncidentTargetType;
  equipmentId?: string;
  hubId?: string;
  issueType: string;
  description: string;
  images?: string[];
}

export interface ListIncidentsQueryDto {
  tab?: string;
  hubId?: string;
  severity?: string;
  q?: string;
}

export interface ClassifyIncidentDto {
  severity: IncidentSeverity;
}

export type DispatchPriority = 'now' | 'next';

export interface DispatchIncidentDto {
  teamId: string;
  priority?: DispatchPriority;
  note?: string;
}

export interface DismissIncidentDto {
  reason?: string;
}

export interface IncidentTaskDto {
  id: string;
  status: MaintenanceTaskStatus;
  teamId: string | null;
  teamName: string | null;
  technicianId: string;
  technicianName: string | null;
  blocked: string | null;
  result: string | null;
}

export interface IncidentListItemDto {
  id: string;
  code: string;
  hubId: string;
  hubName: string;
  targetType: IncidentTargetType;
  targetId: string | null;
  targetCode: string | null;
  title: string;
  description: string;
  images: string[];
  severity: IncidentSeverity;
  classified: boolean;
  status: IncidentStatus;
  reporterId: string;
  reporterName: string | null;
  reportedAt: string;
  assignedAt: string | null;
  resolvedAt: string | null;
  resolutionResult: string | null;
  task: IncidentTaskDto | null;
}

export interface ListIncidentsResponseDto {
  success: true;
  data: IncidentListItemDto[];
  meta: {
    counts: { open: number; triage: number; maintenance: number; doneToday: number };
    syncedAt: string;
  };
}
