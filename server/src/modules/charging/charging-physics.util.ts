import { VehicleCategory } from '@e-mobile-hub/shared/domain/enum';
export {
  ccCvAcceptanceFactor,
  estimateBatterySocProgress,
  type BatteryProgressInput,
  type BatteryProgressResult,
} from '@e-mobile-hub/shared/charging/physics';

export const FORCE_FLEET_WEIGHT = 2.0;
export const MY_EV_WEIGHT = 1.6;
export const BELOW_THRESHOLD_FLEET_WEIGHT = 1.4;
export const NORMAL_FLEET_WEIGHT = 1.0;

export const DEFAULT_BATTERY_CAPACITY_KWH: Record<string, number> = {
  [VehicleCategory.E_BIKE]: 0.5,
  [VehicleCategory.E_MOPED]: 2.0,
  [VehicleCategory.E_MOTORCYCLE]: 3.9,
};

export const DEFAULT_MAX_CHARGING_POWER_KW: Record<string, number> = {
  [VehicleCategory.E_BIKE]: 0.5,
  [VehicleCategory.E_MOPED]: 1.5,
  [VehicleCategory.E_MOTORCYCLE]: 3.5,
};

export interface HubPowerSessionInput {
  reservationId: string;
  source: string;
  vehicleCategory?: VehicleCategory | string | null | undefined;
  chargerMaxPowerKw: number;
  vehicleMaxChargingPowerKw?: number | null | undefined;
  isForced?: boolean | undefined;
  isBelowThreshold?: boolean | undefined;
  priorityScore?: number | null | undefined;
}

export interface PowerAllocationEntry {
  reservationId: string;
  allocatedPowerKw: number;
  hardwareCapKw: number;
  safeFloorKw: number;
  weight: number;
  isThrottled: boolean;
  isPriorityHold: boolean;
}

export interface HubPowerAllocationResult {
  maxHubPowerKw: number;
  totalRequestedPowerKw: number;
  totalAllocatedPowerKw: number;
  isPowerSharingActive: boolean;
  allocations: Map<string, PowerAllocationEntry>;
}

function roundKw(value: number): number {
  return Math.round(value * 100) / 100;
}

export function resolveVehicleMaxChargingPowerKw(
  category?: VehicleCategory | string | null,
  explicitMaxPowerKw?: number | null
): number | null {
  if (explicitMaxPowerKw != null && Number.isFinite(explicitMaxPowerKw) && explicitMaxPowerKw > 0) {
    return explicitMaxPowerKw;
  }
  if (category && DEFAULT_MAX_CHARGING_POWER_KW[category] !== undefined) {
    return DEFAULT_MAX_CHARGING_POWER_KW[category]!;
  }
  return null;
}

export function resolveBatteryCapacityKwh(
  category?: VehicleCategory | string | null,
  explicitCapacityKwh?: number | null
): number {
  if (explicitCapacityKwh != null && Number.isFinite(explicitCapacityKwh) && explicitCapacityKwh > 0) {
    return explicitCapacityKwh;
  }
  if (category && DEFAULT_BATTERY_CAPACITY_KWH[category] !== undefined) {
    return DEFAULT_BATTERY_CAPACITY_KWH[category]!;
  }
  return 3.9;
}

export function resolveHardwareCapKw(
  chargerMaxPowerKw: number,
  vehicleMaxChargingPowerKw?: number | null
): number {
  const chargerCap = Number.isFinite(chargerMaxPowerKw) && chargerMaxPowerKw > 0 ? chargerMaxPowerKw : 7.0;
  if (
    vehicleMaxChargingPowerKw != null &&
    Number.isFinite(vehicleMaxChargingPowerKw) &&
    vehicleMaxChargingPowerKw > 0
  ) {
    return roundKw(Math.min(chargerCap, vehicleMaxChargingPowerKw));
  }
  return roundKw(chargerCap);
}

/**
 * OCPP-aligned safe minimum operating power for onboard chargers (OBC):
 * - 40% rated OBC floor for modulated chargers (e.g. 1.40 kW on 3.5 kW E_MOTORCYCLE, 0.60 kW on 1.5 kW E_MOPED)
 * - E_BIKE adapters (<= 0.50 kW) run fixed On/Off (0.50 kW or Priority Hold 0 kW) to prevent relay chattering.
 */
export function resolveSafeObcFloorKw(
  hardwareCapKw: number,
  vehicleCategory?: VehicleCategory | string | null
): number {
  if (hardwareCapKw <= 0) return 0;
  if (vehicleCategory === VehicleCategory.E_BIKE || hardwareCapKw <= 0.5) {
    return hardwareCapKw;
  }
  return roundKw(Math.min(hardwareCapKw, hardwareCapKw * 0.4));
}

export function computeSessionPowerWeight(
  source: string,
  priorityScore?: number | null,
  options?: { isForced?: boolean | undefined; isBelowThreshold?: boolean | undefined }
): number {
  if (source === 'MY_EV') {
    return MY_EV_WEIGHT;
  }
  if (options?.isForced) {
    return FORCE_FLEET_WEIGHT;
  }
  if (options?.isBelowThreshold) {
    return BELOW_THRESHOLD_FLEET_WEIGHT;
  }
  if (options?.isForced === false && options?.isBelowThreshold === false) {
    return NORMAL_FLEET_WEIGHT;
  }
  const safeScore = Number.isFinite(Number(priorityScore)) ? Math.max(0, Number(priorityScore)) : 0;
  if (safeScore >= 70) return FORCE_FLEET_WEIGHT;
  if (safeScore >= 35) return BELOW_THRESHOLD_FLEET_WEIGHT;
  return NORMAL_FLEET_WEIGHT;
}

/**
 * Constrained Weighted Water-Filling power allocator for a Hub's electrical ceiling (`maxHubPowerKw`).
 * Enforces OCPP safe OBC minimums and drops lowest-weight sessions to Priority Hold (0 kW) if total
 * safe minimums still exceed `maxHubPowerKw`.
 */
export function allocateHubChargingPower(
  hubMaxPowerKw: number,
  sessions: HubPowerSessionInput[]
): HubPowerAllocationResult {
  const safeHubCeiling = Number.isFinite(hubMaxPowerKw) && hubMaxPowerKw > 0 ? roundKw(hubMaxPowerKw) : 40.0;
  const allocations = new Map<string, PowerAllocationEntry>();

  if (sessions.length === 0) {
    return {
      maxHubPowerKw: safeHubCeiling,
      totalRequestedPowerKw: 0,
      totalAllocatedPowerKw: 0,
      isPowerSharingActive: false,
      allocations,
    };
  }

  interface WorkingSession {
    reservationId: string;
    hardwareCapKw: number;
    safeFloorKw: number;
    weight: number;
    allocatedKw: number;
    held: boolean;
  }

  const working: WorkingSession[] = sessions.map((s) => {
    const vehicleCap = resolveVehicleMaxChargingPowerKw(
      s.vehicleCategory,
      s.vehicleMaxChargingPowerKw
    );
    const hardwareCapKw = resolveHardwareCapKw(s.chargerMaxPowerKw, vehicleCap);
    const safeFloorKw = resolveSafeObcFloorKw(hardwareCapKw, s.vehicleCategory);
    const weight = computeSessionPowerWeight(s.source, s.priorityScore, {
      isForced: s.isForced,
      isBelowThreshold: s.isBelowThreshold,
    });
    return {
      reservationId: s.reservationId,
      hardwareCapKw,
      safeFloorKw,
      weight,
      allocatedKw: hardwareCapKw,
      held: false,
    };
  });

  const totalRequestedPowerKw = roundKw(
    working.reduce((sum, item) => sum + item.hardwareCapKw, 0)
  );

  if (totalRequestedPowerKw <= safeHubCeiling) {
    for (const item of working) {
      allocations.set(item.reservationId, {
        reservationId: item.reservationId,
        allocatedPowerKw: item.hardwareCapKw,
        hardwareCapKw: item.hardwareCapKw,
        safeFloorKw: item.safeFloorKw,
        weight: item.weight,
        isThrottled: false,
        isPriorityHold: false,
      });
    }
    return {
      maxHubPowerKw: safeHubCeiling,
      totalRequestedPowerKw,
      totalAllocatedPowerKw: totalRequestedPowerKw,
      isPowerSharingActive: false,
      allocations,
    };
  }

  // Sort ascending by (weight ASC, safeFloor DESC) so lowest-priority sessions enter Priority Hold first if needed
  const holdOrder = [...working].sort((a, b) => {
    if (a.weight !== b.weight) return a.weight - b.weight;
    return b.safeFloorKw - a.safeFloorKw;
  });

  let activePool = [...working];
  let sumFloor = activePool.reduce((sum, item) => sum + item.safeFloorKw, 0);

  for (const candidate of holdOrder) {
    if (sumFloor <= safeHubCeiling + 1e-6) break;
    candidate.held = true;
    candidate.allocatedKw = 0;
    sumFloor -= candidate.safeFloorKw;
    activePool = activePool.filter((w) => !w.held);
  }

  // Initialize active pool at their OCPP safe OBC floor and distribute remainder via Weighted Water-Filling
  for (const item of activePool) {
    item.allocatedKw = item.safeFloorKw;
  }

  let remainingKw = Math.max(0, safeHubCeiling - sumFloor);
  let unsaturated = activePool.filter((w) => w.allocatedKw < w.hardwareCapKw - 1e-6);

  while (remainingKw > 1e-6 && unsaturated.length > 0) {
    const totalWeight = unsaturated.reduce((sum, w) => sum + w.weight, 0);
    if (totalWeight <= 0) break;

    let hitAnyCeiling = false;
    let consumedThisRound = 0;

    for (const item of unsaturated) {
      const share = remainingKw * (item.weight / totalWeight);
      const headroom = item.hardwareCapKw - item.allocatedKw;
      if (share >= headroom - 1e-9) {
        item.allocatedKw = item.hardwareCapKw;
        consumedThisRound += headroom;
        hitAnyCeiling = true;
      }
    }

    if (hitAnyCeiling) {
      remainingKw = Math.max(0, remainingKw - consumedThisRound);
      unsaturated = unsaturated.filter((w) => w.allocatedKw < w.hardwareCapKw - 1e-6);
      continue;
    }

    for (const item of unsaturated) {
      item.allocatedKw += remainingKw * (item.weight / totalWeight);
    }
    remainingKw = 0;
  }

  // Round to 0.01 kW and eliminate rounding overshoot against safeHubCeiling
  for (const item of activePool) {
    item.allocatedKw = roundKw(Math.min(item.hardwareCapKw, Math.max(item.safeFloorKw, item.allocatedKw)));
  }

  let totalAllocated = roundKw(activePool.reduce((sum, w) => sum + w.allocatedKw, 0));
  if (totalAllocated > safeHubCeiling) {
    const trimOrder = [...activePool].sort((a, b) => a.weight - b.weight);
    for (const item of trimOrder) {
      if (totalAllocated <= safeHubCeiling) break;
      const slack = roundKw(item.allocatedKw - item.safeFloorKw);
      if (slack <= 0) continue;
      const trim = roundKw(Math.min(slack, totalAllocated - safeHubCeiling));
      item.allocatedKw = roundKw(item.allocatedKw - trim);
      totalAllocated = roundKw(totalAllocated - trim);
    }
  }

  for (const item of working) {
    allocations.set(item.reservationId, {
      reservationId: item.reservationId,
      allocatedPowerKw: item.allocatedKw,
      hardwareCapKw: item.hardwareCapKw,
      safeFloorKw: item.safeFloorKw,
      weight: item.weight,
      isThrottled: item.held || item.allocatedKw < item.hardwareCapKw - 0.01,
      isPriorityHold: item.held,
    });
  }

  return {
    maxHubPowerKw: safeHubCeiling,
    totalRequestedPowerKw,
    totalAllocatedPowerKw: totalAllocated,
    isPowerSharingActive: true,
    allocations,
  };
}
