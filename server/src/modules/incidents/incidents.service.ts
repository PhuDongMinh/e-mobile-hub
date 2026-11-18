import { randomUUID } from 'node:crypto';
import {
  IncidentSeverity,
  IncidentStatus as S,
  IncidentTargetType,
  MaintenanceTaskStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { IncidentErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { AuthUserPayload } from '../../core/auth/auth.middleware.js';
import { BadRequestError, ConflictError, NotFoundError, UnprocessableError } from '../../core/errors/app.error.js';
import { eventBus } from '../../core/events/EventBus.js';
import { MaintenanceTeam } from '../maintenance/maintenance.model.js';
import { Incident } from './incident.model.js';
import {
  ClassifyIncidentDto,
  CreateIncidentDto,
  DismissIncidentDto,
  DispatchIncidentDto,
  IncidentListItemDto,
  ListIncidentsQueryDto,
  ListIncidentsResponseDto,
} from './incidents.dto.js';
import { IIncidentRepository } from './repository/incidents.repo.js';
import { incidentRepository } from './repository/incidents.mock.repo.js';

const TRIAGE = [S.REPORTED, S.INVESTIGATING];
const OPEN = [...TRIAGE, S.ASSIGNED, S.IN_PROGRESS];
const DONE = [S.RESOLVED, S.CLOSED, S.REJECTED, S.DISMISSED];

const SEVERITY_RANK: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

const LOCK_STATUS: Partial<Record<IncidentTargetType, string>> = {
  VEHICLE: 'MAINTENANCE',
  CHARGING_POINT: 'MAINTENANCE',
  CONNECTOR: 'FAULTED',
  PARKING_SPACE: 'MAINTENANCE',
};

const UNLOCK_STATUS: Partial<Record<IncidentTargetType, string>> = {
  VEHICLE: 'AVAILABLE',
  CHARGING_POINT: 'OPERATIONAL',
  CONNECTOR: 'AVAILABLE',
  PARKING_SPACE: 'AVAILABLE',
};

const MAX_OPEN_TASKS = 10;
const MAX_PHOTOS = 3;
const MIN_DESCRIPTION = 10;

const iso = (d?: Date | null): string | null => (d ? new Date(d).toISOString() : null);
const equipmentIdOf = (i: Incident): string | null => i.vehicleId ?? i.chargingPointId ?? i.connectorId ?? i.parkingSpaceId ?? null;

const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

export class IncidentService {
  constructor(private readonly repo: IIncidentRepository = incidentRepository) {}

  /** UI-10 · UC-08: a student reports faulty equipment; the equipment is taken out of service at once. */
  async createIncident(user: AuthUserPayload, dto: CreateIncidentDto): Promise<IncidentListItemDto> {
    this.validateCreate(dto);
    const isHub = dto.targetType === IncidentTargetType.HUB_FACILITY;

    const equipment = isHub ? null : await this.repo.findEquipment(dto.targetType, dto.equipmentId!);
    if (!isHub && !equipment) {
      throw new NotFoundError(`${dto.targetType} '${dto.equipmentId}' not found`, IncidentErrorCode.EQUIPMENT_NOT_FOUND);
    }

    const hubId = equipment?.hubId ?? dto.hubId;
    if (!hubId || !(await this.repo.findHubById(hubId))) {
      throw new NotFoundError(`Hub '${hubId ?? ''}' not found`, IncidentErrorCode.EQUIPMENT_NOT_FOUND);
    }

    if (equipment && (await this.repo.findOpenByEquipment(dto.targetType, equipment.id)).length) {
      throw new ConflictError(`${equipment.code} already has an open incident`, IncidentErrorCode.DUPLICATE_INCIDENT);
    }

    const now = new Date();
    const incident = await this.repo.create({
      id: randomUUID(),
      code: await this.repo.nextCode(),
      hubId,
      reporterId: user.id,
      assignedTo: null,
      targetType: dto.targetType,
      vehicleId: dto.targetType === IncidentTargetType.VEHICLE ? equipment!.id : null,
      chargingPointId: dto.targetType === IncidentTargetType.CHARGING_POINT ? equipment!.id : null,
      connectorId: dto.targetType === IncidentTargetType.CONNECTOR ? equipment!.id : null,
      parkingSpaceId: dto.targetType === IncidentTargetType.PARKING_SPACE ? equipment!.id : null,
      title: dto.issueType.trim(),
      description: dto.description.trim(),
      images: dto.images?.length ? dto.images : null,
      severity: IncidentSeverity.MEDIUM,
      status: S.REPORTED,
      reportedAt: now,
      assignedAt: null,
      startedAt: null,
      resolvedAt: null,
      resolutionResult: null,
    });

    if (equipment && equipment.status !== 'IN_USE' && LOCK_STATUS[dto.targetType]) {
      await this.repo.setEquipmentStatus(dto.targetType, equipment.id, LOCK_STATUS[dto.targetType]!);
    }

    eventBus.emit('incident:reported', incident);
    return this.toListItem(incident);
  }

  /** UI-10 history: the student's own reports, newest first. */
  async listMyIncidents(user: AuthUserPayload): Promise<IncidentListItemDto[]> {
    const mine = (await this.repo.findByReporter(user.id)).sort((a, b) => +b.reportedAt - +a.reportedAt);
    return Promise.all(mine.map((i) => this.toListItem(i)));
  }

  /** UI-14 · UC-12: incident board for the System Operator. */
  async listIncidents(query: ListIncidentsQueryDto): Promise<ListIncidentsResponseDto> {
    const tab = (query.tab ?? 'open').toLowerCase();
    if (tab !== 'open' && tab !== 'done') {
      throw new BadRequestError(`Invalid tab '${query.tab}'. Use open or done.`, IncidentErrorCode.INVALID_INCIDENT_INPUT);
    }
    if (query.severity && !(query.severity in SEVERITY_RANK)) {
      throw new BadRequestError(`Invalid severity '${query.severity}'`, IncidentErrorCode.INVALID_INCIDENT_INPUT);
    }

    const all = await this.repo.findMany({ hubId: query.hubId, severity: query.severity });
    const today = new Date().toDateString();

    const open = all.filter((i) => OPEN.includes(i.status));
    const triage = open.filter((i) => TRIAGE.includes(i.status)).sort((a, b) => +a.reportedAt - +b.reportedAt);
    const maintenance = open
      .filter((i) => !TRIAGE.includes(i.status))
      .sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9) || +a.reportedAt - +b.reportedAt);
    const doneToday = all
      .filter((i) => DONE.includes(i.status) && new Date(i.resolvedAt ?? i.updatedAt).toDateString() === today)
      .sort((a, b) => +new Date(b.resolvedAt ?? b.updatedAt) - +new Date(a.resolvedAt ?? a.updatedAt));

    let items = await Promise.all((tab === 'open' ? [...triage, ...maintenance] : doneToday).map((i) => this.toListItem(i)));

    const search = fold(query.q ?? '');
    if (search) {
      items = items.filter((i) => fold(`${i.code} ${i.title} ${i.targetCode ?? ''} ${i.hubName} ${i.reporterName ?? ''}`).includes(search));
    }

    return {
      success: true,
      data: items,
      meta: {
        counts: { open: open.length, triage: triage.length, maintenance: maintenance.length, doneToday: doneToday.length },
        syncedAt: new Date().toISOString(),
      },
    };
  }

  async getIncident(id: string): Promise<IncidentListItemDto> {
    return this.toListItem(await this.getOrThrow(id));
  }

  /** UI-14 step 2: set severity; the incident is then ready to dispatch. */
  async classify(id: string, dto: ClassifyIncidentDto): Promise<IncidentListItemDto> {
    if (!dto?.severity || !(dto.severity in SEVERITY_RANK)) {
      throw new BadRequestError('severity must be LOW, MEDIUM, HIGH or CRITICAL', IncidentErrorCode.INVALID_INCIDENT_INPUT);
    }
    const incident = await this.getOrThrow(id);
    this.assertStatus(incident, TRIAGE);
    const updated = await this.repo.update(incident.id, { severity: dto.severity, status: S.INVESTIGATING });
    return this.toListItem(updated!);
  }

  /** UI-14 step 4: create a maintenance task for the least busy free member of the team (also used to reassign). */
  async dispatch(operator: AuthUserPayload, id: string, dto: DispatchIncidentDto): Promise<IncidentListItemDto> {
    if (!dto?.teamId) throw new BadRequestError('teamId is required', IncidentErrorCode.INVALID_INCIDENT_INPUT);
    if (dto.priority && dto.priority !== 'now' && dto.priority !== 'next') {
      throw new BadRequestError("priority must be 'now' or 'next'", IncidentErrorCode.INVALID_INCIDENT_INPUT);
    }

    const incident = await this.getOrThrow(id);
    this.assertStatus(incident, [S.INVESTIGATING, S.ASSIGNED]);

    const oldTask = await this.repo.findActiveTaskByIncident(incident.id);
    if (incident.status === S.ASSIGNED && oldTask && oldTask.status !== MaintenanceTaskStatus.ASSIGNED) {
      throw new UnprocessableError(
        `Task ${oldTask.id} is already ${oldTask.status}; it can no longer be reassigned`,
        IncidentErrorCode.INVALID_INCIDENT_STATE,
      );
    }

    const team = await this.repo.findTeamById(dto.teamId);
    if (!team) throw new NotFoundError(`Team '${dto.teamId}' not found`, IncidentErrorCode.TEAM_NOT_FOUND);

    const technicianId = await this.pickTechnician(team, oldTask?.assignedTo);
    if (!technicianId) {
      throw new ConflictError(`${team.name} has no technician available`, IncidentErrorCode.CREW_UNAVAILABLE);
    }

    const now = new Date();
    const priority = dto.priority ?? (incident.severity === IncidentSeverity.CRITICAL ? 'now' : 'next');
    const note = dto.note?.trim() || null;

    const updated = await this.repo.transaction(async (tx) => {
      if (oldTask) await tx.updateTask(oldTask.id, { status: MaintenanceTaskStatus.CANCELLED });
      await tx.createTask({
        id: randomUUID(),
        incidentId: incident.id,
        hubId: incident.hubId,
        title: incident.title,
        description: note ? `${incident.description}\n\nOperator note: ${note}` : incident.description,
        severity: incident.severity,
        status: MaintenanceTaskStatus.ASSIGNED,
        assignedTo: technicianId,
        assignedBy: operator.id,
        assignedAt: now,
        acceptedAt: null,
        startedAt: null,
        completedAt: null,
        block: null,
        result: null,
        activity: [
          {
            status: MaintenanceTaskStatus.ASSIGNED,
            actorId: operator.id,
            actorName: operator.fullName,
            actorRole: operator.role,
            note: [priority === 'now' ? 'Start now' : 'Next in queue', note].filter(Boolean).join(' · '),
            at: now,
          },
        ],
      });
      return tx.update(incident.id, { status: S.ASSIGNED, assignedTo: technicianId, assignedAt: now });
    });

    eventBus.emit('incident:assigned', { incident: updated, technicianId, teamId: team.id, priority, reassigned: !!oldTask });
    return this.toListItem(updated!);
  }

  /** UI-14: reject a false or duplicate report and put the equipment back in service. */
  async dismiss(id: string, dto: DismissIncidentDto = {}): Promise<IncidentListItemDto> {
    const incident = await this.getOrThrow(id);
    this.assertStatus(incident, TRIAGE);
    const updated = await this.repo.update(incident.id, {
      status: S.REJECTED,
      resolvedAt: new Date(),
      resolutionResult: dto.reason?.trim() || 'Dismissed by operator',
    });
    await this.releaseEquipment(incident);
    eventBus.emit('incident:dismissed', updated);
    return this.toListItem(updated!);
  }

  private async pickTechnician(team: MaintenanceTeam, exclude?: string): Promise<string | null> {
    const loads = await Promise.all(
      team.memberIds.filter((m) => m !== exclude).map(async (m) => ({ id: m, open: await this.repo.countOpenTasks(m) })),
    );
    return loads.filter((l) => l.open < MAX_OPEN_TASKS).sort((a, b) => a.open - b.open)[0]?.id ?? null;
  }

  private async releaseEquipment(incident: Incident): Promise<void> {
    const equipmentId = equipmentIdOf(incident);
    const status = UNLOCK_STATUS[incident.targetType];
    if (!equipmentId || !status) return;
    const others = await this.repo.findOpenByEquipment(incident.targetType, equipmentId, incident.id);
    if (!others.length) await this.repo.setEquipmentStatus(incident.targetType, equipmentId, status);
  }

  private validateCreate(dto: CreateIncidentDto): void {
    const errors: Record<string, string> = {};
    const types = Object.values(IncidentTargetType) as string[];
    if (!dto || !types.includes(dto.targetType)) errors.targetType = `targetType must be one of ${types.join(', ')}`;
    else if (dto.targetType === IncidentTargetType.HUB_FACILITY) {
      if (!dto.hubId) errors.hub = 'hubId is required for HUB_FACILITY';
    } else if (!dto.equipmentId) errors.equipment = 'equipmentId is required';
    if (!dto?.issueType?.trim()) errors.issueType = 'issueType is required';
    if ((dto?.description?.trim().length ?? 0) < MIN_DESCRIPTION) errors.description = `At least ${MIN_DESCRIPTION} characters`;
    if (dto?.images != null && (!Array.isArray(dto.images) || dto.images.some((u) => typeof u !== 'string'))) {
      errors.images = 'images must be an array of URLs';
    } else if ((dto?.images?.length ?? 0) > MAX_PHOTOS) errors.images = `At most ${MAX_PHOTOS} photos`;

    if (Object.keys(errors).length) {
      throw new BadRequestError('Invalid incident report', IncidentErrorCode.INVALID_INCIDENT_INPUT, errors);
    }
  }

  private async getOrThrow(id: string): Promise<Incident> {
    const incident = await this.repo.findById(id);
    if (!incident) throw new NotFoundError(`Incident '${id}' not found`, IncidentErrorCode.INCIDENT_NOT_FOUND);
    return incident;
  }

  private assertStatus(incident: Incident, allowed: S[]): void {
    if (!allowed.includes(incident.status)) {
      throw new UnprocessableError(
        `Incident ${incident.code} is ${incident.status}; expected ${allowed.join(' or ')}`,
        IncidentErrorCode.INVALID_INCIDENT_STATE,
      );
    }
  }

  private async toListItem(incident: Incident): Promise<IncidentListItemDto> {
    const equipmentId = equipmentIdOf(incident);
    const [hub, reporter, equipment, task] = await Promise.all([
      this.repo.findHubById(incident.hubId),
      this.repo.findUserById(incident.reporterId),
      equipmentId ? this.repo.findEquipment(incident.targetType, equipmentId) : Promise.resolve(null),
      this.repo.findActiveTaskByIncident(incident.id),
    ]);
    const [team, technician] = task
      ? await Promise.all([this.repo.findTeamByMember(task.assignedTo), this.repo.findUserById(task.assignedTo)])
      : [null, null];

    return {
      id: incident.id,
      code: incident.code,
      hubId: incident.hubId,
      hubName: hub?.name ?? incident.hubId,
      targetType: incident.targetType,
      targetId: equipmentId,
      targetCode: equipment?.code ?? null,
      title: incident.title,
      description: incident.description,
      images: incident.images ?? [],
      severity: incident.severity,
      classified: incident.status !== S.REPORTED,
      status: incident.status,
      reporterId: incident.reporterId,
      reporterName: reporter?.fullName ?? null,
      reportedAt: iso(incident.reportedAt)!,
      assignedAt: iso(incident.assignedAt),
      resolvedAt: iso(incident.resolvedAt),
      resolutionResult: incident.resolutionResult ?? null,
      task: task
        ? {
            id: task.id,
            status: task.status,
            teamId: team?.id ?? null,
            teamName: team?.name ?? null,
            technicianId: task.assignedTo,
            technicianName: technician?.fullName ?? null,
            blocked: task.block ? (task.block.note ?? task.block.reason) : null,
            result: task.result?.text ?? null,
          }
        : null,
    };
  }
}

export const incidentService = new IncidentService();
