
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
    counts: Record<TaskTabValue, number>;
    openCount: number;
    team: { id: string; name: string; hubs: string[] } | null;
    syncedAt: string;
  };
}
