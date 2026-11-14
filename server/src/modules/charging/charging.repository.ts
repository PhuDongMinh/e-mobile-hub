import type { Prisma } from '@prisma/client';
import { prisma } from '../../core/database/prisma.js';
import type { ChargingPolicyInputDto, ChargingPolicyParameters } from './charging.dto.js';

// Serialize policy writes across server processes, including changes to the active policy.
const lockPolicies = (tx: Prisma.TransactionClient) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(1162692688)`;

export class ChargingRepository {
  findAllPolicies() {
    return prisma.smartChargingPolicy.findMany({ orderBy: { createdAt: 'asc' } });
  }

  findPolicyById(id: string) {
    return prisma.smartChargingPolicy.findUnique({ where: { id } });
  }

  createPolicy(name: string, parameters: ChargingPolicyParameters) {
    return prisma.$transaction(async (tx) => {
      await lockPolicies(tx);
      return tx.smartChargingPolicy.create({
        data: { name, parameters: parameters as unknown as Prisma.InputJsonValue, isActive: false },
      });
    });
  }

  updatePolicy(id: string, input: ChargingPolicyInputDto, parameters: Partial<ChargingPolicyParameters>) {
    return prisma.$transaction(async (tx) => {
      await lockPolicies(tx);
      const policy = await tx.smartChargingPolicy.findUnique({ where: { id } });
      if (!policy) return null;
      return tx.smartChargingPolicy.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          parameters: { ...(policy.parameters as object), ...parameters } as Prisma.InputJsonValue,
        },
      });
    });
  }

  activatePolicy(id: string) {
    return prisma.$transaction(async (tx) => {
      await lockPolicies(tx);
      const policy = await tx.smartChargingPolicy.findUnique({ where: { id } });
      if (!policy) return null;
      await tx.smartChargingPolicy.updateMany({ where: { isActive: true }, data: { isActive: false } });
      return tx.smartChargingPolicy.update({ where: { id }, data: { isActive: true } });
    });
  }

  deactivatePolicy(id: string, defaultId: string) {
    return prisma.$transaction(async (tx) => {
      await lockPolicies(tx);
      const policy = await tx.smartChargingPolicy.findUnique({ where: { id } });
      if (!policy) return null;
      await tx.smartChargingPolicy.update({ where: { id }, data: { isActive: false } });
      const active = await tx.smartChargingPolicy.findFirst({ where: { isActive: true } });
      if (!active) {
        const fallback = await tx.smartChargingPolicy.findUnique({ where: { id: defaultId } });
        if (!fallback) throw new Error('Default charging policy is missing; seed the database before deactivating the last policy');
        await tx.smartChargingPolicy.update({ where: { id: defaultId }, data: { isActive: true } });
      }
      return tx.smartChargingPolicy.findUniqueOrThrow({ where: { id } });
    });
  }
}

export const chargingRepository = new ChargingRepository();
export default chargingRepository;
