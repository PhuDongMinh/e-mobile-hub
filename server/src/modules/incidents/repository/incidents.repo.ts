import { IncidentStatus, IncidentTargetType } from '@e-mobile-hub/shared/domain/enum';
import { IBaseRepository } from '../../../core/interfaces/base.repository.js';
import { Incident } from '../incident.model.js';
import { MaintenanceTask, MaintenanceTeam } from '../../maintenance/maintenance.model.js';
import { Hub } from '../../hubs/hub.model.js';
import { User } from '../../users/user.model.js';

export interface Equipment {
  id: string;
  code: string;
  hubId: string | null;
  status: string;
}

export interface IncidentFilter {
  statuses?: IncidentStatus[];
  hubId?: string;
  severity?: string;
}

export interface IIncidentRepository extends IBaseRepository<Incident> {
  findMany(filter: IncidentFilter): Promise<Incident[]>;
  findByReporter(userId: string): Promise<Incident[]>;
  findOpenByEquipment(type: IncidentTargetType, equipmentId: string, excludeId?: string): Promise<Incident[]>;
  nextCode(): Promise<string>;

  findEquipment(type: IncidentTargetType, id: string): Promise<Equipment | null>;
  setEquipmentStatus(type: IncidentTargetType, id: string, status: string): Promise<void>;

  findHubById(id: string): Promise<Hub | null>;
  findUserById(id: string): Promise<User | null>;

  findTeamById(id: string): Promise<MaintenanceTeam | null>;
  findTeamByMember(userId: string): Promise<MaintenanceTeam | null>;
  countOpenTasks(userId: string): Promise<number>;
  findActiveTaskByIncident(incidentId: string): Promise<MaintenanceTask | null>;
  createTask(data: Partial<MaintenanceTask>): Promise<MaintenanceTask>;
  updateTask(id: string, data: Partial<MaintenanceTask>): Promise<MaintenanceTask | null>;

  transaction<T>(fn: (tx: IIncidentRepository) => Promise<T>): Promise<T>;
}
