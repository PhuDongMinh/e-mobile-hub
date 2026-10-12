const number = (env, name, fallback) => {
  const raw = env[name];
  if (raw == null || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} phải là số, đang là "${raw}"`);
  return value;
};

export function loadConfig(env = process.env) {
  return {
    port: number(env, "PORT", 7071),
    tickSeconds: number(env, "TICK_SECONDS", 5),
    minutesPerTick: number(env, "SIM_MINUTES_PER_TICK", 5),
    printTable: env.PRINT_TABLE !== "false",
    fakeAzure: { url: env.FAKE_AZURE_URL || null, token: env.FAKE_AZURE_TOKEN || null },
    eventHub: { connectionString: env.EVENTHUB_CONNECTION_STRING || null, name: env.EVENTHUB_NAME || null },
    azureCooldownSeconds: number(env, "AZURE_COOLDOWN_SECONDS", 60),
    world: {
      seed: number(env, "SEED", 2026),
      hubCount: number(env, "HUB_COUNT", 3),
      slotsPerHub: number(env, "SLOTS_PER_HUB", 6),
      chargingPointsPerHub: number(env, "CHARGING_POINTS_PER_HUB", 1),
      connectorsPerPoint: number(env, "CONNECTORS_PER_POINT", 2),
      vehiclesPerHub: number(env, "VEHICLES_PER_HUB", 3),
    },
  };
}
