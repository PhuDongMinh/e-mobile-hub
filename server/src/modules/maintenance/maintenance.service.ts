import { IncidentTargetType, MaintenanceTaskStatus } from '@e-mobile-hub/shared/domain/enum';
import { MaintenanceErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { AuthUserPayload } from '../../core/auth/auth.middleware.js';
import { BadRequestError } from '../../core/errors/app.error.js';
import { Incident } from '../incidents/incident.model.js';
import { MaintenanceTask } from './maintenance.model.js';
import { ListTasksQueryDto, ListTasksResponseDto, TaskListItemDto, TaskStatusValue, TaskTabValue } from './maintenance.dto.js';
import { IMaintenanceRepository } from './repository/maintenance.repo.js';
import { maintenanceRepository } from './repository/maintenance.mock.repo.js';

const SEVERITY_RANK: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

// The three tabs of UI-17; "in_progress" also covers accepted and blocked tasks (each row keeps its own badge).
const TAB_STATUSES: Record<TaskTabValue, MaintenanceTaskStatus[]> = {
  assigned: [MaintenanceTaskStatus.ASSIGNED],
  in_progress: [MaintenanceTaskStatus.ACCEPTED, MaintenanceTaskStatus.IN_PROGRESS, MaintenanceTaskStatus.BLOCKED],
  completed: [MaintenanceTaskStatus.COMPLETED],
};

const COMPLETED_WINDOW_DAYS = 7; // "Last 7 days · newest first" on the Completed tab
const DAY_MS = 24 * 60 * 60 * 1000;

const wire = (status: MaintenanceTaskStatus): TaskStatusValue => status.toLowerCase() as TaskStatusValue;
const iso = (d?: Date | null): string | null => (d ? new Date(d).toISOString() : null);

// "Ký túc xá" -> "ky tuc xa" so searching without accents still matches.
const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

export class MaintenanceService {
  constructor(private readonly repo: IMaintenanceRepository = maintenanceRepository) {}

  /** GET /maintenance/tasks — the signed-in technician's tasks for one tab. */
  async listMyTasks(user: AuthUserPayload, query: ListTasksQueryDto): Promise<ListTasksResponseDto> {
    const tab = this.parseTab(query.status);

    const cutoff = Date.now() - COMPLETED_WINDOW_DAYS * DAY_MS;
    const visible = (await this.repo.findByAssignee(user.id)).filter(
      (t) => t.status !== MaintenanceTaskStatus.COMPLETED || (t.completedAt ? t.completedAt.getTime() >= cutoff : false),
    );

    const counts = (Object.keys(TAB_STATUSES) as TaskTabValue[]).reduce(
      (acc, key) => ({ ...acc, [key]: visible.filter((t) => TAB_STATUSES[key].includes(t.status)).length }),
      {} as Record<TaskTabValue, number>,
    );

    const search = fold(query.q ?? '');
    const items: { task: MaintenanceTask; item: TaskListItemDto }[] = [];
    for (const task of visible.filter((t) => TAB_STATUSES[tab].includes(t.status))) {
      const item = await this.toListItem(task);
      const haystack = fold(`${task.id} ${item.equipmentId} ${item.incidentId} ${task.title}`);
      if (!search || haystack.includes(search)) items.push({ task, item });
    }

    // Open tabs: most severe first, then oldest first. Completed: newest first.
    items.sort((a, b) =>
      tab === 'completed'
        ? (b.task.completedAt?.getTime() ?? 0) - (a.task.completedAt?.getTime() ?? 0)
        : (SEVERITY_RANK[a.task.severity] ?? 9) - (SEVERITY_RANK[b.task.severity] ?? 9) ||
          a.task.assignedAt.getTime() - b.task.assignedAt.getTime(),
    );

    const team = await this.repo.findTeamByUserId(user.id);
    const teamHubs = team ? (await Promise.all(team.hubIds.map((id) => this.repo.findHubById(id)))).filter(Boolean) : [];

    return {
      success: true,
      data: items.map((i) => i.item),
      meta: {
        counts,
        openCount: counts.assigned + counts.in_progress,
        team: team ? { id: team.id, name: team.name, hubs: teamHubs.map((h) => h!.name) } : null,
        syncedAt: new Date().toISOString(),
      },
    };
  }

  // ---------------------------------------------------------------------------------------------

  private parseTab(raw?: string): TaskTabValue {
    const value = (raw ?? 'assigned').toLowerCase();
    if (!(value in TAB_STATUSES)) {
      throw new BadRequestError(
        `Invalid status filter '${raw}'. Use assigned, in_progress or completed.`,
        MaintenanceErrorCode.INVALID_TASK_FILTER,
      );
    }
    return value as TaskTabValue;
  }

  // The equipment the incident is about: its code (CP-01, EB-2041, P-03...) shown in the task row.
  private async describeEquipment(incident: Incident | null): Promise<{ id: string; type: string }> {
    if (!incident) return { id: '-', type: 'Unknown equipment' };
    switch (incident.targetType) {
      case IncidentTargetType.VEHICLE: {
        const vehicle = incident.vehicleId ? await this.repo.findVehicleById(incident.vehicleId) : null;
        const type = vehicle ? await this.repo.findVehicleTypeById(vehicle.vehicleTypeId) : null;
        return { id: vehicle?.code ?? '-', type: type?.name ?? 'Vehicle' };
      }
      case IncidentTargetType.CHARGING_POINT: {
        const point = incident.chargingPointId ? await this.repo.findChargingPointById(incident.chargingPointId) : null;
        return { id: point?.code ?? '-', type: point?.model ?? 'Charging point' };
      }
      case IncidentTargetType.PARKING_SPACE: {
        const space = incident.parkingSpaceId ? await this.repo.findParkingSpaceById(incident.parkingSpaceId) : null;
        return { id: space?.slotNumber ?? '-', type: 'Parking space' };
      }
      default: {
        const hub = await this.repo.findHubById(incident.hubId);
        return { id: hub?.name ?? '-', type: 'Hub facility' };
      }
    }
  }

  private async toListItem(task: MaintenanceTask): Promise<TaskListItemDto> {
    const [hub, incident] = await Promise.all([this.repo.findHubById(task.hubId), this.repo.findIncidentById(task.incidentId)]);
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
}

export const maintenanceService = new MaintenanceService();
