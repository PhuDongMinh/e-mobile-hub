import crypto from 'crypto';
import { SimulationScenarioStatus } from '@e-mobile-hub/shared/domain/enum';
import prisma from '../../core/database/prisma.js';
import { Prisma } from '../../generated/prisma/index.js';
import state from '../../state/memory/state.js';

function toSimulationModel(row) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    createdBy: row.createdBy,
    baselineTimestamp: row.baselineTimestamp,
    status: row.status,
    parameters: row.parameters ?? {},
    results: row.results ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class SimulationPrismaRepository {
  offlineUntil = 0;

  async findAll() {
    if (Date.now() < this.offlineUntil) {
      return state.simulationScenarios ?? [];
    }
    try {
      const rows = await prisma.simulationScenario.findMany({
        orderBy: { createdAt: 'desc' },
      });
      return rows.map(toSimulationModel);
    } catch {
      this.offlineUntil = Date.now() + 5000;
      return state.simulationScenarios ?? [];
    }
  }

  async findByIdOrCode(idOrCode) {
    const trimmed = String(idOrCode ?? '').trim();
    if (Date.now() < this.offlineUntil) {
      return (
        (state.simulationScenarios ?? []).find(
          (s) => s.id === trimmed || s.code === trimmed
        ) ?? null
      );
    }
    try {
      const row = await prisma.simulationScenario.findFirst({
        where: {
          OR: [
            { id: trimmed },
            { code: { equals: trimmed, mode: 'insensitive' } },
          ],
        },
      });
      return row ? toSimulationModel(row) : null;
    } catch {
      this.offlineUntil = Date.now() + 5000;
      return (
        (state.simulationScenarios ?? []).find(
          (s) => s.id === trimmed || s.code === trimmed
        ) ?? null
      );
    }
  }

  async create(data) {
    const now = new Date();
    const record = {
      id: data.id || crypto.randomUUID(),
      code: data.code || `SIM-${now.getUTCFullYear()}-${String(Date.now()).slice(-4)}`,
      name: data.name || 'What-if simulation',
      createdBy: data.createdBy || 'user-system-operator-1',
      baselineTimestamp: data.baselineTimestamp ? new Date(data.baselineTimestamp) : now,
      status: data.status || SimulationScenarioStatus.COMPLETED,
      parameters: data.parameters ?? {},
      results: data.results ?? null,
      createdAt: now,
      updatedAt: now,
    };

    if (Date.now() < this.offlineUntil) {
      state.simulationScenarios ??= [];
      state.simulationScenarios.unshift(record);
      return record;
    }

    try {
      const row = await prisma.simulationScenario.create({
        data: {
          id: record.id,
          code: record.code,
          name: record.name,
          createdBy: record.createdBy,
          baselineTimestamp: record.baselineTimestamp,
          status: record.status,
          parameters: record.parameters,
          results: record.results !== null ? record.results : Prisma.DbNull,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        },
      });
      return toSimulationModel(row);
    } catch {
      this.offlineUntil = Date.now() + 5000;
      state.simulationScenarios ??= [];
      state.simulationScenarios.unshift(record);
      return record;
    }
  }

  async update(idOrCode, data) {
    const existing = await this.findByIdOrCode(idOrCode);
    if (!existing) return null;

    try {
      const row = await prisma.simulationScenario.update({
        where: { id: existing.id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.parameters !== undefined ? { parameters: data.parameters } : {}),
          ...(data.results !== undefined
            ? { results: data.results !== null ? data.results : Prisma.DbNull }
            : {}),
          updatedAt: new Date(),
        },
      });
      return toSimulationModel(row);
    } catch {
      Object.assign(existing, data, { updatedAt: new Date() });
      return existing;
    }
  }
}

export const simulationRepository = new SimulationPrismaRepository();
export function getSimulationRepositoryData() {
  return state.simulationScenarios ?? [];
}
export default simulationRepository;
