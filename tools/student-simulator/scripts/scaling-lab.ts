// Hai dashboard kiểm định scale dọc: đo đường tăng CPU/RAM trên VPS, rồi chạy local ở mức cao để kiểm chứng đường đoán.
//   npm run students:scaling        rồi mở http://localhost:5710
// Cấu hình lấy từ .env.k6 (VPS, cần VPS_SSH) và .env.k6.local (máy này). Kết quả ở output/scaling-<máy>-<giờ>.*
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { calibrate, compare, forecast, holdWindow, idleLoopShare, idleUsage, LIMITS, measuredNeed, measureLevels,
  plannedVus, planSeconds, predictLocal, predictNeed, toSample, usable,
  type Counter, type K6Level, type Plan, type RawSample, type Sample } from './scaling/model.ts';

const root = join(import.meta.dirname, '..');
const repo = join(root, '../..');
const output = join(root, 'output');
const port = Number(process.env.SCALING_PORT ?? 5710);
const hosts = ['localhost:' + port, '127.0.0.1:' + port];
const IDLE_SECONDS = 20;
/** Tốc độ đồng hồ mô phỏng khi đo, giống nhau trên cả hai máy. Số đo ở hai tốc độ khác nhau không so được với nhau. */
const SPEED = Number(process.env.SCALING_SPEED ?? 8);
if (!(SPEED >= 1 && SPEED <= 64)) throw new Error('SCALING_SPEED phải từ 1 đến 64.');

type Machine = 'vps' | 'local';
/** Đổi lịch chạy khi cần thử nhanh, dạng "mức,mức/giây tăng/giây giữ", ví dụ SCALING_LOCAL_PLAN=10,20,30/15/60. */
function planFrom(text: string | undefined, fallback: Plan): Plan {
  if (!text) return fallback;
  const match = /^(\d+(?:,\d+)*)\/(\d+)\/(\d+)$/.exec(text);
  if (!match) throw new Error('Lịch chạy phải có dạng mức,mức/giây tăng/giây giữ, ví dụ 50,100,1000/45/60.');
  return { levels: match[1]!.split(',').map(Number), rampSeconds: Number(match[2]), holdSeconds: Number(match[3]) };
}
const machines: Record<Machine, { label: string; envFile: string; plan: Plan }> = {
  vps: { label: 'VPS', envFile: process.env.SCALING_VPS_ENV ?? join(repo, '.env.k6'), plan: planFrom(process.env.SCALING_VPS_PLAN, { levels: [25, 50, 75, 100], rampSeconds: 15, holdSeconds: 60 }) },
  // Hai nấc đầu trùng với VPS để quy đổi tốc độ CPU. Leo lên 1.000 VU trong 45 giây, khoảng 20 lượt đăng nhập mỗi giây.
  local: { label: 'Local', envFile: process.env.SCALING_LOCAL_ENV ?? join(repo, '.env.k6.local'), plan: planFrom(process.env.SCALING_LOCAL_PLAN, { levels: [50, 100, 1000], rampSeconds: 45, holdSeconds: 60 }) },
};

interface Host { cores: number; ramMb: number; cpuModel: string }
interface Run {
  id: string; machine: Machine; plan: Plan; speed?: number; startedAt: number; finishedAt: number | null; ranSeconds: number;
  host: Host | null; samples: Sample[]; k6Levels: K6Level[]; exitCode: number | null; stopped: boolean;
  error: string | null; warnings: string[]; results: Record<string, Record<string, number>>;
}
interface Current { run: Run; phase: string; line: string; elapsed: number | null }

const runs: Run[] = [];
let current: Current | null = null;
let k6: ChildProcess | null = null;
let sampler: ChildProcess | null = null;

function readEnv(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  return Object.fromEntries(readFileSync(file, 'utf8').split(/\r?\n/).flatMap((row) => {
    const match = /^([A-Z_0-9]+)=(.*)$/.exec(row);
    return match ? [[match[1]!, match[2]!.trim().replace(/^(['"])(.*)\1$/, '$2')]] : [];
  }));
}
/** Lệnh mở một bash trên máy cần đo: ngay tại đây hoặc qua SSH. */
function shell(machine: Machine): [string, string[]] {
  if (machine === 'local') return ['bash', ['-s']];
  const target = readEnv(machines.vps.envFile).VPS_SSH;
  if (!target) throw new Error('Chưa có VPS_SSH trong .env.k6 nên không đọc được CPU/RAM của VPS.');
  return ['ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', target, 'bash -s']];
}
function runScript(machine: Machine, script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(...shell(machine), { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk: Buffer) => { err += chunk.toString('utf8'); });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve(out)
      : reject(new Error('Lệnh trên ' + machines[machine].label + ' lỗi: ' + (err.trim().split('\n').at(-1) || 'mã ' + code))));
    child.stdin.end(script);
  });
}

// Tài khoản còn booking hoặc chuyến đi thì k6 chỉ hỏi trạng thái chứ không đi hành trình, nên phải loại ra.
const CLEAN_ACCOUNTS = `docker exec -i pg-18-alpine sh -c 'psql -XqAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USERNAME" -d "$POSTGRES_DB"' <<'SQL'
BEGIN READ ONLY;
SELECT id FROM users WHERE id LIKE 'user-sim-student-%' AND status = 'ACTIVE' AND id NOT IN (
  SELECT user_id FROM vehicle_reservations WHERE status = 'CONFIRMED' AND user_id IS NOT NULL
  UNION SELECT user_id FROM trips WHERE status = 'ONGOING' AND user_id IS NOT NULL
  UNION SELECT user_id FROM parking_reservations WHERE status IN ('CONFIRMED', 'CHECKED_IN') AND user_id IS NOT NULL
  UNION SELECT user_id FROM charging_reservations WHERE status IN ('PENDING', 'CONFIRMED', 'CHECKED_IN') AND user_id IS NOT NULL);
COMMIT;
SQL
`;
const RESTART_BACKENDS = `ids=$(docker ps --format '{{.Names}}' | grep -E 'e-mobile-hub-backend-[0-9]+-') && docker restart $ids > /dev/null\n`;

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
function assertGoing(now: Current): void { if (now.run.stopped) throw new Error('Bạn đã dừng lần chạy này.'); }

async function waitReady(url: string, now: Current): Promise<void> {
  for (let attempt = 0; attempt < 45; attempt += 1) {
    assertGoing(now);
    const response = await fetch(url + '/health/readiness', { signal: AbortSignal.timeout(5000) }).catch(() => null);
    if (response?.ok) return;
    await pause(2000);
  }
  throw new Error('Backend tại ' + url + ' chưa sẵn sàng sau 90 giây.');
}

/** Đổi tốc độ đồng hồ của server; null là trả về giờ thật 1x. */
async function setClock(machine: Machine, url: string, speed: number | null): Promise<void> {
  const call = async (method: string, path: string, body: object, token?: string): Promise<{ token?: string; speed?: number }> => {
    const response = await fetch(url + '/api/v1' + path, { method, signal: AbortSignal.timeout(10_000), body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) } });
    if (!response.ok) throw new Error('Không đổi được đồng hồ ' + machines[machine].label + ': ' + path + ' trả về ' + response.status +
      (path === '/auth/demo-login' ? '. Thêm CLOCK_TOKEN (token của System Operator) vào ' + machines[machine].envFile : '') + '.');
    return (await response.json() as { data: { token?: string; speed?: number } }).data;
  };
  const token = readEnv(machines[machine].envFile).CLOCK_TOKEN || (await call('POST', '/auth/demo-login', { role: 'SYSTEM_OPERATOR' })).token;
  if (speed === null) await call('POST', '/system/clock/reset', {}, token);
  else await call('PATCH', '/system/clock', { speed }, token);
}

async function cleanAccounts(machine: Machine, count: number, runId: string): Promise<string> {
  const ids = new Set((await runScript(machine, CLEAN_ACCOUNTS)).split('\n').map((row) => row.trim()));
  const manifest = JSON.parse(readFileSync(join(root, '.local/accounts.json'), 'utf8')) as { version: 1; accounts: { id: string }[] };
  const clean = manifest.accounts.filter((account) => ids.has(account.id));
  if (clean.length < count) throw new Error('Chỉ còn ' + clean.length + ' tài khoản không vướng booking cũ, cần ' + count + '.');
  // Lấy các tài khoản cuối danh sách: các bài test khác luôn bắt đầu từ tài khoản số 1.
  const name = runId + '.accounts.json';
  writeFileSync(join(output, name), JSON.stringify({ version: 1, accounts: clean.slice(-count) }) + '\n');
  return name;
}

/** Bắt đầu đọc CPU/RAM. Mốc giờ được gắn lại khi k6 báo đã chạy, nên giữ cả mẫu thô. */
function startSampler(now: Current, raw: RawSample[]): void {
  const child = spawn(...shell(now.run.machine), { stdio: ['pipe', 'pipe', 'pipe'] });
  sampler = child;
  let buffer = '';
  let sample: RawSample | null = null;
  child.stdout.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const part = line.split(' ');
      if (part[0] === 'I') now.run.host = { cores: Number(part[1]), ramMb: Number(part[2]), cpuModel: part.slice(3).join(' ') };
      else if (part[0] === 'X') now.run.error ??= line.slice(2);
      else if (part[0] === 'T') sample = { at: Date.now(), clockMs: Number(part[1]), hostUsedMb: Number(part[2]), containers: [] };
      else if (part[0] === 'C') sample?.containers.push({ name: part[1]!, cpuUsec: Number(part[2]), ramBytes: Number(part[3]) } satisfies Counter);
      else if (part[0] === 'E' && sample) { raw.push(sample); sample = null; }
    }
  });
  child.stdin.on('error', () => { /* tiến trình đã thoát, sự kiện close lo phần báo lỗi */ });
  child.on('error', (error) => { now.run.error ??= error.message; });
  child.on('close', () => { if (sampler === child) { sampler = null; now.run.error ??= 'Mất kết nối đọc CPU/RAM của ' + machines[now.run.machine].label + '.'; k6?.kill('SIGTERM'); } });
  child.stdin.end(readFileSync(join(import.meta.dirname, 'scaling/sampler.sh')));
}
function stopSampler(): void { const child = sampler; sampler = null; child?.kill('SIGTERM'); }

function buildSamples(raw: RawSample[], startedAt: number): Sample[] {
  return raw.slice(1).flatMap((row, index) => toSample(raw[index]!, row, startedAt) ?? []);
}

async function runK6(now: Current, accountsFile: string, raw: RawSample[]): Promise<void> {
  const { run } = now;
  const base = JSON.parse(readFileSync(join(root, 'config/scale/users-50.json'), 'utf8')) as Record<string, unknown>;
  writeFileSync(join(output, run.id + '.config.json'), JSON.stringify({
    ...base, students: run.plan.levels.at(-1), accountsFile, maxDuration: planSeconds(run.plan) + 's',
    load: { levels: run.plan.levels, rampDuration: run.plan.rampSeconds + 's', holdDuration: run.plan.holdSeconds + 's', preAllocatedVUs: 5,
      p95Ms: LIMITS.p95Ms, maxFailureRate: LIMITS.errorRate,
      // VPS: dừng sớm khi vượt ngưỡng để không hành máy. Local: chạy hết để có đủ số kiểm chứng, kể cả khi quá tải.
      ...(run.machine === 'vps' ? { stopOnThreshold: true, abortAfter: Math.min(60, Math.floor(run.plan.holdSeconds / 2)) + 's' } : {}) },
  }, null, 2) + '\n');
  // run-vps.sh tự kiểm tra hệ thống và đăng nhập thử trước khi bắn tải.
  run.exitCode = await new Promise<number>((resolve) => {
    const child = spawn('bash', ['scripts/run-vps.sh', 'scale', String(run.plan.levels.at(-1))], {
      // detached: Ctrl+C ở terminal chỉ tới server này, rồi server dừng k6 đúng một lần để còn ghi kết quả.
      cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, K6_ENV_FILE: machines[run.machine].envFile, VPS_SCALE_CONFIG: 'output/' + run.id + '.config.json', VPS_RUN_ID: run.id },
    });
    k6 = child;
    let buffer = '';
    const read = (chunk: Buffer): void => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const match = /^running \((?:(\d+)h)?(?:(\d+)m)?([\d.]+)s\), (\d+)\/\d+ VUs/.exec(line);
        if (match) {
          const elapsed = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3]);
          if (now.elapsed === null) run.startedAt = Date.now() - elapsed * 1000;
          now.elapsed = elapsed;
          run.ranSeconds = Math.max(run.ranSeconds, elapsed);
          now.phase = 'running';
          now.line = Number(match[4]) + ' VU đang chạy';
        } else if (line.startsWith('LỖI: ')) run.error ??= line.slice(5);
        // k6 từ chối cấu hình trước khi chạy: dòng này là lý do duy nhất người dùng có.
        else if (now.elapsed === null && line.includes('level=error')) run.error ??= 'k6 không chạy được: ' + (/msg="([^"\\]*)/.exec(line)?.[1] ?? line).slice(0, 200);
        else if (now.elapsed === null && line.startsWith('  ')) now.line = line.trim();
      }
      run.samples = buildSamples(raw, run.startedAt);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('error', (error) => { run.error ??= error.message; resolve(2); });
    child.on('close', (code) => resolve(code ?? 1));
  });
  k6 = null;
}

function finish(run: Run, raw: RawSample[]): void {
  run.finishedAt = Date.now();
  run.samples = buildSamples(raw, run.startedAt);
  try {
    const summary = JSON.parse(readFileSync(join(root, 'output', run.id + '.metrics.json'), 'utf8')) as
      { scale?: { levels: K6Level[] }; results?: Run['results']; metrics: Record<string, { values: Record<string, number> }> };
    run.k6Levels = (summary.scale?.levels ?? []).map(({ targetVUs, httpRequests, httpLatencyMs, technicalFailureRate }) =>
      ({ targetVUs, httpRequests, httpLatencyMs, technicalFailureRate }));
    run.results = summary.results ?? {};
    const refused = summary.metrics.api_connect_failed?.values.count ?? 0;
    if (refused) run.warnings.push(refused + ' request không mở được kết nối. Do firewall hoặc giới hạn kết nối, không phải do CPU hay RAM.');
  } catch { run.error ??= 'k6 dừng với mã ' + run.exitCode + ' và không có số liệu.'; }
  const loop = idleLoopShare(run.results);
  if (loop > 0.1) run.warnings.push(Math.round(loop * 100) + '% lượt chạy chỉ hỏi trạng thái vì tài khoản vướng booking, tải không giống người dùng thật.');
  const blocked = run.results.ride?.blocked_return ?? 0;
  const arrived = run.results.ride?.completed ?? 0;
  // Vài chuyến dở dang lúc hết giờ là bình thường; nhiều mới là IoT không báo xe tới nơi.
  if (blocked > 5 && blocked > arrived / 4) run.warnings.push(blocked + ' chuyến chưa được báo tới nơi khi hết giờ, ' + arrived + ' chuyến hoàn tất. Kiểm tra bộ giả lập IoT.');
  if (run.exitCode === 98) run.error ??= 'Máy chạy k6 hết RAM nên phải dừng.';
  if (run.exitCode === 99 && run.ranSeconds < planSeconds(run.plan) - 1) run.warnings.push('Dừng sớm vì vượt ngưỡng p95, lỗi hoặc số sinh viên hỏng hành trình. Các mức đã xong vẫn dùng được.');
}

async function start(machine: Machine, restart: boolean): Promise<void> {
  const run: Run = { id: 'scaling-' + machine + '-' + Date.now(), machine, plan: machines[machine].plan, speed: SPEED, startedAt: Date.now(), finishedAt: null,
    ranSeconds: 0, host: null, samples: [], k6Levels: [], exitCode: null, stopped: false, error: null, warnings: [], results: {} };
  const now: Current = { run, phase: 'preparing', line: 'Đang chuẩn bị', elapsed: null };
  current = now;
  const raw: RawSample[] = [];
  const url = readEnv(machines[machine].envFile).VPS_URL?.replace(/\/$/, '');
  let clockChanged = false;
  try {
    if (!url) throw new Error('Chưa có VPS_URL trong ' + machines[machine].envFile + '.');
    await waitReady(url, now);
    now.line = 'Chọn tài khoản không vướng booking cũ';
    const accounts = await cleanAccounts(machine, run.plan.levels.at(-1)!, run.id);
    assertGoing(now);
    if (restart) {
      now.line = 'Khởi động lại 3 backend để RAM bắt đầu từ mức nền';
      await runScript(machine, RESTART_BACKENDS);
      await waitReady(url, now);
      await pause(10_000);
    }
    assertGoing(now);
    if (SPEED !== 1) {
      now.line = 'Đổi đồng hồ sang ' + SPEED + 'x';
      clockChanged = true;
      await setClock(machine, url, SPEED);
      // Các backend nhận qua Redis ngay; bộ giả lập IoT hỏi lại mỗi 3 giây.
      await pause(5000);
    }
    assertGoing(now);
    now.phase = 'idle';
    now.line = 'Đo CPU/RAM lúc nghỉ';
    startSampler(now, raw);
    for (let waited = 0; waited < IDLE_SECONDS && !run.error; waited += 1) { assertGoing(now); await pause(1000); run.samples = buildSamples(raw, Date.now()); }
    if (run.error) throw new Error(run.error);
    now.line = 'Kiểm tra hệ thống trước khi bắn tải';
    await runK6(now, accounts, raw);
    stopSampler();
    finish(run, raw);
  } catch (error) {
    run.error ??= error instanceof Error ? error.message : String(error);
    run.finishedAt = Date.now();
  } finally {
    stopSampler();
    if (clockChanged && url) {
      now.line = 'Trả đồng hồ về 1x';
      try { await setClock(machine, url, null); }
      catch (error) { run.error = (error instanceof Error ? error.message : String(error)) + ' Đồng hồ vẫn đang chạy ' + SPEED + 'x, trả về bằng: SERVER_URL=' + url + ' npm run clock -- reset'; }
    }
    current = null;
    runs.push(run);
    // Không lưu lần chưa kịp bắn tải: không có số liệu nào đáng giữ.
    if (run.ranSeconds) writeFileSync(join(output, run.id + '.scaling.json'), JSON.stringify(run) + '\n');
    console.log('[scaling] ' + machines[machine].label + ': ' + (run.error ?? 'xong'));
  }
}
function stop(): void {
  if (!current) return;
  current.run.stopped = true;
  // run-vps.sh đổi SIGTERM thành một lần Ctrl+C cho k6.
  k6?.kill('SIGTERM');
}

const levelsOf = (run: Run) => measureLevels(run.plan, run.samples, run.k6Levels, run.ranSeconds);
function view(run: Run) {
  const levels = levelsOf(run);
  const { results: _results, samples, k6Levels: _k6, ...rest } = run;
  return { ...rest, levels: levels.map((level) => ({ ...level, usable: usable(level) })), idle: idleUsage(samples), totalSeconds: planSeconds(run.plan),
    holds: run.plan.levels.map((vus, index) => ({ vus, ...holdWindow(run.plan, index) })),
    samples: samples.map((row) => ({ t: Math.round(row.t), vus: plannedVus(run.plan, row.t), cpu: row.cpu, ram: row.ram })) };
}
/** Lần chạy dùng được gần nhất ở tốc độ đồng hồ đang chọn; nếu chưa có thì lần gần nhất có số liệu. */
function pick(machine: Machine): Run | null {
  const own = runs.filter((run) => run.machine === machine && (run.speed ?? 1) === SPEED && run.samples.length && run.k6Levels.length);
  return own.findLast((run) => levelsOf(run).filter(usable).length >= 2) ?? own.at(-1) ?? null;
}

function state() {
  const shown = { vps: current?.run.machine === 'vps' ? current.run : pick('vps'), local: current?.run.machine === 'local' ? current.run : pick('local') };
  const vps = pick('vps');
  const law = vps ? forecast(levelsOf(vps), idleUsage(vps.samples))
    : { ok: false as const, reason: 'Chưa có lần đo VPS nào.' };
  const vpsLevels = vps ? levelsOf(vps) : [];
  const local = shown.local;
  const localLevels = local ? levelsOf(local) : [];
  const machine = !law.ok ? law : local && local.finishedAt ? calibrate(law.value, localLevels, idleUsage(local.samples))
    : { ok: false as const, reason: 'Chưa có lần đo local nào chạy xong.' };
  const top = machines.local.plan.levels.at(-1)!;
  const both = law.ok && machine.ok;
  return {
    limits: LIMITS, topVus: top, speed: SPEED,
    current: current ? { machine: current.run.machine, phase: current.phase, line: current.line, elapsed: current.elapsed, stopped: current.run.stopped } : null,
    // Lỗi của lần chạy mới nhất trên từng máy, kể cả khi đồ thị đang hiện một lần chạy cũ hơn.
    errors: Object.fromEntries((['vps', 'local'] as const).map((name) => [name, runs.findLast((run) => run.machine === name)?.error ?? null])),
    targets: { vps: readEnv(machines.vps.envFile).VPS_URL ?? null, local: readEnv(machines.local.envFile).VPS_URL ?? null, ssh: Boolean(readEnv(machines.vps.envFile).VPS_SSH) },
    plans: Object.fromEntries((['vps', 'local'] as const).map((name) => [name, { ...machines[name].plan, totalSeconds: planSeconds(machines[name].plan) }])),
    vps: shown.vps && view(shown.vps), local: local && view(local),
    forecast: law.ok ? { ...law.value, need: predictNeed(law.value, top) } : null, forecastReason: law.ok ? null : law.reason,
    forecastLevels: vpsLevels.filter(usable),
    calibration: machine.ok ? machine.value : null, calibrationReason: machine.ok ? null : machine.reason,
    comparisons: both ? compare(law.value, machine.value, localLevels) : [],
    measuredNeeds: both ? localLevels.filter((row) => row.vus > law.value.maxVus).map((row) => ({ vus: row.vus, ...measuredNeed(law.value, machine.value, row) })) : [],
    // Đường đoán theo thời gian, vẽ cạnh số đo của bài local.
    guide: both && local ? view(local).samples.filter((row) => row.t >= 0).map((row) => ({ t: row.t, ...predictLocal(law.value, machine.value, row.vus) })) : [],
  };
}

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
    if (path === '/') return reply(200, readFileSync(join(import.meta.dirname, 'scaling/page.html')), 'text/html; charset=utf-8');
    if (path === '/api/state') return reply(200, JSON.stringify(state()));
    return fail(404, 'Không có trang này.');
  }
  if (req.method !== 'POST' || !(req.headers['content-type'] ?? '').startsWith('application/json')) return fail(405, 'Không hỗ trợ.');
  let body = '';
  req.on('data', (chunk: Buffer) => { body += chunk.toString('utf8'); if (body.length > 1000) req.destroy(); });
  req.on('end', () => {
    try {
      if (path === '/api/stop') { stop(); return reply(202, '{}'); }
      if (path !== '/api/run') return fail(404, 'Không có API này.');
      if (current) return fail(409, 'Đang có bài khác chạy.');
      const input = JSON.parse(body) as { machine?: unknown; restart?: unknown };
      if (input.machine !== 'vps' && input.machine !== 'local') return fail(400, 'Máy cần đo không hợp lệ.');
      void start(input.machine, input.restart !== false);
      return reply(202, '{}');
    } catch (error) { return fail(400, error instanceof Error ? error.message : 'Dữ liệu không hợp lệ.'); }
  });
});

mkdirSync(output, { recursive: true });
for (const name of readdirSync(output).filter((entry) => /^scaling-(vps|local)-\d+\.scaling\.json$/.test(entry))) {
  try { runs.push(JSON.parse(readFileSync(join(output, name), 'utf8')) as Run); } catch { console.warn('[scaling] bỏ qua file hỏng: ' + name); }
}
runs.sort((a, b) => a.startedAt - b.startedAt);
server.listen(port, '127.0.0.1', () => console.log('[scaling] mở http://localhost:' + port));

let closing = false;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    if (current) console.log('[scaling] đang dừng k6 và ghi kết quả...');
    stop();
    const wait = setInterval(() => { if (!current) { clearInterval(wait); process.exit(0); } }, 200);
  });
}
