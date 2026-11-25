import { SmartChargingPolicy } from '../charging.model.js';

export interface PolicyRankMutation {
  id: string;
  changes: Partial<SmartChargingPolicy>;
}

export interface IChargingPolicyRepository {
  findAllPolicies(): Promise<SmartChargingPolicy[]>;
  findActivePolicies(): Promise<SmartChargingPolicy[]>;
  findPolicyById(id: string): Promise<SmartChargingPolicy | null>;
  findHubById?(hubId: string): Promise<{ id: string } | null>;
  createPolicy(policy: SmartChargingPolicy): Promise<SmartChargingPolicy>;
  updatePolicy(
    id: string,
    changes: Partial<SmartChargingPolicy>
  ): Promise<SmartChargingPolicy | null>;
  setPolicyActive(id: string, isActive: boolean): Promise<SmartChargingPolicy | null>;
  deletePolicy(id: string): Promise<boolean>;
  applyRankMutationsTx?(mutations: PolicyRankMutation[], deleteId?: string): Promise<void>;
}
