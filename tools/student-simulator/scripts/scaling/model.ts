// Dự đoán CPU/RAM khi tăng tải và so với số đo thật. Chỉ có hàm thuần để test được, không đọc file hay chạy tiến trình.
//
// VPS cho hai quy luật: CPU = a + b × request/giây, RAM = a + c × VU. Bài local chỉ góp hệ số k (cùng một tải, CPU
// tăng thêm trên máy này bằng mấy lần trên VPS) lấy từ các mức thấp mà VPS cũng đã chạy. Mức cao không bao giờ được
// dùng để tính đường đoán, vì nó là dữ liệu kiểm chứng.

export const LIMITS = { p95Ms: 2000, errorRate: 0.05, passDiff: 0.2, cpuTarget: 0.7, ramTarget: 0.85 } as const;
export const GROUPS = ['backend', 'postgres', 'other'] as const;
export type Group = (typeof GROUPS)[number];
export type Usage = Record<Group, number>;

export interface Plan { levels: number[]; rampSeconds: number; holdSeconds: number }
/** Bộ đếm cộng dồn của một container, đọc thẳng từ cgroup nên không phụ thuộc nhịp lấy mẫu. */
export interface Counter { name: string; cpuUsec: number; ramBytes: number }
export interface RawSample { at: number; clockMs: number; containers: Counter[]; hostUsedMb: number }
/** t tính bằng giây từ lúc k6 bắt đầu, âm là lúc nghỉ trước khi bắn tải. CPU theo nhân, RAM theo MB. */
export interface Sample { t: number; cpu: Usage; ram: Usage; hostOtherMb: number }
export interface Level {
  vus: number; rps: number; cpu: number; cpuBackend: number; ram: number; hostOtherMb: number;
  p95Ms: number | null; errorRate: number | null; complete: boolean;
}
export interface Idle { cpu: number; cpuBackend: number }
export interface Line { a: number; b: number }

export const total = (usage: Usage): number => GROUPS.reduce((sum, group) => sum + usage[group], 0);
const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
export function groupOf(name: string): Group {
  return /backend-\d/.test(name) ? 'backend' : /^pg-|postgres|database/.test(name) ? 'postgres' : 'other';
}

/** CPU của một mẫu là mức dùng trung bình kể từ mẫu trước. Trả null khi có container biến mất hoặc khởi động lại. */
export function toSample(previous: RawSample, current: RawSample, startedAt: number): Sample | null {
  const elapsedUsec = (current.clockMs - previous.clockMs) * 1000;
  if (elapsedUsec <= 0 || previous.containers.length !== current.containers.length) return null;
  const cpu: Usage = { backend: 0, postgres: 0, other: 0 };
  const ram: Usage = { backend: 0, postgres: 0, other: 0 };
  for (const container of current.containers) {
    const before = previous.containers.find((row) => row.name === container.name);
    if (!before || container.cpuUsec < before.cpuUsec) return null;
    cpu[groupOf(container.name)] += (container.cpuUsec - before.cpuUsec) / elapsedUsec;
    ram[groupOf(container.name)] += container.ramBytes / 1048576;
  }
  return { t: (current.at - startedAt) / 1000, cpu, ram, hostOtherMb: Math.max(0, current.hostUsedMb - total(ram)) };
}

export function holdWindow(plan: Plan, index: number): { start: number; end: number } {
  const start = index * (plan.rampSeconds + plan.holdSeconds) + plan.rampSeconds;
  return { start, end: start + plan.holdSeconds };
}
export function planSeconds(plan: Plan): number { return plan.levels.length * (plan.rampSeconds + plan.holdSeconds); }
/** Số VU theo lịch tại giây t. */
export function plannedVus(plan: Plan, t: number): number {
  if (t <= 0) return 0;
  const step = plan.rampSeconds + plan.holdSeconds;
  const index = Math.min(plan.levels.length - 1, Math.floor(t / step));
  const from = index ? plan.levels[index - 1]! : 0;
  const to = plan.levels[index]!;
  return Math.round(from + (to - from) * Math.min(1, (t - index * step) / plan.rampSeconds));
}

export interface K6Level { targetVUs: number; httpRequests: number; httpLatencyMs: Record<string, number> | null; technicalFailureRate: number | null }
/** Ghép số của k6 với CPU/RAM trong đúng khoảng giữ tải. RAM của Node lên xuống theo đợt dọn bộ nhớ nên cũng lấy trung bình cả khoảng. */
export function measureLevels(plan: Plan, samples: Sample[], k6: K6Level[], ranSeconds: number): Level[] {
  return plan.levels.flatMap((vus, index) => {
    const { start, end } = holdWindow(plan, index);
    const held = samples.filter((sample) => sample.t > start && sample.t <= end);
    const http = k6.find((row) => row.targetVUs === vus);
    if (!held.length || !http) return [];
    return [{
      vus, rps: http.httpRequests / plan.holdSeconds, cpu: mean(held.map((row) => total(row.cpu))),
      cpuBackend: mean(held.map((row) => row.cpu.backend)), ram: mean(held.map((row) => total(row.ram))),
      hostOtherMb: mean(held.map((row) => row.hostOtherMb)),
      p95Ms: http.httpLatencyMs?.['p(95)'] ?? null, errorRate: http.technicalFailureRate,
      complete: ranSeconds >= end - 1 && held.at(-1)!.t - held[0]!.t > plan.holdSeconds * 0.8,
    }];
  });
}
export function idleUsage(samples: Sample[]): Idle | null {
  const idle = samples.filter((sample) => sample.t < 0);
  return idle.length ? { cpu: mean(idle.map((row) => total(row.cpu))), cpuBackend: mean(idle.map((row) => row.cpu.backend)) } : null;
}
export function overloaded(level: Level): boolean {
  return (level.p95Ms ?? Infinity) > LIMITS.p95Ms || (level.errorRate ?? 1) > LIMITS.errorRate;
}
/** Mức quá tải không còn theo đường thẳng nên không dùng để tìm quy luật. */
export function usable(level: Level): boolean { return level.complete && level.rps > 0 && !overloaded(level); }

export function fitLine(points: [number, number][]): Line {
  const mx = mean(points.map(([x]) => x));
  const my = mean(points.map(([, y]) => y));
  const spread = points.reduce((sum, [x]) => sum + (x - mx) ** 2, 0);
  const b = spread ? points.reduce((sum, [x, y]) => sum + (x - mx) * (y - my), 0) / spread : 0;
  return { a: my - b * mx, b };
}

export interface Forecast {
  /** Mức VU cao nhất dùng để tìm quy luật; mọi mức trên đó là dữ liệu kiểm chứng. */
  maxVus: number; rpsPerVu: number; cpu: Line; cpuBackend: Line; ram: Line; hostOtherMb: number; idleCpu: number;
  /** RAM không tăng theo VU trong khoảng đã đo, nên đường đoán RAM là đường ngang. */
  ramFlat: boolean;
}
export type Result<T> = { ok: true; value: T } | { ok: false; reason: string };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

export function forecast(levels: Level[], idle: Idle | null): Result<Forecast> {
  const good = levels.filter(usable);
  if (good.length < 3 || !idle) return no('Cần ít nhất 3 mức VPS chạy đủ thời gian và không quá tải, mới có ' + good.length + '.');
  // Lúc nghỉ không nằm trên đường tăng (có tải là thêm ngay một phần CPU và RAM cố định), nên không đưa vào đây.
  const cpu = fitLine(good.map((row) => [row.rps, row.cpu]));
  const cpuBackend = fitLine(good.map((row) => [row.rps, row.cpuBackend]));
  let ram = fitLine(good.map((row) => [row.vus, row.ram]));
  const ramFlat = ram.b <= 0;
  if (ramFlat) ram = { a: mean(good.map((row) => row.ram)), b: 0 };
  if (cpu.b <= 0) return no('CPU của VPS không tăng theo số request, chưa tìm được quy luật. Chạy lại bài VPS.');
  return { ok: true, value: {
    maxVus: Math.max(...good.map((row) => row.vus)), cpu, cpuBackend, ram, ramFlat, idleCpu: idle.cpu,
    rpsPerVu: good.reduce((sum, row) => sum + row.rps, 0) / good.reduce((sum, row) => sum + row.vus, 0),
    hostOtherMb: mean(good.map((row) => row.hostOtherMb)),
  } };
}

/** k: CPU tăng thêm trên local so với VPS khi cùng số request. cpuIdle và ramBase là phần nền của máy local. */
export interface Calibration { k: number; cpuIdle: number; ramBase: number }
const added = (law: Forecast, rps: number): number => law.cpu.a + law.cpu.b * rps - law.idleCpu;
export function calibrate(law: Forecast, levels: Level[], idle: Idle | null): Result<Calibration> {
  const shared = levels.filter((row) => usable(row) && row.vus <= law.maxVus);
  if (shared.length < 2 || !idle) return no('Cần 2 mức thấp trên local (không quá ' + law.maxVus + ' VU) để quy đổi giữa hai máy.');
  const k = shared.reduce((sum, row) => sum + row.cpu - idle.cpu, 0) / shared.reduce((sum, row) => sum + added(law, row.rps), 0);
  if (!(k > 0 && Number.isFinite(k))) return no('CPU local không tăng khi có tải ở các mức thấp, chưa quy đổi được.');
  return { ok: true, value: { k, cpuIdle: idle.cpu, ramBase: mean(shared.map((row) => row.ram - law.ram.b * row.vus)) } };
}

export function predictLocal(law: Forecast, machine: Calibration, vus: number, rps = law.rpsPerVu * vus): { cpu: number; ram: number; rps: number } {
  return { rps, cpu: machine.cpuIdle + machine.k * added(law, rps), ram: machine.ramBase + law.ram.b * vus };
}

export interface Comparison {
  vus: number; overloaded: boolean; complete: boolean;
  rps: Pair; cpu: Pair; ram: Pair;
  /** CPU đoán lại theo số request thật: tách sai số do tải khác dự kiến khỏi sai số của chính quy luật CPU. */
  cpuAtRealRps: Pair;
}
export interface Pair { predicted: number; measured: number; diff: number; pass: boolean }
function pair(predicted: number, measured: number): Pair {
  const diff = (measured - predicted) / predicted;
  return { predicted, measured, diff, pass: Math.abs(diff) <= LIMITS.passDiff };
}
export function compare(law: Forecast, machine: Calibration, levels: Level[]): Comparison[] {
  return levels.filter((row) => row.vus > law.maxVus).map((row) => {
    const guess = predictLocal(law, machine, row.vus);
    return { vus: row.vus, overloaded: overloaded(row), complete: row.complete, rps: pair(guess.rps, row.rps),
      cpu: pair(guess.cpu, row.cpu), ram: pair(guess.ram, row.ram),
      cpuAtRealRps: pair(predictLocal(law, machine, row.vus, row.rps).cpu, row.cpu) };
  });
}

export interface Need { cores: number; ramGb: number; backends: number; cpuUsed: number }
const need = (cpu: number, cpuBackend: number, ramMb: number): Need => ({
  cpuUsed: cpu, cores: Math.ceil(cpu / LIMITS.cpuTarget), ramGb: Math.ceil(ramMb / LIMITS.ramTarget / 1024),
  // Mã JavaScript của một tiến trình Node chỉ chạy trên một nhân, nên thêm nhân mà giữ nguyên số backend thì không giúp.
  backends: Math.ceil(cpuBackend / LIMITS.cpuTarget),
});
/** VPS cần bao nhiêu nhân và RAM cho số VU này, tính từ đường đoán. */
export function predictNeed(law: Forecast, vus: number): Need {
  const rps = law.rpsPerVu * vus;
  return need(law.cpu.a + law.cpu.b * rps, law.cpuBackend.a + law.cpuBackend.b * rps, law.ram.a + law.ram.b * vus + law.hostOtherMb);
}
/** Cùng câu hỏi nhưng tính từ số đo local, quy về nhân của VPS. */
export function measuredNeed(law: Forecast, machine: Calibration, level: Level): Need {
  const cpu = law.idleCpu + (level.cpu - machine.cpuIdle) / machine.k;
  return need(cpu, cpu * level.cpuBackend / level.cpu, level.ram - machine.ramBase + law.ram.a + law.hostOtherMb);
}

/** Phần lượt chạy chỉ hỏi trạng thái vì tài khoản còn booking cũ. Cao thì tải không giống người dùng thật. */
export function idleLoopShare(results: Record<string, Record<string, number>>): number {
  const skipped = results.state?.skipped_busy ?? 0;
  const all = Object.values(results).flatMap((row) => Object.values(row)).reduce((sum, count) => sum + count, 0);
  return all ? skipped / all : 0;
}
