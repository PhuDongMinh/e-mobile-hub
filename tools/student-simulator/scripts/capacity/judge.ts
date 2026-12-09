// Chấm một lần chạy k6 và chọn mức VU phù hợp. Chỉ có hàm thuần để test được, không đọc file hay chạy tiến trình.

/** Phần cần dùng trong output/<run-id>.metrics.json do scenarios/mixed.ts ghi. */
export interface RunSummary {
  planned: number;
  uniqueStudentsReady: number;
  httpRps: number;
  technicalFailureRate: number | null;
  httpLatencyMs: Record<string, number>;
  apiFailureClasses: Record<string, number>;
  journeys: { attempts: number; outcomes: Record<string, number> };
  scale?: { levels: { technicalFailureRate: number | null; studentFailureRate: number | null; httpLatencyMs: Record<string, number> | null }[] };
  metrics: Record<string, { values: Record<string, number> }>;
}

export const LIMITS = { goodP95Ms: 1000, maxP95Ms: 2000, goodErrorRate: 0.01, maxErrorRate: 0.05 } as const;

export type Verdict = 'good' | 'near' | 'overload' | 'blocked' | 'review' | 'k6_limit' | 'stopped' | 'error';
/** Chỉ ba kết luận này nói được về sức chịu của hệ thống; các kết luận còn lại cần chạy lại. */
const conclusive: readonly Verdict[] = ['good', 'near', 'overload'];

export interface Measured {
  p95Ms: number | null;
  errorRate: number | null;
  rps: number;
  ready: number;
  completed: number;
  connectFailed: number;
}
export interface Judgement { verdict: Verdict; reason: string; warning: string | null; measured: Measured | null }

const worst = (...values: (number | null | undefined)[]): number | null => {
  const known = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  return known.length ? Math.max(...known) : null;
};
const percent = (rate: number): string => (rate * 100).toFixed(rate < 0.1 ? 1 : 0).replace('.', ',') + '%';

export function measure(summary: RunSummary): Measured {
  const hold = summary.scale?.levels[0];
  return {
    // Lấy số xấu hơn giữa toàn bài và lúc giữ tải: bài dừng sớm có thể chưa có số ở phần giữ tải.
    p95Ms: worst(summary.httpLatencyMs['p(95)'], hold?.httpLatencyMs?.['p(95)']),
    errorRate: worst(summary.technicalFailureRate, hold?.technicalFailureRate),
    rps: summary.httpRps,
    ready: summary.uniqueStudentsReady,
    completed: summary.journeys.outcomes.completed ?? 0,
    connectFailed: summary.metrics.api_connect_failed?.values.count ?? 0,
  };
}

export function judge(run: { exitCode: number; stopped: boolean; message: string | null }, summary: RunSummary | null): Judgement {
  const measured = summary ? measure(summary) : null;
  const result = (verdict: Verdict, reason: string, warning: string | null = null): Judgement => ({ verdict, reason, warning, measured });
  if (run.stopped || run.exitCode === 105) return result('stopped', 'Bạn đã dừng lần chạy này.');
  if (run.exitCode === 98) return result('k6_limit', 'Máy chạy k6 hết RAM, chưa kết luận được về VPS.');
  if (!summary || !measured || measured.p95Ms === null || measured.errorRate === null) {
    return result('error', run.message ?? 'k6 dừng với mã ' + run.exitCode + ' và không có số liệu.');
  }
  const { p95Ms, errorRate, connectFailed } = measured;
  const classes = summary.apiFailureClasses;
  const technical = ['timeout', 'network', 'server', 'auth', 'rate_limit', 'contract', 'identity']
    .reduce((sum, name) => sum + (classes[name] ?? 0), 0);
  if (errorRate > LIMITS.goodErrorRate && connectFailed * 2 >= technical) {
    return result('blocked', connectFailed + ' request không mở được kết nối. Nhiều khả năng do firewall hoặc giới hạn kết nối, không phải backend chậm.');
  }
  const slow = p95Ms > LIMITS.maxP95Ms;
  const failing = errorRate > LIMITS.maxErrorRate;
  if (slow || failing) {
    return result('overload', [slow && 'p95 vượt ' + LIMITS.maxP95Ms / 1000 + ' giây', failing && 'lỗi ' + percent(errorRate)]
      .filter(Boolean).join(', ') + '.');
  }
  if (run.exitCode !== 0) {
    const unreturned = summary.journeys.outcomes.blocked_return ?? 0;
    return result('review', unreturned
      ? unreturned + ' chuyến không được báo tới nơi. Kiểm tra máy IoT.'
      : 'API nhanh và ít lỗi, nhưng có ngưỡng khác không đạt (sinh viên hỏng hành trình hoặc không vào đủ). Xem log k6.');
  }
  // Mỗi VU phải đi được ít nhất một hành trình, nếu không tải thật thấp hơn số VU ghi trên bảng.
  const worked = summary.journeys.attempts - (summary.journeys.outcomes.insufficient_time ?? 0);
  const warning = worked < summary.planned * 0.8
    ? 'Chỉ có ' + worked + ' hành trình cho ' + summary.planned + ' sinh viên, tải thật có thể thấp hơn số VU.' : null;
  return p95Ms <= LIMITS.goodP95Ms && errorRate <= LIMITS.goodErrorRate
    ? result('good', 'Nhanh và ít lỗi.', warning)
    : result('near', 'Vẫn đạt nhưng đã gần giới hạn.', warning);
}

export interface Recommendation {
  /** Mức cao nhất được chấm "phù hợp" trước khi gặp mức sát ngưỡng hoặc quá tải đầu tiên. */
  suitable: number | null;
  near: number | null;
  overload: number | null;
  /** Các mức dưới điểm quá tải chưa có kết luận. */
  inconclusive: number[];
  /** Có mức cao hơn lại chấm tốt hơn mức thấp: số đo không ổn định, cần chạy lại. */
  inconsistent: boolean;
}
export function recommend(levels: { vus: number; verdict: Verdict }[]): Recommendation {
  const sorted = [...levels].sort((a, b) => a.vus - b.vus);
  const known = sorted.filter((level) => conclusive.includes(level.verdict));
  const firstBad = known.findIndex((level) => level.verdict !== 'good');
  const overload = known.find((level) => level.verdict === 'overload')?.vus ?? null;
  const rank = { good: 0, near: 1, overload: 2 } as Record<Verdict, number>;
  return {
    suitable: (firstBad === -1 ? known : known.slice(0, firstBad)).at(-1)?.vus ?? null,
    near: known.find((level) => level.verdict === 'near')?.vus ?? null,
    overload,
    inconclusive: sorted.filter((level) => !conclusive.includes(level.verdict) && (overload === null || level.vus < overload))
      .map((level) => level.vus),
    inconsistent: known.some((level, index) => index > 0 && rank[level.verdict] < rank[known[index - 1]!.verdict]),
  };
}

export interface Plan { levels: number[]; holdMinutes: number; loginsPerSecond: number; cooldownSeconds: number; accountPool: number; stopAtOverload: boolean }
export const DEFAULT_PLAN: Plan = {
  levels: [20, 50, 100, 200, 300, 500, 700, 1000, 1200],
  // bcrypt làm đăng nhập tốn CPU nhất, nên VU vào từ từ để đo lúc sử dụng chứ không đo cơn bão đăng nhập.
  holdMinutes: 5, loginsPerSecond: 4, cooldownSeconds: 60, accountPool: 2000, stopAtOverload: false,
};
export function parsePlan(raw: unknown): Plan {
  const input = { ...DEFAULT_PLAN, ...(typeof raw === 'object' && raw ? raw : {}) } as Record<keyof Plan, unknown>;
  const number = (name: keyof Plan, label: string, min: number, max: number): number => {
    const value = input[name];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new Error(label + ' phải từ ' + min + ' đến ' + max + '.');
    }
    return value;
  };
  const accountPool = Math.floor(number('accountPool', 'Số tài khoản', 1, 10_000));
  const levels = Array.isArray(input.levels) ? [...new Set(input.levels)].sort((a, b) => a - b) : [];
  if (!levels.length || levels.length > 20 || levels.some((level) => !Number.isInteger(level) || level < 1)) {
    throw new Error('Danh sách VU phải có 1–20 số nguyên dương.');
  }
  if (levels.at(-1) > accountPool) throw new Error('Mức ' + levels.at(-1) + ' VU vượt quá ' + accountPool + ' tài khoản trên VPS.');
  return {
    levels, accountPool, holdMinutes: number('holdMinutes', 'Thời gian giữ tải', 1, 60),
    loginsPerSecond: number('loginsPerSecond', 'Số đăng nhập mỗi giây', 0.5, 100),
    cooldownSeconds: number('cooldownSeconds', 'Thời gian nghỉ', 0, 900), stopAtOverload: input.stopAtOverload === true,
  };
}
export function rampSeconds(vus: number, plan: Plan): number { return Math.max(30, Math.ceil(vus / plan.loginsPerSecond)); }

/** Config k6 cho một mức: dùng hành vi của preset có sẵn, chỉ đổi quy mô và thời gian. */
export function levelConfig(base: Record<string, unknown>, vus: number, plan: Plan): Record<string, unknown> {
  const ramp = rampSeconds(vus, plan);
  const hold = Math.round(plan.holdMinutes * 60);
  return {
    ...base, students: vus, maxDuration: ramp + hold + 's',
    load: { ...(base.load as object), p95Ms: LIMITS.maxP95Ms, maxFailureRate: LIMITS.maxErrorRate,
      preAllocatedVUs: Math.min(5, vus), levels: [vus], rampDuration: ramp + 's', holdDuration: hold + 's' },
  };
}
/** Xoay vòng tài khoản để lần chạy sau không dính booking dở của lần trước. */
export function nextOffset(previous: { offset: number; vus: number } | null, vus: number, pool: number): number {
  const start = previous ? previous.offset + previous.vus : 0;
  return start + vus <= pool ? start : 0;
}
/** CPU cộng dồn cao nhất của mọi container, 100 = một nhân. Dòng: giờ,container,cpu%,ram. */
export function peakCpu(csv: string): number | null {
  const totals = new Map<string, number>();
  for (const line of csv.split('\n')) {
    const [time, , cpu] = line.split(',');
    const value = Number.parseFloat(cpu ?? '');
    if (time && Number.isFinite(value)) totals.set(time, (totals.get(time) ?? 0) + value);
  }
  return totals.size ? Math.round(Math.max(...totals.values())) : null;
}
