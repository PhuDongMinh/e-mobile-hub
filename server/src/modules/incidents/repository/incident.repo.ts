import { IncidentSeverity, IncidentTargetType } from '@e-mobile-hub/shared/domain/enum';
import { Incident } from '../incident.model.js';

export type SupportedStudentIncidentTargetType =
  | IncidentTargetType.VEHICLE
  | IncidentTargetType.CHARGING_POINT
  | IncidentTargetType.PARKING_SPACE;

export interface ResolvedIncidentEquipment {
  targetType: SupportedStudentIncidentTargetType;
  equipmentId: string;
  equipmentCode: string;
  hubId: string;
  hubName: string | null;
}

export interface IncidentRecord extends Incident {
  hubName?: string | null | undefined;
  equipmentCode?: string | undefined;
  // ADDED: Optional linked maintenanceTaskId for UI-14 -> UI-17/18 flow
  maintenanceTaskId?: string | null | undefined;
}

export interface UpdateIncidentTxParams {
  idOrCode: string;
  severity?: IncidentSeverity;
  status?: string;
  assignedTo?: string | null;
  // ADDED: Carry selected maintenance team so only Team B tasks are routed to Team B's workspace
  team?: string | null;
  resolutionResult?: string | null;
  actorId: string;
  actorName: string;
  now: Date;
}

export interface CreateIncidentTxParams {
  id: string;
  code: string;
  hubId: string;
  reporterId: string;
  targetType: SupportedStudentIncidentTargetType;
  equipmentId: string;
  title: string;
  description: string;
  severity: IncidentSeverity;
  now: Date;
}

export interface IIncidentRepository {
  resolveEquipment(
    targetType: SupportedStudentIncidentTargetType,
    idOrCode: string
  ): Promise<ResolvedIncidentEquipment | null>;
  findOpenByEquipment(
    targetType: SupportedStudentIncidentTargetType,
    equipmentId: string
  ): Promise<Incident | null>;
  findByCode(code: string): Promise<Incident | null>;
  createAndLockEquipmentTx(params: CreateIncidentTxParams): Promise<IncidentRecord>;
  listByReporterId(reporterId: string): Promise<IncidentRecord[]>;
  listAll(hubId?: string): Promise<IncidentRecord[]>;
  // ADDED: UI-14 Get by ID/code and update/triage/dispatch/dismiss in PostgreSQL
  findByIdOrCode?(idOrCode: string): Promise<IncidentRecord | null>;
  updateIncidentTx?(params: UpdateIncidentTxParams): Promise<IncidentRecord | null>;
}
