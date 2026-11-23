import {
  Incident as PrismaIncident,
  Prisma,
} from '../../../generated/prisma/index.js';
import {
  ChargingPointStatus,
  IncidentSeverity,
  IncidentStatus,
  IncidentTargetType,
  MaintenanceTaskStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  Role,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { IncidentErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import prisma from '../../../core/database/prisma.js';
import { ConflictError } from '../../../core/errors/app.error.js';
import { Incident } from '../incident.model.js';
import {
  CreateIncidentTxParams,
  IIncidentRepository,
  IncidentRecord,
  ResolvedIncidentEquipment,
  SupportedStudentIncidentTargetType,
  UpdateIncidentTxParams,
} from './incident.repo.js';

const OPEN_INCIDENT_STATUSES: IncidentStatus[] = [
  IncidentStatus.REPORTED,
  IncidentStatus.ASSIGNED,
  IncidentStatus.IN_PROGRESS,
];

function toIncidentModel(row: PrismaIncident): Incident {
  return {
    id: row.id,
    code: row.code,
    hubId: row.hubId,
    reporterId: row.reporterId,
    assignedTo: row.assignedTo ?? null,
    targetType: row.targetType as IncidentTargetType,
    vehicleId: row.vehicleId ?? null,
    chargingPointId: row.chargingPointId ?? null,
    parkingSpaceId: row.parkingSpaceId ?? null,
    title: row.title,
    description: row.description,
    images: Array.isArray(row.images) ? row.images.map(String) : null,
    severity: row.severity as IncidentSeverity,
    status: row.status as IncidentStatus,
    reportedAt: row.reportedAt,
    assignedAt: row.assignedAt ?? null,
    startedAt: row.startedAt ?? null,
    resolvedAt: row.resolvedAt ?? null,
    resolutionResult: row.resolutionResult ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function buildEquipmentWhere(
  targetType: SupportedStudentIncidentTargetType,
  equipmentId: string
): Prisma.IncidentWhereInput {
  switch (targetType) {
    case IncidentTargetType.VEHICLE:
      return { targetType, vehicleId: equipmentId };
    case IncidentTargetType.CHARGING_POINT:
      return { targetType, chargingPointId: equipmentId };
    case IncidentTargetType.PARKING_SPACE:
      return { targetType, parkingSpaceId: equipmentId };
  }
}

export class IncidentPrismaRepository implements IIncidentRepository {
  async resolveEquipment(
    targetType: SupportedStudentIncidentTargetType,
    idOrCode: string
  ): Promise<ResolvedIncidentEquipment | null> {
    const trimmed = idOrCode.trim();
    if (!trimmed) return null;

    if (targetType === IncidentTargetType.VEHICLE) {
      const row = await prisma.vehicle.findFirst({
        where: {
          OR: [
            { id: { equals: trimmed, mode: 'insensitive' } },
            { code: { equals: trimmed, mode: 'insensitive' } },
          ],
        },
      });
      if (!row) return null;
      const hub = row.currentHubId
        ? await prisma.hub.findUnique({ where: { id: row.currentHubId }, select: { name: true } })
        : null;
      return {
        targetType,
        equipmentId: row.id,
        equipmentCode: row.code,
        hubId: row.currentHubId ?? '',
        hubName: hub?.name ?? null,
      };
    }

    if (targetType === IncidentTargetType.CHARGING_POINT) {
      const row = await prisma.chargingPoint.findFirst({
        where: {
          OR: [
            { id: { equals: trimmed, mode: 'insensitive' } },
            { code: { equals: trimmed, mode: 'insensitive' } },
          ],
        },
      });
      if (!row) return null;
      const hub = await prisma.hub.findUnique({ where: { id: row.hubId }, select: { name: true } });
      return {
        targetType,
        equipmentId: row.id,
        equipmentCode: row.code,
        hubId: row.hubId,
        hubName: hub?.name ?? null,
      };
    }

    const row = await prisma.parkingSpace.findFirst({
      where: {
        OR: [
          { id: { equals: trimmed, mode: 'insensitive' } },
          { slotNumber: { equals: trimmed, mode: 'insensitive' } },
        ],
      },
    });
    if (!row) return null;
    const hub = await prisma.hub.findUnique({ where: { id: row.hubId }, select: { name: true } });
    return {
      targetType,
      equipmentId: row.id,
      equipmentCode: row.slotNumber,
      hubId: row.hubId,
      hubName: hub?.name ?? null,
    };
  }

  async findOpenByEquipment(
    targetType: SupportedStudentIncidentTargetType,
    equipmentId: string
  ): Promise<Incident | null> {
    const row = await prisma.incident.findFirst({
      where: {
        ...buildEquipmentWhere(targetType, equipmentId),
        status: { in: OPEN_INCIDENT_STATUSES },
      },
      orderBy: { reportedAt: 'desc' },
    });
    return row ? toIncidentModel(row) : null;
  }

  async findByCode(code: string): Promise<Incident | null> {
    const row = await prisma.incident.findUnique({ where: { code } });
    return row ? toIncidentModel(row) : null;
  }

  async createAndLockEquipmentTx(params: CreateIncidentTxParams): Promise<IncidentRecord> {
    return prisma.$transaction(async (tx) => {
      const duplicate = await tx.incident.findFirst({
        where: {
          ...buildEquipmentWhere(params.targetType, params.equipmentId),
          status: { in: OPEN_INCIDENT_STATUSES },
        },
      });
      if (duplicate) {
        throw new ConflictError(
          `Equipment already has an active open incident (${duplicate.code}).`,
          IncidentErrorCode.DUPLICATE_INCIDENT
        );
      }

      const created = await tx.incident.create({
        data: {
          id: params.id,
          code: params.code,
          hubId: params.hubId,
          reporterId: params.reporterId,
          targetType: params.targetType,
          vehicleId:
            params.targetType === IncidentTargetType.VEHICLE ? params.equipmentId : null,
          chargingPointId:
            params.targetType === IncidentTargetType.CHARGING_POINT ? params.equipmentId : null,
          parkingSpaceId:
            params.targetType === IncidentTargetType.PARKING_SPACE ? params.equipmentId : null,
          title: params.title,
          description: params.description,
          severity: params.severity,
          status: IncidentStatus.REPORTED,
          reportedAt: params.now,
        },
        include: {
          hub: { select: { name: true } },
          vehicle: { select: { code: true } },
          chargingPoint: { select: { code: true } },
          parkingSpace: { select: { slotNumber: true } },
        },
      });

      if (params.targetType === IncidentTargetType.VEHICLE) {
        await tx.vehicle.update({
          where: { id: params.equipmentId },
          data: { status: VehicleStatus.MAINTENANCE },
        });
        await tx.chargingReservation.updateMany({
          where: {
            vehicleId: params.equipmentId,
            source: 'HUB_VEHICLE',
            status: ReservationStatus.PENDING,
          },
          data: {
            status: ReservationStatus.CANCELLED,
            cancelledAt: params.now,
          },
        });
      } else if (params.targetType === IncidentTargetType.CHARGING_POINT) {
        await tx.chargingPoint.update({
          where: { id: params.equipmentId },
          data: { status: ChargingPointStatus.MAINTENANCE },
        });
      } else if (params.targetType === IncidentTargetType.PARKING_SPACE) {
        await tx.parkingSpace.update({
          where: { id: params.equipmentId },
          data: { status: ParkingSpaceStatus.MAINTENANCE },
        });
      }

      const equipmentCode =
        created.vehicle?.code ??
        created.chargingPoint?.code ??
        created.parkingSpace?.slotNumber ??
        params.equipmentId;

      return {
        ...toIncidentModel(created),
        hubName: created.hub?.name ?? null,
        equipmentCode,
      };
    });
  }

  async listByReporterId(reporterId: string): Promise<IncidentRecord[]> {
    const rows = await prisma.incident.findMany({
      where: { reporterId },
      orderBy: [{ reportedAt: 'desc' }, { createdAt: 'desc' }],
      include: {
        hub: { select: { name: true } },
        vehicle: { select: { code: true } },
        chargingPoint: { select: { code: true } },
        parkingSpace: { select: { slotNumber: true } },
      },
    });

    return rows.map((row) => ({
      ...toIncidentModel(row),
      hubName: row.hub?.name ?? null,
      equipmentCode:
        row.vehicle?.code ??
        row.chargingPoint?.code ??
        row.parkingSpace?.slotNumber ??
        row.vehicleId ??
        row.chargingPointId ??
        row.parkingSpaceId ??
        row.hubId,
    }));
  }

  async listAll(hubId?: string): Promise<IncidentRecord[]> {
    const rows = await prisma.incident.findMany({
      ...(hubId ? { where: { hubId } } : {}),
      orderBy: [{ reportedAt: 'desc' }, { createdAt: 'desc' }],
      include: {
        hub: { select: { name: true } },
        vehicle: { select: { code: true } },
        chargingPoint: { select: { code: true } },
        parkingSpace: { select: { slotNumber: true } },
      },
    });

    return rows.map((row) => ({
      ...toIncidentModel(row),
      hubName: row.hub?.name ?? null,
      equipmentCode:
        row.vehicle?.code ??
        row.chargingPoint?.code ??
        row.parkingSpace?.slotNumber ??
        row.vehicleId ??
        row.chargingPointId ??
        row.parkingSpaceId ??
        row.hubId,
    }));
  }

  // ADDED: UI-14 Find single incident by UUID or code (e.g. INC-2026-1234 / IR-2001)
  async findByIdOrCode(idOrCode: string): Promise<IncidentRecord | null> {
    const trimmed = idOrCode.trim();
    const row = await prisma.incident.findFirst({
      where: {
        OR: [
          { id: trimmed },
          { code: { equals: trimmed, mode: 'insensitive' } },
        ],
      },
      include: {
        hub: { select: { name: true } },
        vehicle: { select: { code: true } },
        chargingPoint: { select: { code: true } },
        parkingSpace: { select: { slotNumber: true } },
        maintenanceTasks: { select: { id: true }, take: 1 },
      },
    });
    if (!row) return null;

    return {
      ...toIncidentModel(row),
      hubName: row.hub?.name ?? null,
      equipmentCode:
        row.vehicle?.code ??
        row.chargingPoint?.code ??
        row.parkingSpace?.slotNumber ??
        row.vehicleId ??
        row.chargingPointId ??
        row.parkingSpaceId ??
        row.hubId,
      maintenanceTaskId: row.maintenanceTasks?.[0]?.id ?? null,
    };
  }

  // ADDED: UI-14 Atomic triage / dispatch to maintenance / dismiss or resolve incident in PostgreSQL
  async updateIncidentTx(
    params: UpdateIncidentTxParams
  ): Promise<IncidentRecord | null> {
    const trimmed = params.idOrCode.trim();
    return prisma.$transaction(async (tx) => {
      const existing = await tx.incident.findFirst({
        where: {
          OR: [
            { id: trimmed },
            { code: { equals: trimmed, mode: 'insensitive' } },
          ],
        },
        include: {
          maintenanceTasks: true,
        },
      });
      if (!existing) return null;

      const nextSeverity =
        params.severity ?? (existing.severity as IncidentSeverity);
      const nextStatus =
        (params.status as IncidentStatus | undefined) ??
        (existing.status as IncidentStatus);

      let resolvedAssigneeId =
        params.assignedTo !== undefined
          ? params.assignedTo
          : existing.assignedTo;

      // When assigning to maintenance, resolve valid technician ID in users table (fallback to user-maintenance-1)
      if (
        nextStatus === IncidentStatus.ASSIGNED ||
        (params.assignedTo !== undefined && params.assignedTo !== null)
      ) {
        const candidateId = resolvedAssigneeId || 'user-maintenance-1';
        const techUser = await tx.user.findFirst({
          where: {
            OR: [
              { id: candidateId },
              { email: candidateId },
              { role: Role.MAINTENANCE_STAFF },
            ],
          },
          orderBy: { id: 'asc' },
        });
        resolvedAssigneeId = techUser?.id ?? 'user-maintenance-1';
      }

      const isClosing =
        nextStatus === IncidentStatus.RESOLVED ||
        nextStatus === IncidentStatus.CLOSED ||
        nextStatus === IncidentStatus.REJECTED;

      const updated = await tx.incident.update({
        where: { id: existing.id },
        data: {
          severity: nextSeverity,
          status: nextStatus,
          ...(resolvedAssigneeId !== undefined
            ? { assignedTo: resolvedAssigneeId }
            : {}),
          ...(nextStatus === IncidentStatus.ASSIGNED && !existing.assignedAt
            ? { assignedAt: params.now }
            : {}),
          ...(nextStatus === IncidentStatus.IN_PROGRESS && !existing.startedAt
            ? { startedAt: params.now }
            : {}),
          ...(isClosing && !existing.resolvedAt
            ? { resolvedAt: params.now }
            : {}),
          ...(params.resolutionResult !== undefined
            ? { resolutionResult: params.resolutionResult }
            : {}),
          updatedAt: params.now,
        },
        include: {
          hub: { select: { name: true } },
          vehicle: { select: { code: true } },
          chargingPoint: { select: { code: true } },
          parkingSpace: { select: { slotNumber: true } },
        },
      });

      let linkedTaskId: string | null =
        existing.maintenanceTasks[0]?.id ?? null;

      // CHANGED: Only route MaintenanceTask to Team B (`user-maintenance-1`) when team is Team B (or unspecified)
      const normalizedTeam = (params.team ?? '').trim();
      const assignedToOtherTeam =
        Boolean(normalizedTeam) && normalizedTeam.toLowerCase() !== 'team b';

      if (assignedToOtherTeam && existing.maintenanceTasks.length > 0) {
        await tx.maintenanceTask.deleteMany({
          where: {
            incidentId: existing.id,
            status: MaintenanceTaskStatus.ASSIGNED,
          },
        });
        linkedTaskId = null;
      } else if (
        nextStatus === IncidentStatus.ASSIGNED &&
        resolvedAssigneeId &&
        !assignedToOtherTeam &&
        existing.maintenanceTasks.length === 0
      ) {
        const taskCount = await tx.maintenanceTask.count();
        const taskId = `TASK-${String(taskCount + 100).padStart(3, '0')}`;
        const createdTask = await tx.maintenanceTask.create({
          data: {
            id: taskId,
            incidentId: existing.id,
            hubId: existing.hubId,
            title: existing.title,
            description: existing.description,
            severity: nextSeverity,
            status: MaintenanceTaskStatus.ASSIGNED,
            assignedTo: resolvedAssigneeId,
            assignedBy: params.actorId,
            assignedAt: params.now,
            block: Prisma.DbNull,
            result: Prisma.DbNull,
            activity: [
              {
                status: MaintenanceTaskStatus.ASSIGNED,
                actorId: params.actorId,
                actorName: params.actorName,
                actorRole: Role.SYSTEM_OPERATOR,
                note:
                  params.resolutionResult ||
                  `Dispatched from incident ${existing.code} (${nextSeverity}).`,
                at: params.now.toISOString(),
              },
            ],
            createdAt: params.now,
            updatedAt: params.now,
          },
        });
        linkedTaskId = createdTask.id;
      } else if (existing.maintenanceTasks.length > 0 && params.severity) {
        await tx.maintenanceTask.updateMany({
          where: { incidentId: existing.id },
          data: { severity: nextSeverity, updatedAt: params.now },
        });
      }

      // If incident is dismissed/resolved/closed, unlock equipment back to AVAILABLE / OPERATIONAL
      if (isClosing) {
        if (existing.vehicleId) {
          await tx.vehicle.update({
            where: { id: existing.vehicleId },
            data: { status: VehicleStatus.AVAILABLE },
          });
        } else if (existing.chargingPointId) {
          await tx.chargingPoint.update({
            where: { id: existing.chargingPointId },
            data: { status: ChargingPointStatus.OPERATIONAL },
          });
        } else if (existing.parkingSpaceId) {
          await tx.parkingSpace.update({
            where: { id: existing.parkingSpaceId },
            data: { status: ParkingSpaceStatus.AVAILABLE },
          });
        }
      }

      return {
        ...toIncidentModel(updated),
        hubName: updated.hub?.name ?? null,
        equipmentCode:
          updated.vehicle?.code ??
          updated.chargingPoint?.code ??
          updated.parkingSpace?.slotNumber ??
          updated.vehicleId ??
          updated.chargingPointId ??
          updated.parkingSpaceId ??
          updated.hubId,
        maintenanceTaskId: linkedTaskId,
      };
    });
  }
}
