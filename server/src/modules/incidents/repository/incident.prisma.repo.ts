import {
  Incident as PrismaIncident,
  Prisma,
} from '../../../generated/prisma/index.js';
import {
  ChargingPointStatus,
  IncidentSeverity,
  IncidentStatus,
  IncidentTargetType,
  ParkingSpaceStatus,
  ReservationStatus,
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
}
