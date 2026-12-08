export interface SimulatorConfig {
  baseUrl: string;
  students: number;
  accountOffset: number;
  accountsFile: string;
  maxDuration: string;
  gracefulStop: string;
  requestTimeout: string;
  readRetries: number;
  maxPages: number;
  ride?: unknown;
  mixed?: unknown;
  load?: unknown;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function durationMs(value: unknown, name: string, max: number, allowZero = false): number {
  const valid = typeof value === 'string' && /^(?:\d+(?:\.\d+)?(?:ms|s|m|h))+$/.test(value);
  const units: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };
  // k6 normalizes native options, e.g. 5m becomes 5m0s.
  const result = valid ? [...value.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)]
    .reduce((sum, match) => sum + Number(match[1]) * (units[match[2]!] ?? 0), 0) : NaN;
  if (!Number.isFinite(result) || result < (allowZero ? 0 : 1) || result > max) {
    throw new Error(name + ' must be a duration with ms/s/m/h within its allowed range.');
  }
  return result;
}

const keys = ['baseUrl', 'students', 'accountOffset', 'accountsFile', 'maxDuration',
  'gracefulStop', 'requestTimeout', 'readRetries', 'maxPages', 'ride', 'mixed', 'load'] as const;
const overrides = {
  SIM_BASE_URL: 'baseUrl', SIM_STUDENTS: 'students', SIM_ACCOUNT_OFFSET: 'accountOffset',
  SIM_ACCOUNTS: 'accountsFile', SIM_MAX_DURATION: 'maxDuration',
  SIM_GRACEFUL_STOP: 'gracefulStop', SIM_REQUEST_TIMEOUT: 'requestTimeout',
  SIM_READ_RETRIES: 'readRetries', SIM_MAX_PAGES: 'maxPages',
} as const;

/** App config only; k6 --config is a different, native options file. */
export function parseConfig(raw: unknown, env: Record<string, string | undefined>): SimulatorConfig {
  if (!isRecord(raw) || Object.keys(raw).some((key) => !keys.includes(key as typeof keys[number]))) {
    throw new Error('Invalid simulator config or unknown field (legacy Node config is not supported).');
  }
  for (const name of Object.keys(env)) {
    if (name.startsWith('SIM_') && !['SIM_CONFIG', 'SIM_RUN_ID', 'SIM_GIT_COMMIT', 'SIM_ENVIRONMENT', 'SIM_PROFILE'].includes(name) &&
      !(name in overrides)) {
      throw new Error('Unknown simulator environment option: ' + name);
    }
  }
  const values = { ...raw };
  for (const [name, key] of Object.entries(overrides)) {
    if (env[name] !== undefined) {
      const input = env[name]!;
      values[key] = ['students', 'accountOffset', 'readRetries', 'maxPages'].includes(key)
        ? (/^\d+$/.test(input) ? Number(input) : NaN) : input;
    }
  }
  const integer = (name: string, min: number, max: number): number => {
    const value = values[name];
    if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) {
      throw new Error(name + ' must be an integer from ' + min + ' to ' + max + '.');
    }
    return value as number;
  };
  const string = (name: string): string => {
    const value = values[name];
    if (typeof value !== 'string' || !value.trim() || value !== value.trim()) {
      throw new Error(name + ' must be a non-empty string without surrounding whitespace.');
    }
    return value;
  };
  const baseUrl = string('baseUrl').replace(/\/$/, '');
  // Local deployment URL, no credentials, query or fragment.
  if (!/^https?:\/\/(?:\[[a-fA-F0-9:]+\]|[a-zA-Z0-9.-]+)(?::\d{1,5})?(?:\/[a-zA-Z0-9_~./%-]*)?$/.test(baseUrl)) {
    throw new Error('baseUrl must be an HTTP(S) URL without credentials, query or fragment.');
  }
  const maxDuration = string('maxDuration');
  const gracefulStop = string('gracefulStop');
  const requestTimeout = string('requestTimeout');
  if (durationMs(maxDuration, 'maxDuration', 86_400_000) < 1000) {
    throw new Error('maxDuration must be at least 1s for the k6 executor.');
  }
  durationMs(gracefulStop, 'gracefulStop', 120_000, true);
  durationMs(requestTimeout, 'requestTimeout', 120_000);
  return {
    baseUrl, students: integer('students', 1, 10000), accountOffset: integer('accountOffset', 0, 9999),
    accountsFile: string('accountsFile'), maxDuration, gracefulStop, requestTimeout,
    readRetries: integer('readRetries', 0, 2), maxPages: integer('maxPages', 1, 1000),
    ...(values.ride === undefined ? {} : { ride: values.ride }),
    ...(values.mixed === undefined ? {} : { mixed: values.mixed }),
    ...(values.load === undefined ? {} : { load: values.load }),
  };
}
