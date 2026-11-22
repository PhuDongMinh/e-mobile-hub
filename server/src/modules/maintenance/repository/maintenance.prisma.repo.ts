import {
  ChargingPointStatus,
  IncidentSeverity,
  IncidentStatus,
  IncidentTargetType,
  MaintenanceBlockReason,
  MaintenanceTaskStatus,
  ParkingSpaceStatus,
  Role,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import prisma from '../../../core/database/prisma.js';
import {
  toChargingPointModel,
  toHubModel,
  toParkingSpaceModel,
  toVehicleModel,
  toVehicleTypeModel,
} from '../../../core/database/prisma-mappers.js';
import {
  MaintenanceTask as PrismaMaintenanceTask,
  Prisma,
} from '../../../generated/prisma/index.js';
import { ChargingPoint } from '../../charging/charging.model.js';
import { Hub } from '../../hubs/hub.model.js';
import { Incident } from '../../incidents/incident.model.js';
import { ParkingSpace } from '../../parking/parking.model.js';
import { Vehicle, VehicleType } from '../../vehicles/vehicle.model.js';
import {
  MaintenanceTask,
  MaintenanceTaskActivity,
  MaintenanceTeam,
} from '../maintenance.model.js';
import { maintenanceRepository as mockFallback } from './maintenance.mock.repo.js';
import { IMaintenanceRepository } from './maintenance.repo.js';

function toMaintenanceTaskModel(row: PrismaMaintenanceTask): MaintenanceTask {
  const rawBlock = row.block as Record<string, any> | null;
  const rawResult = row.result as Record<string, any> | null;
  const rawActivity = Array.isArray(row.activity) ? row.activity : [];

  const activity: MaintenanceTaskActivity[] = rawActivity.map((item: any) => ({
    status: (item?.status ?? row.status) as MaintenanceTaskStatus,
    actorId: String(item?.actorId ?? row.assignedBy),
    actorName: String(item?.actorName ?? 'Maintenance Staff'),
    actorRole: (item?.actorRole ?? Role.MAINTENANCE_STAFF) as Role,
    note: item?.note ?? null,
    at: item?.at ? new Date(item.at) : row.updatedAt,
  }));

  return {
    id: row.id,
    incidentId: row.incidentId,
    hubId: row.hubId,
    title: row.title,
    description: row.description,
    severity: row.severity as IncidentSeverity,
    status: row.status as MaintenanceTaskStatus,
    assignedTo: row.assignedTo,
    assignedBy: row.assignedBy,
    assignedAt: row.assignedAt,
    acceptedAt: row.acceptedAt ?? null,
    startedAt: row.startedAt ?? null,
    completedAt: row.completedAt ?? null,
    block:
      rawBlock && rawBlock.reason
        ? {
            reason: rawBlock.reason as MaintenanceBlockReason,
            note: rawBlock.note ?? null,
            blockedAt: rawBlock.blockedAt
              ? new Date(rawBlock.blockedAt)
              : row.updatedAt,
          }
        : null,
    result:
      rawResult && rawResult.text
        ? {
            text: String(rawResult.text),
            reportedBy: String(rawResult.reportedBy ?? 'Maintenance Demo'),
            reportedAt: rawResult.reportedAt
              ? new Date(rawResult.reportedAt)
              : row.completedAt ?? row.updatedAt,
          }
        : null,
    activity,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class MaintenancePrismaRepository implements IMaintenanceRepository {
  // ADDED: Short-circuit repeated connection errors for 5s when local Postgres container is offline
  private offlineUntil = 0;

  private async tryDb<T>(
    dbOp: () => Promise<T>,
    fallbackOp: () => Promise<T>
  ): Promise<T> {
    if (Date.now() < this.offlineUntil) {
      return fallbackOp();
    }
    try {
      return await dbOp();
    } catch {
      this.offlineUntil = Date.now() + 5000;
      return fallbackOp();
    }
  }

  async findAll(): Promise<MaintenanceTask[]> {
    return this.tryDb(
      async () => {
        const rows = await prisma.maintenanceTask.findMany({
          orderBy: { assignedAt: 'desc' },
        });
        return rows.map(toMaintenanceTaskModel);
      },
      () => mockFallback.findAll()
    );
  }

  async findById(id: string): Promise<MaintenanceTask | null> {
    return this.tryDb(
      async () => {
        const trimmed = id.trim();
        const row = await prisma.maintenanceTask.findFirst({
          where: {
            OR: [
              { id: { equals: trimmed, mode: 'insensitive' } },
              { incidentId: { equals: trimmed, mode: 'insensitive' } },
            ],
          },
        });
        return row ? toMaintenanceTaskModel(row) : null;
      },
      () => mockFallback.findById(id)
    );
  }

  async create(data: Partial<MaintenanceTask>): Promise<MaintenanceTask> {
    return this.tryDb(
      async () => {
        const now = new Date();
        const row = await prisma.maintenanceTask.create({
          data: {
            id: data.id || `TASK-${Date.now()}`,
            incidentId: data.incidentId!,
            hubId: data.hubId!,
            title: data.title!,
            description: data.description ?? '',
            severity: data.severity ?? IncidentSeverity.MEDIUM,
            status: data.status ?? MaintenanceTaskStatus.ASSIGNED,
            assignedTo: data.assignedTo!,
            assignedBy: data.assignedBy ?? 'user-system-operator-1',
            assignedAt: data.assignedAt ?? now,
            acceptedAt: data.acceptedAt ?? null,
            startedAt: data.startedAt ?? null,
            completedAt: data.completedAt ?? null,
            block: data.block
              ? (data.block as unknown as Prisma.InputJsonValue)
              : Prisma.DbNull,
            result: data.result
              ? (data.result as unknown as Prisma.InputJsonValue)
              : Prisma.DbNull,
            activity: (data.activity ?? []) as unknown as Prisma.InputJsonValue,
            createdAt: data.createdAt ?? now,
            updatedAt: data.updatedAt ?? now,
          },
        });
        return toMaintenanceTaskModel(row);
      },
      () => mockFallback.create(data)
    );
  }

  async update(
    id: string,
    data: Partial<MaintenanceTask>
  ): Promise<MaintenanceTask | null> {
    return this.tryDb(
      async () => {
        const existing = await this.findById(id);
        if (!existing) return null;

        const row = await prisma.maintenanceTask.update({
          where: { id: existing.id },
          data: {
            ...(data.status !== undefined ? { status: data.status } : {}),
            ...(data.severity !== undefined ? { severity: data.severity } : {}),
            ...(data.acceptedAt !== undefined
              ? { acceptedAt: data.acceptedAt }
              : {}),
            ...(data.startedAt !== undefined
              ? { startedAt: data.startedAt }
              : {}),
            ...(data.completedAt !== undefined
              ? { completedAt: data.completedAt }
              : {}),
            ...(data.block !== undefined
              ? {
                  block: data.block
                    ? (data.block as unknown as Prisma.InputJsonValue)
                    : Prisma.DbNull,
                }
              : {}),
            ...(data.result !== undefined
              ? {
                  result: data.result
                    ? (data.result as unknown as Prisma.InputJsonValue)
                    : Prisma.DbNull,
                }
              : {}),
            ...(data.activity !== undefined
              ? { activity: data.activity as unknown as Prisma.InputJsonValue }
              : {}),
            updatedAt: new Date(),
          },
        });
        return toMaintenanceTaskModel(row);
      },
      () => mockFallback.update(id, data)
    );
  }

  async delete(id: string): Promise<boolean> {
    return this.tryDb(
      async () => {
        const existing = await this.findById(id);
        if (!existing) return false;
        await prisma.maintenanceTask.delete({ where: { id: existing.id } });
        return true;
      },
      () => mockFallback.delete(id)
    );
  }

  async findByAssignee(userId: string): Promise<MaintenanceTask[]> {
    return this.tryDb(
      async () => {
        const rows = await prisma.maintenanceTask.findMany({
          where: { assignedTo: userId },
        });
        return rows.map(toMaintenanceTaskModel);
      },
      () => mockFallback.findByAssignee(userId)
    );
  }

  async findTeamByUserId(userId: string): Promise<MaintenanceTeam | null> {
    return this.tryDb(
      async () => {
        const rows = await prisma.maintenanceTeam.findMany();
        for (const row of rows) {
          const memberIds = Array.isArray(row.memberIds)
            ? row.memberIds.map(String)
            : [];
          const hubIds = Array.isArray(row.hubIds)
            ? row.hubIds.map(String)
            : [];
          if (memberIds.includes(userId)) {
            return {
              id: row.id,
              name: row.name,
              hubIds,
              memberIds,
            };
          }
        }
        return null;
      },
      () => mockFallback.findTeamByUserId(userId)
    );
  }

  async findIncidentById(id: string): Promise<Incident | null> {
    return this.tryDb(
      async () => {
        const row = await prisma.incident.findFirst({
          where: { OR: [{ id }, { code: id }] },
        });
        if (!row) return null;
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
      },
      () => mockFallback.findIncidentById(id)
    );
  }

  async findHubById(id: string): Promise<Hub | null> {
    return this.tryDb(
      async () => {
        const row = await prisma.hub.findUnique({ where: { id } });
        return row ? toHubModel(row) : null;
      },
      () => mockFallback.findHubById(id)
    );
  }

  async findVehicleById(id: string): Promise<Vehicle | null> {
    return this.tryDb(
      async () => {
        const row = await prisma.vehicle.findUnique({ where: { id } });
        return row ? toVehicleModel(row) : null;
      },
      () => mockFallback.findVehicleById(id)
    );
  }

  async findVehicleTypeById(id: string): Promise<VehicleType | null> {
    return this.tryDb(
      async () => {
        const row = await prisma.vehicleType.findUnique({ where: { id } });
        return row ? toVehicleTypeModel(row) : null;
      },
      () => mockFallback.findVehicleTypeById(id)
    );
  }

  async findParkingSpaceById(id: string): Promise<ParkingSpace | null> {
    return this.tryDb(
      async () => {
        const row = await prisma.parkingSpace.findUnique({ where: { id } });
        return row ? toParkingSpaceModel(row) : null;
      },
      () => mockFallback.findParkingSpaceById(id)
    );
  }

  async findChargingPointById(id: string): Promise<ChargingPoint | null> {
    return this.tryDb(
      async () => {
        const row = await prisma.chargingPoint.findUnique({ where: { id } });
        return row ? toChargingPointModel(row) : null;
      },
      () => mockFallback.findChargingPointById(id)
    );
  }

  async resolveIncidentAndUnlockEquipment(
    incidentId: string,
    resolutionText: string
  ): Promise<void> {
    try {
      const now = new Date();
      await prisma.$transaction(async (tx) => {
        const incident = await tx.incident.findUnique({
          where: { id: incidentId },
        });
        if (!incident) return;

        await tx.incident.update({
          where: { id: incident.id },
          data: {
            status: IncidentStatus.RESOLVED,
            resolvedAt: now,
            resolutionResult: resolutionText,
            updatedAt: now,
          },
        });

        if (incident.vehicleId) {
          await tx.vehicle.update({
            where: { id: incident.vehicleId },
            data: { status: VehicleStatus.AVAILABLE },
          });
        } else if (incident.chargingPointId) {
          await tx.chargingPoint.update({
            where: { id: incident.chargingPointId },
            data: { status: ChargingPointStatus.OPERATIONAL },
          });
        } else if (incident.parkingSpaceId) {
          await tx.parkingSpace.update({
            where: { id: incident.parkingSpaceId },
            data: { status: ParkingSpaceStatus.AVAILABLE },
          });
        }
      });
    } catch {
      const inc = await mockFallback.findIncidentById(incidentId);
      if (inc) {
        inc.status = IncidentStatus.RESOLVED;
        inc.resolvedAt = new Date();
        inc.resolutionResult = resolutionText;
      }
    }
  }
}

export const maintenancePrismaRepository = new MaintenancePrismaRepository();
export default maintenancePrismaRepository;
