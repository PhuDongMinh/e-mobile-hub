import { IncidentStatus, IncidentTargetType, MaintenanceTaskStatus } from '@e-mobile-hub/shared/domain/enum';
import state from '../../../state/memory/state.js';
import { Incident } from '../incident.model.js';
import { MaintenanceTask, MaintenanceTeam } from '../../maintenance/maintenance.model.js';
import { Hub } from '../../hubs/hub.model.js';
import { User } from '../../users/user.model.js';
import { Equipment, IIncidentRepository, IncidentFilter } from './incidents.repo.js';

const OPEN_INCIDENT: IncidentStatus[] = [
  IncidentStatus.REPORTED,
  IncidentStatus.INVESTIGATING,
  IncidentStatus.ASSIGNED,
  IncidentStatus.IN_PROGRESS,
];

const OPEN_TASK: MaintenanceTaskStatus[] = [
  MaintenanceTaskStatus.ASSIGNED,
  MaintenanceTaskStatus.ACCEPTED,
  MaintenanceTaskStatus.IN_PROGRESS,
  MaintenanceTaskStatus.BLOCKED,
];

const equipmentIdOf = (i: Incident): string | null | undefined =>
  i.vehicleId ?? i.chargingPointId ?? i.connectorId ?? i.parkingSpaceId;

type Row = { id: string; status: string; updatedAt?: Date };

export class IncidentMockRepository implements IIncidentRepository {
  async findAll(): Promise<Incident[]> {
    return state.incidents;
  }

  async findById(id: string): Promise<Incident | null> {
    return state.incidents.find((i) => i.id === id || i.code === id) ?? null;
  }

  async create(data: Partial<Incident>): Promise<Incident> {
    const now = new Date();
    const incident = { createdAt: now, updatedAt: now, ...data } as Incident;
    state.incidents.push(incident);
    return incident;
  }

  async update(id: string, data: Partial<Incident>): Promise<Incident | null> {
    const incident = await this.findById(id);
    if (!incident) return null;
    Object.assign(incident, data, { updatedAt: new Date() });
    return incident;
  }

  async delete(id: string): Promise<boolean> {
    const index = state.incidents.findIndex((i) => i.id === id);
    if (index < 0) return false;
    state.incidents.splice(index, 1);
    return true;
  }

  async findMany(filter: IncidentFilter): Promise<Incident[]> {
    return state.incidents.filter(
      (i) =>
        (!filter.statuses || filter.statuses.includes(i.status)) &&
        (!filter.hubId || i.hubId === filter.hubId) &&
        (!filter.severity || i.severity === filter.severity),
    );
  }

  async findByReporter(userId: string): Promise<Incident[]> {
    return state.incidents.filter((i) => i.reporterId === userId);
  }

  async findOpenByEquipment(type: IncidentTargetType, equipmentId: string, excludeId?: string): Promise<Incident[]> {
    return state.incidents.filter(
      (i) => i.id !== excludeId && i.targetType === type && equipmentIdOf(i) === equipmentId && OPEN_INCIDENT.includes(i.status),
    );
  }

  async nextCode(): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `INC-${year}-`;
    const max = state.incidents
      .map((i) => (i.code?.startsWith(prefix) ? Number(i.code.slice(prefix.length)) : 0))
      .reduce((a, b) => Math.max(a, Number.isFinite(b) ? b : 0), 0);
    return `${prefix}${String(max + 1).padStart(4, '0')}`;
  }

  async findEquipment(type: IncidentTargetType, id: string): Promise<Equipment | null> {
    switch (type) {
      case IncidentTargetType.VEHICLE: {
        const v = state.vehicles.find((x) => x.id === id || x.code === id);
        return v ? { id: v.id, code: v.code, hubId: v.currentHubId ?? null, status: v.status } : null;
      }
      case IncidentTargetType.CHARGING_POINT: {
        const c = state.chargingPoints.find((x) => x.id === id || x.code === id);
        return c ? { id: c.id, code: c.code, hubId: c.hubId, status: c.status } : null;
      }
      case IncidentTargetType.PARKING_SPACE: {
        const p = state.parkingSpaces.find((x) => x.id === id);
        return p ? { id: p.id, code: p.slotNumber, hubId: p.hubId, status: p.status } : null;
      }
      default:
        return null;
    }
  }

  async setEquipmentStatus(type: IncidentTargetType, id: string, status: string): Promise<void> {
    const rows: Row[] | undefined =
      type === IncidentTargetType.VEHICLE
        ? state.vehicles
        : type === IncidentTargetType.CHARGING_POINT
          ? state.chargingPoints
          : type === IncidentTargetType.PARKING_SPACE
            ? state.parkingSpaces
            : undefined;
    const row = rows?.find((r) => r.id === id);
    if (row) Object.assign(row, { status, updatedAt: new Date() });
  }

  async findHubById(id: string): Promise<Hub | null> {
    return state.hubs.find((h) => h.id === id) ?? null;
  }

  async findUserById(id: string): Promise<User | null> {
    return state.users.find((u) => u.id === id) ?? null;
  }

  async findTeamById(id: string): Promise<MaintenanceTeam | null> {
    return state.maintenanceTeams.find((t) => t.id === id) ?? null;
  }

  async findTeamByMember(userId: string): Promise<MaintenanceTeam | null> {
    return state.maintenanceTeams.find((t) => t.memberIds.includes(userId)) ?? null;
  }

  async countOpenTasks(userId: string): Promise<number> {
    return state.maintenanceTasks.filter((t) => t.assignedTo === userId && OPEN_TASK.includes(t.status)).length;
  }

  async findActiveTaskByIncident(incidentId: string): Promise<MaintenanceTask | null> {
    return state.maintenanceTasks.find((t) => t.incidentId === incidentId && OPEN_TASK.includes(t.status)) ?? null;
  }

  async createTask(data: Partial<MaintenanceTask>): Promise<MaintenanceTask> {
    const now = new Date();
    const task = { createdAt: now, updatedAt: now, activity: [], ...data } as MaintenanceTask;
    state.maintenanceTasks.push(task);
    return task;
  }

  async updateTask(id: string, data: Partial<MaintenanceTask>): Promise<MaintenanceTask | null> {
    const task = state.maintenanceTasks.find((t) => t.id === id);
    if (!task) return null;
    Object.assign(task, data, { updatedAt: new Date() });
    return task;
  }

  async transaction<T>(fn: (tx: IIncidentRepository) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

export const incidentRepository = new IncidentMockRepository();
