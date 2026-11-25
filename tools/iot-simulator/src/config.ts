export interface IotSimulatorConfig {
  port: number;
  fakeAzureUrl: string;
  osrmUrl: string;
  osrmMinGapMs: number;
  tickMs: number;
  speedFactor: number;
  serverUrl: string;
  clockSyncMs: number;
}

function positiveNumber(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return raw !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): IotSimulatorConfig {
  return {
    port: positiveNumber(env.PORT, 7081),
    fakeAzureUrl: trimSlash(env.FAKE_AZURE_URL || 'http://localhost:7080'),
    osrmUrl: trimSlash(env.OSRM_URL || 'https://router.project-osrm.org'),
    osrmMinGapMs: positiveNumber(env.OSRM_MIN_GAP_MS, 1000),
    tickMs: positiveNumber(env.TICK_MS, 2000),
    speedFactor: positiveNumber(env.SPEED_FACTOR, 1),
    serverUrl: trimSlash(env.SERVER_URL || 'http://localhost:4000'),
    clockSyncMs: positiveNumber(env.CLOCK_SYNC_MS, 3000),
  };
}
