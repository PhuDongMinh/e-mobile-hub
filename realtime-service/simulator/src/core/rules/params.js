export const RULES = {
  chargingPoint: {
    failChance: 0.01,
    repairChance: 0.1,
    offlineChance: 0.005,
    reconnectChance: 0.05,
  },
  connector: {
    failChance: 0.02,
    repairChance: 0.2,
    plugInChance: 0.05,
    startChance: 0.5,
    finishChance: 0.1,
  },
  vehicle: {
    lowBatteryPercent: 20,
    chargeUntilPercent: 90,
    failChance: 0.003,
    repairChance: 0.05,
    relocateChance: 0.01,
    relocateSpeedKmh: 30,
    startTripChance: 0.1,
    endTripChance: 0.2,
    minSpeedKmh: 10,
    maxSpeedKmh: 25,
    wanderDegrees: 0.004,
  },
  parking: {
    privateToggleChance: 0.1,
    failChance: 0.005,
    repairChance: 0.1,
  },
};
