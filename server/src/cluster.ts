import 'dotenv/config';
import cluster from 'node:cluster';
import os from 'node:os';

const DEFAULT_WORKERS = Math.max(2, Math.min(os.cpus().length || 2, 4));
const WORKER_COUNT = Math.max(
  1,
  Number(process.env.CLUSTER_WORKERS || DEFAULT_WORKERS)
);

if (cluster.isPrimary) {
  // Enable Round-Robin load distribution across workers (even on Windows)
  cluster.schedulingPolicy = cluster.SCHED_RR;

  console.log(
    `[LoadBalancer Master] PID ${process.pid} starting ${WORKER_COUNT} backend workers (Round-Robin)...`
  );

  const workerIndexMap = new Map<number, number>();

  const spawnWorker = (index: number) => {
    const workerId = `worker-${index}`;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      WORKER_ID: workerId,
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

  cluster.on('exit', (worker, code, signal) => {
    const pid = worker.process.pid ?? 0;
    const index = workerIndexMap.get(pid) ?? 1;
    workerIndexMap.delete(pid);
    console.warn(
      `[LoadBalancer Master] Worker-${index} (PID ${pid}) exited (code=${code}, signal=${signal}). Respawning...`
    );
    spawnWorker(index);
  });
} else {
  // @ts-expect-error server.js is an untyped JS entrypoint
  await import('./server.js');
}
