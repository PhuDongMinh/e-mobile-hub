export type TaskStatusValue =
  | 'assigned'
  | 'accepted'
  | 'in_progress'
  | 'blocked'
  | 'completed';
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
    counts: Record<TaskTabValue, number>;
    openCount: number;
    team: { id: string; name: string; hubs: string[] } | null;
    syncedAt: string;
  };
}

export interface TaskActivityDto {
  status: TaskStatusValue;
  actorId: string;
  actorName: string;
  actorRole: string;
  note: string | null;
  at: string;
}

export interface TaskDetailDto extends TaskListItemDto {
  description: string;
  hubId: string;
  equipmentType: string;
  priority: string;
  acceptedAt: string | null;
  startedAt: string | null;
  block: {
    reason: string;
    note: string | null;
    blockedAt: string;
  } | null;
  result: {
    text: string;
    reportedBy: string;
    reportedAt: string;
  } | null;
  photos: string[];
  notes: Array<{ text: string; createdAt: string; actorName: string }>;
  activity: TaskActivityDto[];
}

export interface UpdateTaskStatusRequestDto {
  status?: string;
  note?: string | null;
  reason?: string | null;
  result?: string | null;
}
