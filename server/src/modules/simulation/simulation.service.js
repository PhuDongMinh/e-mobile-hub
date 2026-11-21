import { SimulationScenarioStatus } from '@e-mobile-hub/shared/domain/enum';
import { NotFoundError } from '../../core/errors/app.error.js';
import { simulationRepository as defaultRepo } from './simulation.repository.js';

export class SimulationService {
  constructor(repo = defaultRepo) {
    this.repo = repo;
  }

  async listSimulations() {
    return this.repo.findAll();
  }

  async getSimulationById(idOrCode) {
    const item = await this.repo.findByIdOrCode(idOrCode);
    if (!item) {
      throw new NotFoundError(`Simulation scenario '${idOrCode}' not found.`);
    }
    return item;
  }

  async createSimulation(payload = {}, actor = null) {
    const all = await this.repo.findAll();
    const year = new Date().getUTCFullYear();
    const code =
      payload.code ||
      `SIM-${year}-${String(all.length + 1).padStart(3, '0')}`;

    return this.repo.create({
      code,
      name: String(payload.name || 'What-if simulation').trim(),
      createdBy: actor?.id || 'user-system-operator-1',
      baselineTimestamp: payload.baselineTimestamp
        ? new Date(payload.baselineTimestamp)
        : new Date(),
      status:
        payload.status ||
        (payload.results
          ? SimulationScenarioStatus.COMPLETED
          : SimulationScenarioStatus.DRAFT),
      parameters: payload.parameters ?? {
        days: payload.days ?? 1,
        chargingPolicyId: payload.chargingPolicyId ?? 'POL-001',
        preset: payload.preset ?? 'custom',
      },
      results: payload.results ?? null,
    });
  }

  async updateSimulation(idOrCode, payload = {}) {
    const updated = await this.repo.update(idOrCode, {
      ...(payload.name !== undefined ? { name: payload.name } : {}),
      ...(payload.status !== undefined
        ? { status: payload.status }
        : payload.results !== undefined
          ? { status: SimulationScenarioStatus.COMPLETED }
          : {}),
      ...(payload.parameters !== undefined
        ? { parameters: payload.parameters }
        : {}),
      ...(payload.results !== undefined ? { results: payload.results } : {}),
    });
    if (!updated) {
      throw new NotFoundError(`Simulation scenario '${idOrCode}' not found.`);
    }
    return updated;
  }
}

export const simulationService = new SimulationService();
export function getSimulationData() {
  return simulationService.listSimulations();
}
export default simulationService;
