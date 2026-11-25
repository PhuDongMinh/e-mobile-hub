import { Prisma, SmartChargingPolicy as PrismaSmartChargingPolicy } from '../../../generated/prisma/index.js';
import prisma from '../../../core/database/prisma.js';
import { isPrismaRecordNotFound } from '../../../core/database/prisma-errors.js';
import { SmartChargingPolicy } from '../charging.model.js';
import { IChargingPolicyRepository } from './charging-policy.repo.js';

function toSmartChargingPolicyModel(
  row: PrismaSmartChargingPolicy
): SmartChargingPolicy {
  return {
    id: row.id,
    hubId: row.hubId ?? null,
    name: row.name,
    parameters: row.parameters,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class ChargingPolicyPrismaRepository implements IChargingPolicyRepository {
  async findAllPolicies(): Promise<SmartChargingPolicy[]> {
    const rows = await prisma.smartChargingPolicy.findMany({
      orderBy: { id: 'asc' },
    });
    return rows.map(toSmartChargingPolicyModel);
  }

  async findActivePolicies(): Promise<SmartChargingPolicy[]> {
    const rows = await prisma.smartChargingPolicy.findMany({
      where: { isActive: true },
      orderBy: { id: 'asc' },
    });
    return rows.map(toSmartChargingPolicyModel);
  }

  async findPolicyById(id: string): Promise<SmartChargingPolicy | null> {
    const row = await prisma.smartChargingPolicy.findUnique({ where: { id } });
    return row ? toSmartChargingPolicyModel(row) : null;
  }

  async createPolicy(policy: SmartChargingPolicy): Promise<SmartChargingPolicy> {
    const created = await prisma.smartChargingPolicy.create({
      data: {
        id: policy.id,
        hubId: policy.hubId ?? null,
        name: policy.name,
        parameters: policy.parameters as Prisma.InputJsonValue,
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
            ? { parameters: changes.parameters as Prisma.InputJsonValue }
            : {}),
          ...(changes.isActive !== undefined ? { isActive: changes.isActive } : {}),
        },
      });
      return toSmartChargingPolicyModel(updated);
    } catch (error) {
      if (isPrismaRecordNotFound(error)) return null;
      throw error;
    }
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
