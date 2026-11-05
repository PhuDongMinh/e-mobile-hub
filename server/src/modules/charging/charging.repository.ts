import state from '../../state/memory/state.js';
import { SmartChargingPolicy } from '../bookings/reservations/reservation.model.js';

export class ChargingRepository {
  findAllPolicies(): SmartChargingPolicy[] {
    return state.smartChargingPolicies;
  }

  findPolicyById(id: string): SmartChargingPolicy | null {
    return state.smartChargingPolicies.find((p) => p.id === id) ?? null;
  }

  createPolicy(policy: SmartChargingPolicy): SmartChargingPolicy {
    state.smartChargingPolicies.push(policy);
    return policy;
  }

  updatePolicy(id: string, changes: Partial<SmartChargingPolicy>): SmartChargingPolicy | null {
    const policy = this.findPolicyById(id);
    if (!policy) return null;
    Object.assign(policy, changes, { updatedAt: new Date() });
    return policy;
  }
}

export const chargingRepository = new ChargingRepository();
export default chargingRepository;
