export type ChargingPriority = 'fifo' | 'battery_first' | 'departure_first';

export interface ChargingPolicyParameters {
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  days: string[]; // Mon..Sun
  priority: ChargingPriority;
  minimumVehicleBatteryPercent: number;
  maximumConcurrentSessions: number;
}

export interface ChargingPolicyListItemDto {
  id: string;
  name: string;
  isActive: boolean;
  startTime: string;
  endTime: string;
}

export interface ChargingPolicyDetailDto extends ChargingPolicyParameters {
  id: string;
  name: string;
  isActive: boolean;
}

export type ChargingPolicyInputDto = Partial<ChargingPolicyParameters & { name: string }>;

export interface ChargingPolicyStatusDto {
  id: string;
  isActive: boolean;
}
