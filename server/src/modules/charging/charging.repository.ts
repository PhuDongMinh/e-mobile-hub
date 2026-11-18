import state from '../../state/memory/state.js';
import { SmartChargingPolicy } from './charging.model.js';
import { IChargingPolicyRepository } from './repository/charging-policy.repo.js';

export class ChargingRepository implements IChargingPolicyRepository {
  async findAllPolicies(): Promise<SmartChargingPolicy[]> {
    return state.smartChargingPolicies;
  }

  async findPolicyById(id: string): Promise<SmartChargingPolicy | null> {
    return state.smartChargingPolicies.find((p) => p.id === id) ?? null;
  }

  async createPolicy(policy: SmartChargingPolicy): Promise<SmartChargingPolicy> {
    state.smartChargingPolicies.push(policy);
    return policy;
  }

  async updatePolicy(
    id: string,
    changes: Partial<SmartChargingPolicy>
  ): Promise<SmartChargingPolicy | null> {
    const policy = await this.findPolicyById(id);
    if (!policy) return null;
    Object.assign(policy, changes, { updatedAt: new Date() });
    return policy;
  }

  async activatePolicy(id: string): Promise<SmartChargingPolicy | null> {
    const target = await this.findPolicyById(id);
    if (!target) return null;
    for (const p of state.smartChargingPolicies) {
      if (p.id !== id && p.isActive) {
        p.isActive = false;
        p.updatedAt = new Date();
      }
    }
    target.isActive = true;
    target.updatedAt = new Date();
    return target;
  }

  async deactivatePolicy(
    id: string,
    fallbackDefaultId: string
  ): Promise<SmartChargingPolicy | null> {
    const target = await this.findPolicyById(id);
    if (!target) return null;
    target.isActive = false;
    target.updatedAt = new Date();
    if (!state.smartChargingPolicies.some((p) => p.isActive)) {
      const def = await this.findPolicyById(fallbackDefaultId);
      if (def) {
        def.isActive = true;
        def.updatedAt = new Date();
      }
    }
    return target;
  }
}

export const chargingRepository = new ChargingRepository();
export default chargingRepository;
