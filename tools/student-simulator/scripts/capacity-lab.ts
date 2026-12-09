// Trang tìm mức VU phù hợp của VPS: chạy lần lượt từng mức qua run-vps.sh, chấm điểm và cho chạy lại từng mức.
//   npm run students:lab        rồi mở http://localhost:5700
// Cấu hình VPS lấy từ .env.k6 như run-vps.sh. Mỗi lần chạy để lại output/lab-<VU>-<giờ>.*, nên tắt mở lại vẫn còn kết quả.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { DEFAULT_PLAN, judge, levelConfig, LIMITS, nextOffset, parsePlan, peakCpu, rampSeconds, recommend,
  type Judgement, type Plan, type RunSummary } from './capacity/judge.ts';

const root = join(import.meta.dirname, '..');
const output = join(root, 'output');
const envFile = process.env.K6_ENV_FILE ?? join(root, '../../.env.k6');
const port = Number(process.env.LAB_PORT ?? 5700);
const hosts = ['localhost:' + port, '127.0.0.1:' + port];

interface RunMeta {
  id: string; vus: number; offset: number; target: string;
  rampSeconds: number; holdSeconds: number;
  startedAt: number; finishedAt: number; exitCode: number; stopped: boolean; message: string | null;
}
interface Run extends RunMeta, Judgement { cpuPeak: number | null; hasDashboard: boolean }
interface Current {
  id: string; vus: number; startedAt: number; rampSeconds: number; holdSeconds: number;
  activeVus: number; elapsedSeconds: number | null; line: string; stopped: boolean;
}

const runs: Run[] = [];
let current: Current | null = null;
let child: ChildProcess | null = null;
let queue: number[] = [];
let cooldownUntil: number | null = null;
let wake: (() => void) | null = null;
let notice: string | null = null;
let busy = false;

function readTarget(): string {
  try {
    const line = readFileSync(envFile, 'utf8').split(/\r?\n/).find((row) => row.startsWith('VPS_URL='));
    return (line ?? '').slice('VPS_URL='.length).replace(/^['"]|['"]$/g, '').trim().replace(/\/$/, '');
  } catch { return ''; }
}

function loadRun(meta: RunMeta): Run {
  const file = (extension: string): string => join(output, meta.id + extension);
  let summary: RunSummary | null = null;
  try { summary = JSON.parse(readFileSync(file('.metrics.json'), 'utf8')) as RunSummary; } catch { /* k6 dừng trước khi ghi */ }
  let cpuPeak: number | null = null;
  try { cpuPeak = peakCpu(readFileSync(file('.vps-stats.csv'), 'utf8')); } catch { /* không có VPS_SSH */ }
  return { ...meta, ...judge(meta, summary), cpuPeak, hasDashboard: existsSync(file('.dashboard.html')) };
}

function loadHistory(): void {
  mkdirSync(output, { recursive: true });
  for (const name of readdirSync(output).filter((entry) => /^lab-\d+-\d+\.lab\.json$/.test(entry))) {
    try { runs.push(loadRun(JSON.parse(readFileSync(join(output, name), 'utf8')) as RunMeta)); } catch {
      console.warn('[lab] bỏ qua file hỏng: ' + name);
    }
  }
  runs.sort((a, b) => a.startedAt - b.startedAt);
}

async function runLevel(vus: number, plan: Plan): Promise<Run> {
  const startedAt = Date.now();
  const id = 'lab-' + vus + '-' + startedAt;
  const offset = nextOffset(runs.at(-1) ?? null, vus, plan.accountPool);
  const base = JSON.parse(readFileSync(join(root, 'config/scale/users-50.json'), 'utf8')) as Record<string, unknown>;
  writeFileSync(join(output, id + '.config.json'), JSON.stringify(levelConfig(base, vus, plan), null, 2) + '\n');
  const timing = { rampSeconds: rampSeconds(vus, plan), holdSeconds: Math.round(plan.holdMinutes * 60) };
  const target = readTarget();
  const now: Current = { id, vus, startedAt, ...timing, activeVus: 0, elapsedSeconds: null, line: 'Đang kiểm tra VPS', stopped: false };
  current = now;
  let message: string | null = null;

  const exitCode = await new Promise<number>((resolve) => {
    // detached: Ctrl+C ở terminal chỉ tới server này, rồi server dừng k6 đúng một lần để còn ghi kết quả.
    const process_ = spawn('bash', ['scripts/run-vps.sh', 'scale', String(vus)], {
      cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, VPS_SCALE_CONFIG: 'output/' + id + '.config.json', VPS_RUN_ID: id, SIM_ACCOUNT_OFFSET: String(offset) },
    });
    child = process_;
    const read = (chunk: Buffer): void => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        const progress = /^running \((?:(\d+)h)?(?:(\d+)m)?([\d.]+)s\), (\d+)\/\d+ VUs/.exec(line);
        if (progress) {
          now.elapsedSeconds = Number(progress[1] ?? 0) * 3600 + Number(progress[2] ?? 0) * 60 + Number(progress[3]);
          now.activeVus = Number(progress[4]);
        } else if (line.startsWith('LỖI: ')) message = line.slice(5);
        else if (now.elapsedSeconds === null && line.startsWith('  ')) now.line = line.trim();
      }
    };
    process_.stdout.on('data', read);
    process_.stderr.on('data', read);
    process_.on('error', (error) => { message = 'Không chạy được bash: ' + error.message; resolve(2); });
    process_.on('close', (code) => resolve(code ?? 1));
  });
  child = null;
  const meta: RunMeta = { id, vus, offset, target, ...timing, startedAt, finishedAt: Date.now(), exitCode, stopped: now.stopped, message };
  writeFileSync(join(output, id + '.lab.json'), JSON.stringify(meta, null, 2) + '\n');
  const run = loadRun(meta);
  runs.push(run);
  current = null;
  return run;
}

async function runAll(levels: number[], plan: Plan): Promise<void> {
  busy = true;
  notice = null;
  queue = [...levels];
  try {
    while (queue.length) {
      const run = await runLevel(queue.shift()!, plan);
      console.log('[lab] ' + run.vus + ' VU: ' + run.verdict + ' - ' + run.reason);
      if (run.verdict === 'stopped') queue = [];
      if (run.verdict === 'error' && queue.length) {
        notice = 'Dừng danh sách vì mức ' + run.vus + ' VU không chạy được. Sửa lỗi rồi chạy lại.';
        queue = [];
      }
      if (run.verdict === 'overload' && plan.stopAtOverload && queue.length) {
        notice = 'Dừng ở ' + run.vus + ' VU vì đã quá tải, như bạn chọn.';
        queue = [];
      }
      if (queue.length && plan.cooldownSeconds) {
        // Cho VPS xử lý hết hàng đợi và cho giới hạn kết nối (nếu có) hết hiệu lực.
        cooldownUntil = Date.now() + plan.cooldownSeconds * 1000;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, plan.cooldownSeconds * 1000);
          wake = () => { clearTimeout(timer); resolve(); };
        });
        cooldownUntil = null;
        wake = null;
      }
    }
  } catch (error) {
    notice = 'Lỗi của trang đo: ' + (error instanceof Error ? error.message : String(error));
    console.error(error);
  } finally {
    busy = false; current = null; child = null; queue = []; cooldownUntil = null;
  }
}

function stop(): void {
  queue = [];
  wake?.();
  if (current) current.stopped = true;
  // run-vps.sh đổi SIGTERM thành một lần Ctrl+C cho k6.
  child?.kill('SIGTERM');
}

function state() {
  const target = readTarget();
  // Số đo qua đường khác (vd. domain và SSH tunnel) không so được với nhau.
  const own = runs.filter((run) => run.target === target);
  const latest = new Map<number, Run>();
  // Lần bấm dừng không có kết luận, nên không được che kết quả đã đo trước đó.
  for (const run of own) if (run.verdict !== 'stopped' || !latest.has(run.vus)) latest.set(run.vus, run);
  return {
    now: Date.now(), target, busy, current, queue, cooldownUntil, notice, limits: LIMITS, defaults: DEFAULT_PLAN,
    levels: [...latest.values()].sort((a, b) => a.vus - b.vus)
      .map((run) => ({ ...run, history: own.filter((other) => other.vus === run.vus).length })),
    otherTargets: runs.length - own.length,
    recommendation: recommend([...latest.values()]),
  };
}

const fileTypes: Record<string, string> = {
  'dashboard.html': 'text/html; charset=utf-8', 'metrics.json': 'application/json; charset=utf-8', 'k6.log': 'text/plain; charset=utf-8',
};
const server = http.createServer((req, res) => {
  const reply = (status: number, body: string | Buffer, type = 'application/json; charset=utf-8'): void => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  };
  const fail = (status: number, error: string): void => reply(status, JSON.stringify({ error }));
  // Trang này bắn tải được, nên chỉ nhận request từ chính nó: chặn DNS rebinding và form từ web khác.
  if (!hosts.includes(req.headers.host ?? '')) return fail(403, 'Chỉ mở được từ localhost.');
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;

  if (req.method === 'GET') {
    if (path === '/') return reply(200, readFileSync(join(import.meta.dirname, 'capacity/page.html')), 'text/html; charset=utf-8');
    if (path === '/api/state') return reply(200, JSON.stringify(state()));
    const match = /^\/runs\/(lab-\d+-\d+)\.(dashboard\.html|metrics\.json|k6\.log)$/.exec(path);
    const file = match && join(output, match[1] + '.' + match[2]);
    return file && existsSync(file) ? reply(200, readFileSync(file), fileTypes[match[2]!]) : fail(404, 'Không có file này.');
  }
  if (req.method !== 'POST' || !(req.headers['content-type'] ?? '').startsWith('application/json')) return fail(405, 'Không hỗ trợ.');
  let raw = '';
  req.on('data', (chunk: Buffer) => { raw += chunk.toString('utf8'); if (raw.length > 10_000) req.destroy(); });
  req.on('end', () => {
    try {
      if (path === '/api/stop') { stop(); return reply(200, '{}'); }
      if (path !== '/api/run') return fail(404, 'Không có API này.');
      if (busy) return fail(409, 'Đang có mức khác chạy.');
      if (!readTarget()) return fail(400, 'Chưa có VPS_URL trong .env.k6.');
      const plan = parsePlan(JSON.parse(raw));
      void runAll(plan.levels, plan);
      return reply(202, '{}');
    } catch (error) { return fail(400, error instanceof Error ? error.message : 'Dữ liệu không hợp lệ.'); }
  });
});

loadHistory();
server.listen(port, '127.0.0.1', () => console.log('[lab] mở http://localhost:' + port + ' (đo ' + (readTarget() || 'chưa có VPS_URL') + ')'));

let closing = false;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    if (busy) console.log('[lab] đang dừng k6 và ghi kết quả...');
    stop();
    const wait = setInterval(() => { if (!busy) { clearInterval(wait); process.exit(0); } }, 200);
  });
}
