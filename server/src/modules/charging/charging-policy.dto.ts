import {
  ChargingPolicyPriority,
  SmartChargingPolicyStatus,
} from '@e-mobile-hub/shared/domain/enum';

export type ChargingPriority = ChargingPolicyPriority | `${ChargingPolicyPriority}`;

export interface ChargingPolicyParameters {
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  days: string[]; // Mon..Sun
  priority: ChargingPriority;
  minimumVehicleBatteryPercent: number;
}

export interface ChargingPolicyListItemDto extends ChargingPolicyParameters {
  id: string;
  hubId: string | null;
  name: string;
  priorityRank: number | null;
  isActive: boolean;
  status: SmartChargingPolicyStatus;
  isDefault: boolean;
  updatedAt: string;
}

export interface ChargingPolicyDetailDto extends ChargingPolicyParameters {
  id: string;
  hubId: string | null;
  name: string;
  priorityRank: number | null;
  isActive: boolean;
  status: SmartChargingPolicyStatus;
  isDefault: boolean;
  updatedAt?: string;
}

export type ChargingPolicyInputDto = Partial<
  ChargingPolicyParameters & {
    name: string;
    hubId?: string | null;
    priorityRank?: number | null;
  }
>;

export interface ChargingPolicyStatusDto {
  id: string;
  priorityRank?: number | null | undefined;
  isActive: boolean;
  status: SmartChargingPolicyStatus;
}
