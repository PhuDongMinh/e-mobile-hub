import http from 'k6/http';
import exec from 'k6/execution';
import { sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { durationMs, isRecord, type SimulatorConfig } from '../config.ts';
import { failureClass, failureClasses, metricSuffix, operations } from '../performance.ts';
import {isStepped, ladderPlan, ladderTags} from '../load.ts';

export type ErrorKind = 'http' | 'network' | 'timeout' | 'contract' | 'identity';
export class ApiError extends Error {
  constructor(
    readonly kind: ErrorKind,
    readonly status: number | null = null,
    readonly code: string | null = null,
    readonly operation: string = 'unknown',
  ) {
    // Never include backend bodies, messages, request credentials or tokens.
    super('API ' + kind + ' error (' + operation + ', HTTP ' + (status ?? 0) + ').');
  }
}

/** A write may be persisted even when its response could not be used. */
export function ambiguous(error: unknown): boolean {
  return error instanceof ApiError && (['network', 'timeout'].includes(error.kind) ||
    (error.status !== null && error.status >= 500) ||
    (error.kind === 'contract' && error.status !== null && error.status >= 200 && error.status < 300));
}

const failures = new Counter('api_failures');
const technicalFailures = new Rate('api_technical_failed');
/** Requests that never left k6 because no connection was opened: a firewall or connection limit, not a slow backend. */
const connectFailures = new Counter('api_connect_failed');
const classified = Object.fromEntries(failureClasses.map((name) => [name, new Counter('api_failure_' + name)]));
const operationMetrics = Object.fromEntries(operations.map((operation) => [operation, {
  count: new Counter('api_requests_' + metricSuffix(operation)),
  latency: new Trend('api_latency_' + metricSuffix(operation), true),
}]));

export class ApiClient {
  private readonly ladder;
  constructor(private readonly config: SimulatorConfig) {
    const profile = __ENV.SIM_PROFILE;
    this.ladder = isStepped(profile) ? ladderPlan(config, profile) : [];
  }
  get timeoutMs(): number { return durationMs(this.config.requestTimeout, 'requestTimeout', 120_000); }

  request<T>(method: 'GET' | 'POST' | 'PATCH', path: string, operation: string,
    decode: (data: unknown) => T, token?: string, body?: unknown): T {
    let status: number | null = null;
    const loadTags = this.ladder.length ? ladderTags(this.ladder, Date.now() - exec.scenario.startTime) : {};
    try {
      const response = http.request(method, this.config.baseUrl + path,
        body === undefined ? null : JSON.stringify(body), {
          headers: {
            Accept: 'application/json',
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
            ...(token ? { Authorization: 'Bearer ' + token } : {}),
          },
          timeout: durationMs(this.config.requestTimeout, 'requestTimeout', 120_000),
          redirects: 0,
          responseType: 'text',
          tags: { name: operation, operation,
            ...loadTags },
        });
      status = response.status;
      operationMetrics[operation]?.count.add(1);
      operationMetrics[operation]?.latency.add(response.timings.duration);
      if (status === 0 && response.timings.duration === 0) connectFailures.add(1);
      if (status === 0) throw new ApiError(response.error_code === 1050 ? 'timeout' : 'network', 0);
      let value: unknown;
      try { value = response.json(); } catch {
        throw new ApiError(status >= 200 && status < 300 ? 'contract' : 'http', status);
      }
      if (status < 200 || status >= 300 || !isRecord(value) || value.success !== true) {
        const code = isRecord(value) && typeof value.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(value.code)
          ? value.code : null;
        throw new ApiError(status >= 200 && status < 300 ? 'contract' : 'http', status, code);
      }
      const result = decode(value.data);
      technicalFailures.add(false, loadTags);
      return result;
    } catch (error) {
      const safe = error instanceof ApiError
        ? new ApiError(error.kind, error.status ?? status, error.code, operation)
        : new ApiError('contract', status, null, operation);
      failures.add(1, { operation, kind: safe.kind });
      classified[failureClass(safe.kind, safe.status)]!.add(1);
      // Known business rejections are classified by journeys. Unknown ones still fail students_failed.
      technicalFailures.add(safe.kind !== 'http' || safe.status === 401 || safe.status === 403 ||
        safe.status === 429 || (safe.status !== null && safe.status >= 500), loadTags);
      throw safe;
    }
  }

  /** Only GETs may be retried automatically; login/other writes never are. */
  read<T>(path: string, operation: string, decode: (data: unknown) => T, token: string): T {
    for (let attempt = 0; ; attempt += 1) {
      try { return this.request('GET', path, operation, decode, token); } catch (error) {
        const transient = error instanceof ApiError &&
          (['network', 'timeout'].includes(error.kind) || error.status === 429 ||
            (error.status !== null && error.status >= 500 && error.status <= 599));
        if (!transient || attempt >= this.config.readRetries) throw error;
        sleep(0.1 * 2 ** attempt);
      }
    }
  }
}
