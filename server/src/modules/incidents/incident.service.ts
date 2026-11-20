import crypto from 'crypto';
import {
  IncidentSeverity,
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
import { eventBus } from '../../core/events/EventBus.js';
import { CreateIncidentRequestDto, IncidentResponseDto } from './incident.dto.js';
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
    now: Date = new Date()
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
    eventBus?.emit?.('incident:created', response);
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: created.hubId });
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
}
