/**
 * Shared EV Charging Physics Utilities (CC-CV Taper + Piecewise Energy Integration).
 * Reused across Server (ChargingService) and Client (UI-15 live interpolation).
 */

export function ccCvAcceptanceFactor(socPercent: number): number {
  if (socPercent <= 80) return 1.0;
  if (socPercent >= 100) return 0.35;
  return Math.max(0.35, 1.0 - ((socPercent - 80) / 20) * 0.65);
}

export interface BatteryProgressInput {
  elapsedMs: number;
  allocatedPowerKw: number;
  startingTotalEnergyKwh: number;
  batteryStartSoc: number;
  targetBatterySoc: number;
  batteryCapacityKwh: number;
  speedMultiplier: number;
}

export interface BatteryProgressResult {
  deltaEnergyKwh: number;
  nextTotalEnergyKwh: number;
  nextSocPercent: number;
  reachedTarget: boolean;
}

/**
 * Integrates energy transferred (kWh) and SoC % over an elapsed time segment [checkpoint, now]
 * using the current `allocatedPowerKw`, battery capacity, CC-CV taper above 80%, and speed multiplier.
 */
export function estimateBatterySocProgress(
  input: BatteryProgressInput
): BatteryProgressResult {
  const safeCapacity =
    Number.isFinite(input.batteryCapacityKwh) && input.batteryCapacityKwh > 0
      ? input.batteryCapacityKwh
      : 3.9;
  const safePower = Math.max(0, Number.isFinite(input.allocatedPowerKw) ? input.allocatedPowerKw : 0);
  const safeSpeed = Math.max(0.1, Number.isFinite(input.speedMultiplier) ? input.speedMultiplier : 1);
  const safeElapsedMs = Math.max(0, input.elapsedMs);
  const targetSoc = Math.max(0, Math.min(100, input.targetBatterySoc));
  const startSoc = Math.max(0, Math.min(100, input.batteryStartSoc));

  let totalEnergy = Math.max(0, input.startingTotalEnergyKwh);
  const currentContinuousSoc = () =>
    Math.min(targetSoc, startSoc + (totalEnergy / safeCapacity) * 100);

  if (safeElapsedMs === 0 || safePower === 0 || currentContinuousSoc() >= targetSoc) {
    const roundedSoc = Math.min(targetSoc, Math.round(currentContinuousSoc()));
    return {
      deltaEnergyKwh: 0,
      nextTotalEnergyKwh: Number(totalEnergy.toFixed(4)),
      nextSocPercent: roundedSoc,
      reachedTarget: roundedSoc >= targetSoc,
    };
  }

  const stepMs = 10_000;
  let remainingMs = safeElapsedMs;
  let deltaEnergy = 0;

  while (remainingMs > 0) {
    const sliceMs = Math.min(stepMs, remainingMs);
    remainingMs -= sliceMs;
    const socNow = currentContinuousSoc();
    if (socNow >= targetSoc) break;

    const effectiveHours = (sliceMs / 3_600_000) * safeSpeed;
    const taper = ccCvAcceptanceFactor(socNow);
    const maxNeededKwh = Math.max(0, ((targetSoc - socNow) / 100) * safeCapacity);
    const stepEnergy = Math.min(maxNeededKwh, safePower * taper * effectiveHours);

    totalEnergy += stepEnergy;
    deltaEnergy += stepEnergy;
  }

  const nextSocPercent = Math.min(targetSoc, Math.round(currentContinuousSoc()));
  return {
    deltaEnergyKwh: Number(deltaEnergy.toFixed(4)),
    nextTotalEnergyKwh: Number(totalEnergy.toFixed(4)),
    nextSocPercent,
    reachedTarget: nextSocPercent >= targetSoc,
  };
}
