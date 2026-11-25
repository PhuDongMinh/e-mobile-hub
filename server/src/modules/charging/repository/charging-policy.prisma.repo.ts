import { Prisma, SmartChargingPolicy as PrismaSmartChargingPolicy } from '../../../generated/prisma/index.js';
import prisma from '../../../core/database/prisma.js';
import { isPrismaRecordNotFound } from '../../../core/database/prisma-errors.js';
import { SmartChargingPolicy } from '../charging.model.js';
import type { ChargingPolicyParameters } from '../charging-policy.dto.js';
import { IChargingPolicyRepository, PolicyRankMutation } from './charging-policy.repo.js';

function toSmartChargingPolicyModel(
  row: PrismaSmartChargingPolicy
): SmartChargingPolicy {
  return {
    id: row.id,
    hubId: row.hubId ?? null,
    name: row.name,
    parameters: row.parameters as unknown as ChargingPolicyParameters,
    priorityRank: row.priorityRank ?? null,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class ChargingPolicyPrismaRepository implements IChargingPolicyRepository {
  async findAllPolicies(): Promise<SmartChargingPolicy[]> {
    const rows = await prisma.smartChargingPolicy.findMany({
      orderBy: [{ priorityRank: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toSmartChargingPolicyModel);
  }

  async findActivePolicies(): Promise<SmartChargingPolicy[]> {
    const rows = await prisma.smartChargingPolicy.findMany({
      where: { isActive: true },
      orderBy: [{ priorityRank: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toSmartChargingPolicyModel);
  }

  async findPolicyById(id: string): Promise<SmartChargingPolicy | null> {
    const row = await prisma.smartChargingPolicy.findUnique({ where: { id } });
    return row ? toSmartChargingPolicyModel(row) : null;
  }

  async findHubById(hubId: string): Promise<{ id: string } | null> {
    return prisma.hub.findUnique({
      where: { id: hubId },
      select: { id: true },
    });
  }

  async createPolicy(policy: SmartChargingPolicy): Promise<SmartChargingPolicy> {
    const created = await prisma.smartChargingPolicy.create({
      data: {
        id: policy.id,
        hubId: policy.hubId ?? null,
        name: policy.name,
        parameters: policy.parameters as unknown as Prisma.InputJsonValue,
        priorityRank: policy.priorityRank ?? null,
        isActive: policy.isActive,
      },
    });
    return toSmartChargingPolicyModel(created);
  }

  async updatePolicy(
    id: string,
    changes: Partial<SmartChargingPolicy>
  ): Promise<SmartChargingPolicy | null> {
    try {
      const updated = await prisma.smartChargingPolicy.update({
        where: { id },
        data: {
          ...(changes.hubId !== undefined ? { hubId: changes.hubId } : {}),
          ...(changes.name !== undefined ? { name: changes.name } : {}),
          ...(changes.parameters !== undefined
            ? { parameters: changes.parameters as unknown as Prisma.InputJsonValue }
            : {}),
          ...(changes.priorityRank !== undefined ? { priorityRank: changes.priorityRank } : {}),
          ...(changes.isActive !== undefined ? { isActive: changes.isActive } : {}),
        },
      });
      return toSmartChargingPolicyModel(updated);
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return null;
      throw error;
    }
  }

  async applyRankMutationsTx(
    mutations: PolicyRankMutation[],
    deleteId?: string
  ): Promise<void> {
    if (mutations.length === 0 && !deleteId) return;
    await prisma.$transaction(async (tx) => {
      for (const m of mutations) {
        await tx.smartChargingPolicy.update({
          where: { id: m.id },
          data: {
            ...(m.changes.hubId !== undefined ? { hubId: m.changes.hubId } : {}),
            ...(m.changes.name !== undefined ? { name: m.changes.name } : {}),
            ...(m.changes.parameters !== undefined
              ? { parameters: m.changes.parameters as unknown as Prisma.InputJsonValue }
              : {}),
            ...(m.changes.priorityRank !== undefined
              ? { priorityRank: m.changes.priorityRank }
              : {}),
            ...(m.changes.isActive !== undefined ? { isActive: m.changes.isActive } : {}),
          },
        });
      }
      if (deleteId) {
        await tx.smartChargingPolicy.delete({ where: { id: deleteId } });
      }
    });
  }

  async setPolicyActive(
    id: string,
    isActive: boolean
  ): Promise<SmartChargingPolicy | null> {
    return this.updatePolicy(id, { isActive });
  }

  async deletePolicy(id: string): Promise<boolean> {
    try {
      await prisma.smartChargingPolicy.delete({ where: { id } });
      return true;
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return false;
      throw error;
    }
  }
}
