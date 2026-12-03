import 'dotenv/config';
import cluster from 'node:cluster';
import os from 'node:os';
import { setupPrimary } from '@socket.io/cluster-adapter';
import { setupPeerRelay } from './core/cluster/peer-bus.js';

const DEFAULT_WORKERS = Math.max(2, Math.min(os.cpus().length || 2, 4));
const WORKER_COUNT = Math.max(
  1,
  Number(process.env.CLUSTER_WORKERS || DEFAULT_WORKERS)
);

if (cluster.isPrimary) {
  // Enable Round-Robin load distribution across workers (even on Windows)
  cluster.schedulingPolicy = cluster.SCHED_RR;

  // Relay IPC giữa các worker: socket.io broadcast và trạng thái tracking trong RAM
  setupPrimary();
  setupPeerRelay();

  console.log(
    `[LoadBalancer Master] PID ${process.pid} starting ${WORKER_COUNT} backend workers (Round-Robin)...`
  );

  const workerIndexMap = new Map<number, number>();

  const spawnWorker = (index: number) => {
    const workerId = `worker-${index}`;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      WORKER_ID: workerId,
      // prisma.ts chia ngân sách kết nối DB theo số worker
      CLUSTER_WORKER_COUNT: String(WORKER_COUNT),
      // Only worker-1 runs background sweepers to avoid duplicate cron jobs
      ENABLE_WORKERS: index === 1 ? 'true' : 'false',
    };
    const worker = cluster.fork(env);
    if (worker.process.pid) {
      workerIndexMap.set(worker.process.pid, index);
    }
    console.log(
      `[LoadBalancer Master] Spawned ${workerId} (PID ${worker.process.pid})`
    );
  };

  for (let i = 1; i <= WORKER_COUNT; i += 1) {
    spawnWorker(i);
  }

  /** Worker chết quá số lần này trong RESTART_WINDOW_MS thì ngừng respawn (vd. sai env, DB tắt). */
  const MAX_RESTARTS = Math.max(1, Number(process.env.CLUSTER_MAX_RESTARTS || 5));
  const RESTART_WINDOW_MS = 60_000;
  const MAX_BACKOFF_MS = 15_000;
  const SHUTDOWN_GRACE_MS = Number(process.env.CLUSTER_SHUTDOWN_GRACE_MS || 10_000);

  const restartHistory = new Map<number, number[]>();
  const pendingRespawns = new Set<NodeJS.Timeout>();
  let shuttingDown = false;

  const aliveWorkers = () =>
    Object.values(cluster.workers ?? {}).filter((w) => w && !w.isDead());

  cluster.on('exit', (worker, code, signal) => {
    const pid = worker.process.pid ?? 0;
    const index = workerIndexMap.get(pid) ?? 1;
    workerIndexMap.delete(pid);

    if (shuttingDown) {
      console.log(`[LoadBalancer Master] Worker-${index} (PID ${pid}) stopped.`);
      if (aliveWorkers().length === 0) process.exit(0);
      return;
    }

    const now = Date.now();
    const recent = (restartHistory.get(index) ?? []).filter(
      (t) => now - t < RESTART_WINDOW_MS
    );
    recent.push(now);
    restartHistory.set(index, recent);

    if (recent.length > MAX_RESTARTS) {
      console.error(
        `[LoadBalancer Master] Worker-${index} crashed ${recent.length} times within ${RESTART_WINDOW_MS / 1000}s. Giving up on respawn.` +
          (index === 1 ? ' Background jobs (sweepers) are stopped.' : '')
      );
      if (aliveWorkers().length === 0 && pendingRespawns.size === 0) {
        console.error('[LoadBalancer Master] No workers left. Exiting.');
        process.exit(1);
      }
      return;
    }

    const delay = Math.min(1000 * 2 ** (recent.length - 1), MAX_BACKOFF_MS);
    console.warn(
      `[LoadBalancer Master] Worker-${index} (PID ${pid}) exited (code=${code}, signal=${signal}). Respawning in ${delay}ms (${recent.length}/${MAX_RESTARTS})...`
    );
    const timer = setTimeout(() => {
      pendingRespawns.delete(timer);
      if (!shuttingDown) spawnWorker(index);
    }, delay);
    pendingRespawns.add(timer);
  });

  // Tắt gọn gàng: báo từng worker tự shutdown qua IPC (tín hiệu không truyền tin cậy xuống worker trên Windows)
  const shutdownAll = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[LoadBalancer Master] Received ${signal}. Stopping ${aliveWorkers().length} workers...`);
    for (const timer of pendingRespawns) clearTimeout(timer);
    pendingRespawns.clear();

    const workers = aliveWorkers();
    if (workers.length === 0) process.exit(0);
    for (const worker of workers) {
      if (worker.isConnected()) worker.send({ type: 'shutdown' });
    }
    setTimeout(() => {
      console.warn('[LoadBalancer Master] Workers did not stop in time. Forcing exit.');
      for (const worker of aliveWorkers()) worker.kill();
      process.exit(1);
    }, SHUTDOWN_GRACE_MS).unref();
  };

  process.on('SIGINT', () => shutdownAll('SIGINT'));
  process.on('SIGTERM', () => shutdownAll('SIGTERM'));
} else {
  // @ts-expect-error server.js is an untyped JS entrypoint
  await import('./server.js');
}
