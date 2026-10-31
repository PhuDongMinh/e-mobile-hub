import { MaintenanceBlockReason, MaintenanceTaskStatus, IncidentSeverity, Role } from '@e-mobile-hub/shared/domain/enum';

export interface MaintenanceTaskActivity {
  status: MaintenanceTaskStatus;
  actorId: string;
  actorName: string;
  actorRole: Role;
  note?: string | null;
  at: Date;
}

export interface MaintenanceTask {
  id: string;
  incidentId: string;
  hubId: string;
  title: string;
  description: string;
  severity: IncidentSeverity;
  status: MaintenanceTaskStatus;
  assignedTo: string;
  assignedBy: string;
  assignedAt: Date;
  acceptedAt?: Date | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
  block?: { reason: MaintenanceBlockReason; note?: string | null; blockedAt: Date } | null;
  result?: { text: string; reportedBy: string; reportedAt: Date } | null;
  activity: MaintenanceTaskActivity[];
  createdAt: Date;
  updatedAt: Date;
}

export interface MaintenanceTeam {
  id: string;
  name: string;
  hubIds: string[];
  memberIds: string[];
}
