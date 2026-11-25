import crypto from 'crypto';
import {
  IncidentSeverity,
  IncidentStatus,
  IncidentTargetType,
  Role,
} from '@e-mobile-hub/shared/domain/enum';
import {
  IncidentErrorCode,
  SystemErrorCode,
} from '@e-mobile-hub/shared/domain/error-codes';
import { AuthUserPayload } from '../../core/auth/auth.middleware.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../core/errors/app.error.js';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import { eventBus } from '../../core/events/EventBus.js';
// ADDED: Use shared accelerated systemClock for incident timestamps
import { systemClock } from '../../core/time/system-clock.js';
import {
  CreateIncidentRequestDto,
  IncidentResponseDto,
  UpdateIncidentRequestDto,
} from './incident.dto.js';
import {
  IIncidentRepository,
  IncidentRecord,
  SupportedStudentIncidentTargetType,
} from './repository/incident.repo.js';

const SUPPORTED_STUDENT_TARGET_TYPES = new Set<string>([
  IncidentTargetType.VEHICLE,
  IncidentTargetType.CHARGING_POINT,
  IncidentTargetType.PARKING_SPACE,
]);

const VALID_SEVERITIES = new Set<string>(Object.values(IncidentSeverity));

function toIncidentResponseDto(record: IncidentRecord): IncidentResponseDto {
  const targetId =
    record.vehicleId ??
    record.chargingPointId ??
    record.parkingSpaceId ??
    record.hubId;

  return {
    id: record.id,
    code: record.code,
    hubId: record.hubId,
    hubName: record.hubName ?? null,
    reporterId: record.reporterId,
    targetType: record.targetType,
    targetId,
    equipmentCode: record.equipmentCode ?? targetId,
    vehicleId: record.vehicleId ?? null,
    chargingPointId: record.chargingPointId ?? null,
    parkingSpaceId: record.parkingSpaceId ?? null,
    title: record.title,
    issueType: record.title,
    description: record.description,
    severity: record.severity,
    status: record.status,
    reportedAt: new Date(record.reportedAt).toISOString(),
    createdAt: new Date(record.createdAt).toISOString(),
    resolvedAt: record.resolvedAt ? new Date(record.resolvedAt).toISOString() : null,
    resolutionResult: record.resolutionResult ?? null,
    // ADDED: Expose UI-14 triage/assignment metadata
    assignedTo: record.assignedTo ?? null,
    assignedAt: record.assignedAt ? new Date(record.assignedAt).toISOString() : null,
    incidentStatus: record.status,
    maintenanceTaskId: record.maintenanceTaskId ?? null,
  };
}

export class IncidentService {
  constructor(private readonly repo: IIncidentRepository) {}

  private async generateUniqueCode(now: Date): Promise<string> {
    const year = now.getUTCFullYear();
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const digits = Math.floor(1000 + Math.random() * 9000);
      const code = `INC-${year}-${digits}`;
      const existing = await this.repo.findByCode(code);
      if (!existing) return code;
    }
    return `INC-${year}-${Date.now().toString().slice(-6)}`;
  }

  async reportIncident(
    dto: CreateIncidentRequestDto,
    actor: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<IncidentResponseDto> {
    const normalizedType = String(dto.targetType || '').trim().toUpperCase();
    if (!SUPPORTED_STUDENT_TARGET_TYPES.has(normalizedType)) {
      throw new BadRequestError(
        'targetType must be one of VEHICLE, CHARGING_POINT, or PARKING_SPACE.',
        IncidentErrorCode.INVALID_INCIDENT_PAYLOAD
      );
    }
    const targetType = normalizedType as SupportedStudentIncidentTargetType;

    const idOrCode = String(dto.targetId || dto.equipmentCode || '').trim();
    if (!idOrCode) {
      throw new BadRequestError(
        'targetId or equipmentCode is required.',
        IncidentErrorCode.INVALID_INCIDENT_PAYLOAD
      );
    }

    const title = String(dto.issueType || dto.title || '').trim();
    if (!title) {
      throw new BadRequestError(
        'issueType (or title) is required.',
        IncidentErrorCode.INVALID_INCIDENT_PAYLOAD
      );
    }

    const description = String(dto.description || '').trim();
    if (description.length < 3) {
      throw new BadRequestError(
        'description must contain at least 3 characters.',
        IncidentErrorCode.INVALID_INCIDENT_PAYLOAD
      );
    }

    const normalizedSeverity = String(dto.severity || IncidentSeverity.MEDIUM)
      .trim()
      .toUpperCase();
    if (!VALID_SEVERITIES.has(normalizedSeverity)) {
      throw new BadRequestError(
        'Invalid incident severity.',
        IncidentErrorCode.INVALID_INCIDENT_PAYLOAD
      );
    }

    const equipment = await this.repo.resolveEquipment(targetType, idOrCode);
    if (!equipment) {
      throw new NotFoundError(
        `${targetType} '${idOrCode}' was not found.`,
        IncidentErrorCode.EQUIPMENT_NOT_FOUND
      );
    }
    if (!equipment.hubId) {
      throw new BadRequestError(
        `${targetType} '${equipment.equipmentCode}' has no assigned hubId.`,
        IncidentErrorCode.EQUIPMENT_NOT_FOUND
      );
    }

    const existingOpen = await this.repo.findOpenByEquipment(
      targetType,
      equipment.equipmentId
    );
    if (existingOpen) {
      throw new ConflictError(
        `${equipment.equipmentCode} already has an open incident (${existingOpen.code}).`,
        IncidentErrorCode.DUPLICATE_INCIDENT
      );
    }

    const code = await this.generateUniqueCode(now);
    const created = await this.repo.createAndLockEquipmentTx({
      id: crypto.randomUUID(),
      code,
      hubId: equipment.hubId,
      reporterId: actor.id,
      targetType,
      equipmentId: equipment.equipmentId,
      title,
      description,
      severity: normalizedSeverity as IncidentSeverity,
      now,
    });

    const response = toIncidentResponseDto(created);
    // CHANGED: Use canonical SOCKET_EVENTS.INCIDENT_REPORTED contract
    eventBus?.emit?.(SOCKET_EVENTS.INCIDENT_REPORTED, { hubId: created.hubId, payload: response });
    eventBus?.emit?.(SOCKET_EVENTS.HUB_RESOURCES_UPDATED, { hubId: created.hubId });
    return response;
  }

  async listMyIncidents(actor: AuthUserPayload): Promise<IncidentResponseDto[]> {
    const records = await this.repo.listByReporterId(actor.id);
    return records.map(toIncidentResponseDto);
  }

  async listIncidents(
    actor: AuthUserPayload,
    requestedHubId?: string
  ): Promise<IncidentResponseDto[]> {
    if (actor.role !== Role.SYSTEM_OPERATOR && actor.role !== Role.HUB_OPERATOR) {
      throw new ForbiddenError(
        'Only System or Hub Operators can view all incidents.',
        SystemErrorCode.FORBIDDEN
      );
    }
    const scopedHubId =
      actor.role === Role.HUB_OPERATOR ? actor.managedHubId || requestedHubId : requestedHubId;
    const records = await this.repo.listAll(scopedHubId || undefined);
    return records.map(toIncidentResponseDto);
  }

  // ADDED: UI-14 Get single incident by ID or code
  async getIncidentById(
    idOrCode: string,
    actor: AuthUserPayload
  ): Promise<IncidentResponseDto> {
    if (!this.repo.findByIdOrCode) {
      throw new NotFoundError(
        `Incident '${idOrCode}' not found.`,
        IncidentErrorCode.EQUIPMENT_NOT_FOUND
      );
    }
    const record = await this.repo.findByIdOrCode(idOrCode);
    if (!record) {
      throw new NotFoundError(
        `Incident '${idOrCode}' not found.`,
        IncidentErrorCode.EQUIPMENT_NOT_FOUND
      );
    }
    if (
      actor.role === Role.HUB_OPERATOR &&
      actor.managedHubId &&
      record.hubId !== actor.managedHubId
    ) {
      throw new ForbiddenError(
        'Hub Operators can only access incidents of their managed hub.',
        SystemErrorCode.FORBIDDEN
      );
    }
    return toIncidentResponseDto(record);
  }

  // ADDED: UI-14 Triage / Dispatch to Maintenance / Dismiss or Resolve Incident
  async updateIncident(
    idOrCode: string,
    dto: UpdateIncidentRequestDto,
    actor: AuthUserPayload,
    now: Date = systemClock.now()
  ): Promise<IncidentResponseDto> {
    if (
      actor.role !== Role.SYSTEM_OPERATOR &&
      actor.role !== Role.HUB_OPERATOR
    ) {
      throw new ForbiddenError(
        'Only System or Hub Operators can update incidents.',
        SystemErrorCode.FORBIDDEN
      );
    }

    if (!this.repo.updateIncidentTx) {
      throw new NotFoundError(
        `Incident '${idOrCode}' not found.`,
        IncidentErrorCode.EQUIPMENT_NOT_FOUND
      );
    }

    let normalizedSeverity: IncidentSeverity | undefined;
    if (dto.severity !== undefined) {
      const sev = String(dto.severity).trim().toUpperCase();
      if (!VALID_SEVERITIES.has(sev)) {
        throw new BadRequestError(
          'Invalid incident severity.',
          IncidentErrorCode.INVALID_INCIDENT_PAYLOAD
        );
      }
      normalizedSeverity = sev as IncidentSeverity;
    }

    const rawStatus = dto.incidentStatus ?? dto.status;
    let normalizedStatus: string | undefined;
    if (rawStatus !== undefined) {
      const st = String(rawStatus).trim().toUpperCase();
      if (st === 'DISMISSED') {
        normalizedStatus = IncidentStatus.REJECTED;
      } else if (!Object.values(IncidentStatus).includes(st as IncidentStatus)) {
        throw new BadRequestError(
          `Invalid incident status '${rawStatus}'.`,
          IncidentErrorCode.INVALID_INCIDENT_PAYLOAD
        );
      } else {
        normalizedStatus = st;
      }
    } else if (dto.assignedTo || dto.teamId || dto.team) {
      normalizedStatus = IncidentStatus.ASSIGNED;
    }

    const resolutionText =
      dto.resolutionResult ?? dto.reason ?? dto.note ?? undefined;
    const selectedTeam = dto.team ?? dto.teamId ?? undefined;

    const updated = await this.repo.updateIncidentTx({
      idOrCode,
      ...(normalizedSeverity !== undefined
        ? { severity: normalizedSeverity }
        : {}),
      ...(normalizedStatus !== undefined ? { status: normalizedStatus } : {}),
      ...(dto.assignedTo !== undefined || selectedTeam !== undefined
        ? { assignedTo: dto.assignedTo ?? selectedTeam ?? 'user-maintenance-1' }
        : {}),
      ...(selectedTeam !== undefined ? { team: selectedTeam } : {}),
      ...(resolutionText !== undefined
        ? { resolutionResult: resolutionText }
        : {}),
      actorId: actor.id,
      actorName: actor.fullName || 'System Operator',
      now,
    });

    if (!updated) {
      throw new NotFoundError(
        `Incident '${idOrCode}' not found.`,
        IncidentErrorCode.EQUIPMENT_NOT_FOUND
      );
    }

    const response = toIncidentResponseDto(updated);
    // CHANGED: Use canonical SOCKET_EVENTS.INCIDENT_UPDATED contract
    eventBus?.emit?.(SOCKET_EVENTS.INCIDENT_UPDATED, { hubId: updated.hubId, payload: response });
    eventBus?.emit?.(SOCKET_EVENTS.HUB_RESOURCES_UPDATED, { hubId: updated.hubId });
    return response;
  }
}
