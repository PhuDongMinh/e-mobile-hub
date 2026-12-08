import { ChargingPolicyPriority } from '../domain/enum.js';

export const DEFAULT_POLICY_ID = 'POL-001';
export const DEFAULT_POLICY_PRIORITY_RANK = 999;

export const POLICY_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const POLICY_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const CHARGER_OFFLINE_STATUSES = new Set(['MAINTENANCE', 'FAULTED', 'OFFLINE']);

export function isChargerOnline(status?: string | null): boolean {
  const normalized = String(status ?? '').trim().toUpperCase();
  return Boolean(normalized) && !CHARGER_OFFLINE_STATUSES.has(normalized);
}

export function normalizePolicyPriority(priority?: string | null): ChargingPolicyPriority {
  if (priority === 'dispatch_first' || priority === ChargingPolicyPriority.DEPARTURE_FIRST) {
    return ChargingPolicyPriority.DEPARTURE_FIRST;
  }
  if (priority === ChargingPolicyPriority.BATTERY_FIRST) {
    return ChargingPolicyPriority.BATTERY_FIRST;
  }
  return ChargingPolicyPriority.FIFO;
}

const vnClockFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Ho_Chi_Minh',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/**
 * Extracts Vietnam weekday ('Mon'..'Sun') and minutes of day (0..1439) in Asia/Ho_Chi_Minh (+07:00),
 * ensuring identical policy window evaluation on both server and client regardless of browser timezone.
 */
export function getVietnamClockParts(now: Date = new Date()): {
  day: string;
  minutesOfDay: number;
} {
  const parts = vnClockFormatter.formatToParts(now);
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return {
    day: weekday,
    minutesOfDay: hour * 60 + minute,
  };
}

export function parseHhmmToMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm ?? '').trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function getPolicyWindowDurationMinutes(startTime: string, endTime: string): number {
  const startMin = parseHhmmToMinutes(startTime);
  const endMin = parseHhmmToMinutes(endTime);
  if (startMin === null || endMin === null || startMin === endMin) return 1440;
  return startMin < endMin ? endMin - startMin : 1440 - startMin + endMin;
}

export function isPolicyInScheduleWindow(
  policy: { startTime: string; endTime: string; days?: readonly string[] | undefined },
  now: Date = new Date()
): boolean {
  const vn = getVietnamClockParts(now);
  if (Array.isArray(policy.days) && policy.days.length > 0 && !policy.days.includes(vn.day)) {
    return false;
  }
  const startMin = parseHhmmToMinutes(policy.startTime);
  const endMin = parseHhmmToMinutes(policy.endTime);
  if (startMin === null || endMin === null || startMin === endMin) return true;
  if (startMin < endMin) {
    return vn.minutesOfDay >= startMin && vn.minutesOfDay <= endMin;
  }
  return vn.minutesOfDay >= startMin || vn.minutesOfDay <= endMin;
}

export interface PolicyScheduleCandidate {
  id: string;
  hubId?: string | null | undefined;
  isActive: boolean;
  priorityRank?: number | null | undefined;
  startTime: string;
  endTime: string;
  days?: string[] | undefined;
  updatedAt?: Date | string | undefined;
}

export function parsePolicyIdNumber(id: string): number {
  const m = /(\d+)$/.exec(String(id ?? ''));
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

export function sortPoliciesByPriorityRank<T extends PolicyScheduleCandidate>(policies: T[]): T[] {
  return [...policies].sort((a, b) => {
    const aActive = a.id === DEFAULT_POLICY_ID || a.isActive;
    const bActive = b.id === DEFAULT_POLICY_ID || b.isActive;
    if (aActive !== bActive) return aActive ? -1 : 1;

    if (aActive) {
      if (a.id === DEFAULT_POLICY_ID && b.id !== DEFAULT_POLICY_ID) return 1;
      if (b.id === DEFAULT_POLICY_ID && a.id !== DEFAULT_POLICY_ID) return -1;

      const aIsHub = Boolean(a.hubId);
      const bIsHub = Boolean(b.hubId);
      if (aIsHub !== bIsHub) return aIsHub ? -1 : 1;

      if (aIsHub && bIsHub && a.hubId !== b.hubId) {
        return String(a.hubId).localeCompare(String(b.hubId));
      }

      const rankA = a.priorityRank ?? DEFAULT_POLICY_PRIORITY_RANK - 1;
      const rankB = b.priorityRank ?? DEFAULT_POLICY_PRIORITY_RANK - 1;
      if (rankA !== rankB) return rankA - rankB;
    }

    const numDiff = parsePolicyIdNumber(a.id) - parsePolicyIdNumber(b.id);
    return numDiff !== 0 ? numDiff : a.id.localeCompare(b.id);
  });
}

function compareWithinScope<T extends PolicyScheduleCandidate>(a: T, b: T): number {
  const rankA = a.priorityRank ?? DEFAULT_POLICY_PRIORITY_RANK - 1;
  const rankB = b.priorityRank ?? DEFAULT_POLICY_PRIORITY_RANK - 1;
  if (rankA !== rankB) return rankA - rankB;

  const durA = getPolicyWindowDurationMinutes(a.startTime, a.endTime);
  const durB = getPolicyWindowDurationMinutes(b.startTime, b.endTime);
  if (durA !== durB) return durA - durB;

  const tsA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
  const tsB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
  return tsB - tsA;
}

/**
 * Resolves the effective SmartChargingPolicy using 2-tier scoped priority (Option 1):
 *   1. Tier 1 — Active Hub-scoped policies matching `hubId` + Vietnam schedule window (lowest `priorityRank` wins).
 *   2. Tier 2 — Active Global policies (`hubId === null`, excluding POL-001) matching schedule window (lowest `priorityRank` wins).
 *   3. Tier 3 — Default Policy POL-001 (bottom priorityRank 999).
 */
export function resolveEffectivePolicyFromList<T extends PolicyScheduleCandidate>(
  policies: T[],
  hubId?: string,
  now: Date = new Date()
): T | null {
  const activeCustomInWindow = policies
    .filter((p) => p.id !== DEFAULT_POLICY_ID && p.isActive)
    .filter((p) => isPolicyInScheduleWindow(p, now));

  if (hubId !== undefined && hubId !== '') {
    const hubMatching = activeCustomInWindow.filter((p) => p.hubId === hubId);
    if (hubMatching.length > 0) {
      hubMatching.sort(compareWithinScope);
      return hubMatching[0]!;
    }
  }

  const globalMatching = activeCustomInWindow.filter((p) => !p.hubId);
  if (globalMatching.length > 0) {
    globalMatching.sort(compareWithinScope);
    return globalMatching[0]!;
  }

  return policies.find((p) => p.id === DEFAULT_POLICY_ID) ?? null;
}
