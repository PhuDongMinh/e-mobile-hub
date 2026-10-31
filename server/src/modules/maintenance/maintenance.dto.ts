// Request / response shapes of the UI-17 maintenance API (docs/api-contract-ui15-18.md, section 3).
// Statuses go over the wire in lowercase (assigned, in_progress, ...); the DB enums are uppercase.

export type TaskStatusValue = 'assigned' | 'accepted' | 'in_progress' | 'blocked' | 'completed';
export type TaskTabValue = 'assigned' | 'in_progress' | 'completed';

export interface ListTasksQueryDto {
  status?: string;
  q?: string;
}

export interface TaskListItemDto {
  id: string;
  title: string;
  hubName: string;
  equipmentId: string;
  incidentId: string;
  severity: string;
  status: TaskStatusValue;
  assignedAt: string;
  completedAt: string | null;
}

export interface ListTasksResponseDto {
  success: true;
  data: TaskListItemDto[];
  meta: {
    counts: Record<TaskTabValue, number>; // numbers on the three tabs
    openCount: number; // assigned + in_progress tab: badge on the "My tasks" sidebar item
    team: { id: string; name: string; hubs: string[] } | null;
    syncedAt: string;
  };
}
