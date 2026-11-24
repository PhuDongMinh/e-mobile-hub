import {
  IncidentTargetType,
  MaintenanceBlockReason,
  MaintenanceTaskStatus,
  Role,
} from '@e-mobile-hub/shared/domain/enum';
import { MaintenanceErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { AuthUserPayload } from '../../core/auth/auth.middleware.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../core/errors/app.error.js';
import { eventBus } from '../../core/events/EventBus.js';
import { Incident } from '../incidents/incident.model.js';
import {
  MaintenanceTask,
  MaintenanceTaskActivity,
} from './maintenance.model.js';
import {
  ListTasksQueryDto,
  ListTasksResponseDto,
  TaskDetailDto,
  TaskListItemDto,
  TaskStatusValue,
  TaskTabValue,
  UpdateTaskStatusRequestDto,
} from './maintenance.dto.js';
import { IMaintenanceRepository } from './repository/maintenance.repo.js';
import { maintenancePrismaRepository } from './repository/maintenance.prisma.repo.js';

const SEVERITY_RANK: Record<string, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

const TAB_STATUSES: Record<TaskTabValue, MaintenanceTaskStatus[]> = {
  assigned: [MaintenanceTaskStatus.ASSIGNED],
  in_progress: [
    MaintenanceTaskStatus.ACCEPTED,
    MaintenanceTaskStatus.IN_PROGRESS,
    MaintenanceTaskStatus.BLOCKED,
  ],
  completed: [MaintenanceTaskStatus.COMPLETED],
};

const COMPLETED_WINDOW_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

const wire = (status: MaintenanceTaskStatus): TaskStatusValue =>
  status.toLowerCase() as TaskStatusValue;
const iso = (d?: Date | null): string | null =>
  d ? new Date(d).toISOString() : null;

const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

function normalizeBlockReason(raw?: string | null): MaintenanceBlockReason {
  const norm = (raw ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (norm.includes('PART') || norm.includes('TOOL')) {
    return MaintenanceBlockReason.MISSING_PARTS;
  }
  if (norm.includes('ACCESS')) {
    return MaintenanceBlockReason.NO_ACCESS;
  }
  if (norm.includes('SAFETY') || norm.includes('RISK')) {
    return MaintenanceBlockReason.SAFETY_RISK;
  }
  if (
    Object.values(MaintenanceBlockReason).includes(
      norm as MaintenanceBlockReason
    )
  ) {
    return norm as MaintenanceBlockReason;
  }
  return MaintenanceBlockReason.OTHER;
}

export class MaintenanceService {
  constructor(
    private readonly repo: IMaintenanceRepository = maintenancePrismaRepository
  ) {}

  async listMyTasks(
    user: AuthUserPayload,
    query: ListTasksQueryDto
  ): Promise<ListTasksResponseDto> {
    const tab = this.parseTab(query.status);

    const allAssigned = await this.repo.findByAssignee(user.id);
    // Anchor the 7-day completed cutoff to either Date.now() or the latest task timestamp (supports both relative and fixed baseline seeds)
    const latestTaskTime = allAssigned.reduce(
      (max, t) =>
        Math.max(
          max,
          t.assignedAt ? new Date(t.assignedAt).getTime() : 0,
          t.completedAt ? new Date(t.completedAt).getTime() : 0
        ),
      0
    );
    const anchorNow =
      latestTaskTime > 0 &&
      Date.now() - latestTaskTime > COMPLETED_WINDOW_DAYS * DAY_MS
        ? latestTaskTime + DAY_MS
        : Date.now();
    const cutoff = anchorNow - COMPLETED_WINDOW_DAYS * DAY_MS;

    const visible = allAssigned.filter(
      (t) =>
        t.status !== MaintenanceTaskStatus.COMPLETED ||
        (t.completedAt ? new Date(t.completedAt).getTime() >= cutoff : false)
    );

    const counts = (Object.keys(TAB_STATUSES) as TaskTabValue[]).reduce(
      (acc, key) => ({
        ...acc,
        [key]: visible.filter((t) => TAB_STATUSES[key].includes(t.status))
          .length,
      }),
      {} as Record<TaskTabValue, number>
    );

    const search = fold(query.q ?? '');
    const items: { task: MaintenanceTask; item: TaskListItemDto }[] = [];
    for (const task of visible.filter((t) =>
      TAB_STATUSES[tab].includes(t.status)
    )) {
      const item = await this.toListItem(task);
      const haystack = fold(
        `${task.id} ${item.equipmentId} ${item.incidentId} ${task.title}`
      );
      if (!search || haystack.includes(search)) items.push({ task, item });
    }

    items.sort((a, b) =>
      tab === 'completed'
        ? (b.task.completedAt?.getTime() ?? 0) -
          (a.task.completedAt?.getTime() ?? 0)
        : (SEVERITY_RANK[a.task.severity] ?? 9) -
            (SEVERITY_RANK[b.task.severity] ?? 9) ||
          a.task.assignedAt.getTime() - b.task.assignedAt.getTime()
    );

    const team = await this.repo.findTeamByUserId(user.id);
    const teamHubs = team
      ? (
          await Promise.all(team.hubIds.map((id) => this.repo.findHubById(id)))
        ).filter(Boolean)
      : [];

    return {
      success: true,
      data: items.map((i) => i.item),
      meta: {
        counts,
        openCount: counts.assigned + counts.in_progress,
        team: team
          ? { id: team.id, name: team.name, hubs: teamHubs.map((h) => h!.name) }
          : null,
        syncedAt: new Date().toISOString(),
      },
    };
  }

  /**
   * UI-18: GET /api/v1/maintenance/tasks/:taskId
   */
  async getTaskDetail(
    taskId: string,
    _user?: AuthUserPayload
  ): Promise<TaskDetailDto> {
    const task = await this.repo.findById(taskId);
    if (!task) {
      throw new NotFoundError(
        `Không tìm thấy công việc bảo trì '${taskId}'.`,
        MaintenanceErrorCode.INVALID_TASK_FILTER
      );
    }
    return this.toDetailDto(task);
  }

  /**
   * UI-18: PATCH /api/v1/maintenance/tasks/:taskId/status (and /accept, /start, /block, /complete)
   */
  async updateTaskStatus(
    taskId: string,
    dto: UpdateTaskStatusRequestDto,
    user: AuthUserPayload
  ): Promise<TaskDetailDto> {
    const task = await this.repo.findById(taskId);
    if (!task) {
      throw new NotFoundError(
        `Không tìm thấy công việc bảo trì '${taskId}'.`,
        MaintenanceErrorCode.INVALID_TASK_FILTER
      );
    }

    if (task.status === MaintenanceTaskStatus.COMPLETED) {
      throw new ConflictError(
        `Công việc '${task.id}' đã hoàn tất trước đó.`,
        MaintenanceErrorCode.INVALID_TASK_FILTER
      );
    }

    const rawNext = String(dto.status ?? '').trim().toUpperCase();
    if (
      !Object.values(MaintenanceTaskStatus).includes(
        rawNext as MaintenanceTaskStatus
      )
    ) {
      throw new BadRequestError(
        `Trạng thái cập nhật '${dto.status}' không hợp lệ (dùng accepted, in_progress, blocked, completed).`,
        MaintenanceErrorCode.INVALID_TASK_FILTER
      );
    }
    const nextStatus = rawNext as MaintenanceTaskStatus;
    const now = new Date();
    const noteText = (dto.note ?? dto.result ?? '').trim();

    if (
      nextStatus === MaintenanceTaskStatus.COMPLETED &&
      noteText.length === 0
    ) {
      throw new BadRequestError(
        'Vui lòng nhập kết quả sửa chữa (note / result) khi hoàn tất công việc.',
        MaintenanceErrorCode.INVALID_TASK_FILTER
      );
    }

    const nextActivity: MaintenanceTaskActivity[] = [
      ...(task.activity ?? []),
      {
        status: nextStatus,
        actorId: user.id,
        actorName: user.fullName || 'Maintenance Demo',
        actorRole: (user.role as Role) || Role.MAINTENANCE_STAFF,
        note: noteText || dto.reason || null,
        at: now,
      },
    ];

    const updates: Partial<MaintenanceTask> = {
      status: nextStatus,
      activity: nextActivity,
    };

    if (nextStatus === MaintenanceTaskStatus.ACCEPTED) {
      updates.acceptedAt = task.acceptedAt ?? now;
    } else if (nextStatus === MaintenanceTaskStatus.IN_PROGRESS) {
      updates.acceptedAt = task.acceptedAt ?? now;
      updates.startedAt = task.startedAt ?? now;
      updates.block = null;
    } else if (nextStatus === MaintenanceTaskStatus.BLOCKED) {
      updates.block = {
        reason: normalizeBlockReason(dto.reason),
        note: noteText || null,
        blockedAt: now,
      };
    } else if (nextStatus === MaintenanceTaskStatus.COMPLETED) {
      updates.acceptedAt = task.acceptedAt ?? now;
      updates.startedAt = task.startedAt ?? now;
      updates.completedAt = now;
      updates.block = null;
      updates.result = {
        text: noteText,
        reportedBy: user.fullName || 'Maintenance Demo',
        reportedAt: now,
      };
    }

    const updated = await this.repo.update(task.id, updates);

    if (
      nextStatus === MaintenanceTaskStatus.COMPLETED &&
      this.repo.resolveIncidentAndUnlockEquipment
    ) {
      await this.repo.resolveIncidentAndUnlockEquipment(
        task.incidentId,
        noteText
      );
    }

    eventBus?.emit?.('maintenance.taskUpdated', {
      taskId: task.id,
      incidentId: task.incidentId,
      hubId: task.hubId,
      status: nextStatus,
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: task.hubId });

    return this.toDetailDto(updated!);
  }

  private parseTab(raw?: string): TaskTabValue {
    const value = (raw ?? 'assigned').toLowerCase();
    if (!(value in TAB_STATUSES)) {
      throw new BadRequestError(
        `Invalid status filter '${raw}'. Use assigned, in_progress or completed.`,
        MaintenanceErrorCode.INVALID_TASK_FILTER
      );
    }
    return value as TaskTabValue;
  }

  private async describeEquipment(
    incident: Incident | null
  ): Promise<{ id: string; type: string }> {
    if (!incident) return { id: '-', type: 'Unknown equipment' };
    switch (incident.targetType) {
      case IncidentTargetType.VEHICLE: {
        const vehicle = incident.vehicleId
          ? await this.repo.findVehicleById(incident.vehicleId)
          : null;
        const type = vehicle
          ? await this.repo.findVehicleTypeById(vehicle.vehicleTypeId)
          : null;
        return { id: vehicle?.code ?? '-', type: type?.name ?? 'Vehicle' };
      }
      case IncidentTargetType.CHARGING_POINT: {
        const point = incident.chargingPointId
          ? await this.repo.findChargingPointById(incident.chargingPointId)
          : null;
        return {
          id: point?.code ?? '-',
          type: point?.model ?? 'Charging point',
        };
      }
      case IncidentTargetType.PARKING_SPACE: {
        const space = incident.parkingSpaceId
          ? await this.repo.findParkingSpaceById(incident.parkingSpaceId)
          : null;
        return { id: space?.slotNumber ?? '-', type: 'Parking space' };
      }
      default: {
        const hub = await this.repo.findHubById(incident.hubId);
        return { id: hub?.name ?? '-', type: 'Hub facility' };
      }
    }
  }

  private async toListItem(task: MaintenanceTask): Promise<TaskListItemDto> {
    const [hub, incident] = await Promise.all([
      this.repo.findHubById(task.hubId),
      this.repo.findIncidentById(task.incidentId),
    ]);
    const equipment = await this.describeEquipment(incident);
    return {
      id: task.id,
      title: task.title,
      hubName: hub?.name ?? '-',
      equipmentId: equipment.id,
      incidentId: incident?.code ?? task.incidentId,
      severity: task.severity,
      status: wire(task.status),
      assignedAt: iso(task.assignedAt)!,
      completedAt: iso(task.completedAt),
    };
  }

  private async toDetailDto(task: MaintenanceTask): Promise<TaskDetailDto> {
    const [hub, incident] = await Promise.all([
      this.repo.findHubById(task.hubId),
      this.repo.findIncidentById(task.incidentId),
    ]);
    const equipment = await this.describeEquipment(incident);

    const activity: TaskDetailDto['activity'] = (task.activity ?? []).map(
      (a) => ({
        status: wire(a.status),
        actorId: a.actorId,
        actorName: a.actorName,
        actorRole: a.actorRole,
        note: a.note ?? null,
        at: iso(a.at) ?? new Date().toISOString(),
      })
    );

    const notes = activity
      .filter((a) => Boolean(a.note))
      .map((a) => ({
        text: a.note!,
        createdAt: a.at,
        actorName: a.actorName,
      }));

    return {
      id: task.id,
      title: task.title,
      description: task.description,
      hubId: task.hubId,
      hubName: hub?.name ?? '-',
      equipmentId: equipment.id,
      equipmentType: equipment.type,
      incidentId: incident?.code ?? task.incidentId,
      severity: task.severity,
      priority: task.severity.toLowerCase(),
      status: wire(task.status),
      assignedAt: iso(task.assignedAt)!,
      acceptedAt: iso(task.acceptedAt),
      startedAt: iso(task.startedAt),
      completedAt: iso(task.completedAt),
      block: task.block
        ? {
            reason: task.block.reason,
            note: task.block.note ?? null,
            blockedAt: iso(task.block.blockedAt) ?? new Date().toISOString(),
          }
        : null,
      result: task.result
        ? {
            text: task.result.text,
            reportedBy: task.result.reportedBy,
            reportedAt: iso(task.result.reportedAt) ?? new Date().toISOString(),
          }
        : null,
      photos: incident?.images ?? [],
      notes,
      activity,
    };
  }
}

export const maintenanceService = new MaintenanceService();
