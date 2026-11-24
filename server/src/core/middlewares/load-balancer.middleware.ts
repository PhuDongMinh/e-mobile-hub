import { Request, Response, NextFunction } from 'express';

export interface LoadBalancerMetricsDto {
  workerId: string;
  pid: number;
  uptimeSeconds: number;
  memory: {
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    externalMb: number;
  };
  traffic: {
    totalRequestsHandled: number;
    activeConcurrentRequests: number;
    peakConcurrentRequests: number;
    coalescedRequestsSaved: number;
    requestsPerSecond: number;
    avgLatencyMs: number;
    requestsPerMbRam: number;
    rpsPerMbRam: number;
  };
  timestamp: string;
}

const WORKER_ID = process.env.WORKER_ID || `worker-1`;
const STARTED_AT = Date.now();
const WINDOW_MS = 10_000;

let totalRequestsHandled = 0;
let activeConcurrentRequests = 0;
let peakConcurrentRequests = 0;
let coalescedRequestsSaved = 0;
let totalLatencyMs = 0;
const recentRequestTimestamps: number[] = [];

function pruneSlidingWindow(now: number): void {
  const cutoff = now - WINDOW_MS;
  while (
    recentRequestTimestamps.length > 0 &&
    recentRequestTimestamps[0]! < cutoff
  ) {
    recentRequestTimestamps.shift();
  }
}

export function getLoadBalancerMetrics(): LoadBalancerMetricsDto {
  const now = Date.now();
  pruneSlidingWindow(now);

  const mem = process.memoryUsage();
  const rssMb = Number((mem.rss / (1024 * 1024)).toFixed(2));
  const heapUsedMb = Math.max(
    0.1,
    Number((mem.heapUsed / (1024 * 1024)).toFixed(2))
  );
  const heapTotalMb = Number((mem.heapTotal / (1024 * 1024)).toFixed(2));
  const externalMb = Number((mem.external / (1024 * 1024)).toFixed(2));

  const elapsedWindowSec = Math.min(
    WINDOW_MS / 1000,
    Math.max(1, (now - STARTED_AT) / 1000)
  );
  const requestsPerSecond = Number(
    (recentRequestTimestamps.length / elapsedWindowSec).toFixed(2)
  );
  const avgLatencyMs =
    totalRequestsHandled > 0
      ? Number((totalLatencyMs / totalRequestsHandled).toFixed(2))
      : 0;

  return {
    workerId: WORKER_ID,
    pid: process.pid,
    uptimeSeconds: Math.floor((now - STARTED_AT) / 1000),
    memory: {
      rssMb,
      heapUsedMb,
      heapTotalMb,
      externalMb,
    },
    traffic: {
      totalRequestsHandled,
      activeConcurrentRequests,
      peakConcurrentRequests,
      coalescedRequestsSaved,
      requestsPerSecond,
      avgLatencyMs,
      requestsPerMbRam: Number((totalRequestsHandled / heapUsedMb).toFixed(2)),
      rpsPerMbRam: Number((requestsPerSecond / heapUsedMb).toFixed(3)),
    },
    timestamp: new Date(now).toISOString(),
  };
}

/**
 * Tracks live worker RAM usage, concurrency, RPS, and attaches X-Worker-Id / X-Worker-Pid headers.
 */
export function loadBalancerTelemetryMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  const startHr = process.hrtime.bigint();
  const now = Date.now();

  totalRequestsHandled += 1;
  activeConcurrentRequests += 1;
  if (activeConcurrentRequests > peakConcurrentRequests) {
    peakConcurrentRequests = activeConcurrentRequests;
  }
  recentRequestTimestamps.push(now);
  pruneSlidingWindow(now);

  res.setHeader('X-Worker-Id', WORKER_ID);
  res.setHeader('X-Worker-Pid', String(process.pid));

  let finished = false;
  const onDone = () => {
    if (finished) return;
    finished = true;
    activeConcurrentRequests = Math.max(0, activeConcurrentRequests - 1);
    const durationMs = Number(process.hrtime.bigint() - startHr) / 1_000_000;
    totalLatencyMs += durationMs;
  };

  res.on('finish', onDone);
  res.on('close', onDone);

  next();
}

interface InFlightResult {
  statusCode: number;
  body: unknown;
  isJson: boolean;
}

const inFlightGets = new Map<
  string,
  Array<(result: InFlightResult | null) => void>
>();

/**
 * In-flight GET Request Coalescing (Singleflight):
 * When multiple identical GET requests (same URL + same Authorization header) arrive simultaneously
 * while the first query is still executing, subsequent callers share the same in-flight promise.
 * Once the in-flight request completes, the key is immediately removed (zero stale cache between sequential calls).
 */
export function singleflightGetMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (req.method !== 'GET') {
    next();
    return;
  }

  // Skip SSE / Swagger / docs endpoints
  if (req.path.startsWith('/api/docs')) {
    next();
    return;
  }

  const authHeader = req.headers.authorization || 'anon';
  const key = `${req.originalUrl}::${authHeader}`;

  const waitingList = inFlightGets.get(key);
  if (waitingList) {
    coalescedRequestsSaved += 1;
    res.setHeader('X-Coalesced-Request', 'true');
    waitingList.push((result) => {
      if (!result) {
        next();
        return;
      }
      res.status(result.statusCode);
      if (result.isJson) {
        res.json(result.body);
      } else {
        res.send(result.body);
      }
    });
    return;
  }

  const subscribers: Array<(result: InFlightResult | null) => void> = [];
  inFlightGets.set(key, subscribers);

  const originalJson = res.json.bind(res);
  let settled = false;

  const cleanupAndNotify = (result: InFlightResult | null) => {
    if (settled) return;
    settled = true;
    inFlightGets.delete(key);
    for (const sub of subscribers) {
      try {
        sub(result);
      } catch {
        // Ignore subscriber error
      }
    }
  };

  res.json = ((body: unknown) => {
    const statusCode = res.statusCode || 200;
    const ret = originalJson(body);
    cleanupAndNotify(
      statusCode >= 200 && statusCode < 500
        ? { statusCode, body, isJson: true }
        : null
    );
    return ret;
  }) as typeof res.json;

  res.on('close', () => cleanupAndNotify(null));
  res.on('error', () => cleanupAndNotify(null));

  next();
}
