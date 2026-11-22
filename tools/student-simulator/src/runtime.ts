import exec from 'k6/execution';
import { SharedArray } from 'k6/data';
import type { Options } from 'k6/options';
import { parseManifest, type Account } from './accounts.ts';
import { durationMs, parseConfig, type SimulatorConfig } from './config.ts';
import { loadOptions } from './load.ts';

function localFile(path: string, relativeTo: string): string {
  const normalized = path.replaceAll('\\', '/');
  if (/^(?:file:\/\/\/|\/|[A-Za-z]:\/)/.test(normalized)) return normalized;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(normalized)) throw new Error('Only local config/manifest files are supported.');
  return relativeTo.slice(0, relativeTo.lastIndexOf('/') + 1) + normalized;
}
function readJson(path: string, hint: string): unknown {
  try {
    let nativePath = path.startsWith('file://') ? decodeURIComponent(path.slice(7)) : path;
    if (/^\/[A-Za-z]:\//.test(nativePath)) nativePath = nativePath.slice(1);
    return JSON.parse(open(nativePath));
  } catch { throw new Error(hint); }
}
export function loadRuntime(entrypoint: string, defaultConfig: string) {
  if (__ENV.SIM_PROFILE && !entrypoint.endsWith('/mixed.ts')) {
    throw new Error('SIM_PROFILE is supported by students:load/mixed only.');
  }
  const configPath = localFile(__ENV.SIM_CONFIG ?? defaultConfig, entrypoint);
  const config = parseConfig(readJson(configPath, 'Cannot read simulator config JSON.'), __ENV);
  const accounts = new SharedArray<Account>('student-accounts', () => parseManifest(readJson(
    localFile(config.accountsFile, configPath), 'Cannot read account manifest JSON. Run npm run students:prepare.')));
  if (config.accountOffset + config.students > accounts.length) {
    throw new Error('Requested students/accountOffset exceed the available account pool (' + accounts.length + ').');
  }
  if (!__ENV.STUDENT_SIMULATOR_PASSWORD?.trim()) {
    throw new Error('Set STUDENT_SIMULATOR_PASSWORD in the shell environment; k6 does not load .env automatically.');
  }
  return { config, accounts };
}
export function workload(config: SimulatorConfig): Options {
  const load = __ENV.SIM_PROFILE ? loadOptions(config, __ENV.SIM_PROFILE) : {};
  return {
    scenarios: { students: { executor: 'per-vu-iterations', vus: config.students, iterations: 1,
      maxDuration: config.maxDuration, gracefulStop: config.gracefulStop } },
    systemTags: ['status', 'method', 'name', 'scenario', 'check', 'expected_response', 'error_code'],
    summaryTrendStats: ['min', 'avg', 'med', 'p(95)', 'p(99)', 'max'], maxRedirects: 0, throw: false,
    ...load,
  };
}
export function assertWorkload(config: SimulatorConfig): void {
  const effective = exec.test.options;
  const scenarios = effective.scenarios ?? {};
  const scenario = scenarios.students;
  if (__ENV.SIM_PROFILE) {
    const expected = loadOptions(config, __ENV.SIM_PROFILE).scenarios?.students;
    if (!scenario || Object.keys(scenarios).length !== 1 || !expected || Object.entries(expected).some(([key, value]) => {
      const actual = (scenario as unknown as Record<string, unknown>)[key];
      if (typeof value === 'string' && /^(duration|gracefulStop|gracefulRampDown|timeUnit)$/.test(key)) {
        return durationMs(actual, key, 86400000, true) !== durationMs(value, key, 86400000, true);
      }
      if (key === 'stages') {
        const expectedStages = value as {duration: string; target: number}[];
        if (!Array.isArray(actual) || actual.length !== expectedStages.length) return true;
        return expectedStages.some((stage, index) => stage.target !== actual[index]?.target ||
          durationMs(stage.duration, 'stage', 86400000) !== durationMs(actual[index]?.duration, 'stage', 86400000));
      }
      return actual !== value;
    })) throw new Error('Native options override the configured load profile.');
    if (effective.httpDebug || (effective.executionSegment && effective.executionSegment !== '0:1')) {
      throw new Error('HTTP debug and distributed segments are unsupported.');
    }
    return;
  }
  if (Object.keys(scenarios).length !== 1 || !scenario || scenario.executor !== 'per-vu-iterations' ||
    scenario.vus !== config.students || scenario.iterations !== 1 ||
    durationMs(scenario.maxDuration, 'maxDuration', 86_400_000) !== durationMs(config.maxDuration, 'maxDuration', 86_400_000) ||
    durationMs(scenario.gracefulStop, 'gracefulStop', 120_000, true) !== durationMs(config.gracefulStop, 'gracefulStop', 120_000, true) ||
    (effective.executionSegment && effective.executionSegment !== '0:1')) {
    throw new Error('Use SIM_* options; native workload overrides/distributed segments are not supported.');
  }
  if (effective.httpDebug) throw new Error('HTTP debug may expose credentials; disable it for student runs.');
}
