import { MaintenanceBlockReason, MaintenanceTaskStatus, IncidentSeverity, Role } from '@e-mobile-hub/shared/domain/enum';

// One entry of the task history shown in the "Activity" panel (newest first when listed).
export interface MaintenanceTaskActivity {
  status: MaintenanceTaskStatus;
  actorId: string;
  actorName: string;
  actorRole: Role;
  note?: string | null;
  at: Date;
}

// A repair job created from an incident and assigned to one maintenance technician.
// The incident keeps its own status (REPORTED -> ASSIGNED -> IN_PROGRESS -> RESOLVED); the task adds
// the technician-side steps the incident has no value for (ACCEPTED, BLOCKED).
export interface MaintenanceTask {
  id: string; // e.g. TASK-001
  incidentId: string;
  hubId: string;
  title: string;
  description: string; // "Problem reported"
  severity: IncidentSeverity;
  status: MaintenanceTaskStatus;
  assignedTo: string; // Maintenance staff user id
  assignedBy: string; // System Operator user id
  assignedAt: Date;
  acceptedAt?: Date | null;
  startedAt?: Date | null; // First time the task moved to IN_PROGRESS
  completedAt?: Date | null;
  block?: { reason: MaintenanceBlockReason; note?: string | null; blockedAt: Date } | null; // Set while status = BLOCKED
  result?: { text: string; reportedBy: string; reportedAt: Date } | null; // Set once COMPLETED
  activity: MaintenanceTaskActivity[]; // Oldest first
  createdAt: Date;
  updatedAt: Date;
}

export interface MaintenanceTeam {
  id: string;
  name: string;
  hubIds: string[]; // Hubs the team covers (shown in the sidebar)
  memberIds: string[]; // Maintenance staff user ids
}
