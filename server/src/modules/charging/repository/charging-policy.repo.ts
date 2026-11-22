import { SmartChargingPolicy } from '../charging.model.js';

export interface IChargingPolicyRepository {
  findAllPolicies(): Promise<SmartChargingPolicy[]>;
  findActivePolicies(): Promise<SmartChargingPolicy[]>;
  findPolicyById(id: string): Promise<SmartChargingPolicy | null>;
  createPolicy(policy: SmartChargingPolicy): Promise<SmartChargingPolicy>;
  updatePolicy(
    id: string,
    changes: Partial<SmartChargingPolicy>
  ): Promise<SmartChargingPolicy | null>;
  activatePolicy(id: string): Promise<SmartChargingPolicy | null>;
  deactivatePolicy(
    id: string,
    fallbackDefaultId: string
  ): Promise<SmartChargingPolicy | null>;
}
