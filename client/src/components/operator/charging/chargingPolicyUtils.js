import {
  DEFAULT_POLICY_ID,
  getVietnamClockParts,
  resolveEffectivePolicyFromList,
} from '@e-mobile-hub/shared/charging/policy';
import { ChargingPolicyPriority } from '@e-mobile-hub/shared/domain/enum';

export const CLEAR_PAGE_SIZE = 5;

export const PRIORITIES = [
  {
    value: ChargingPolicyPriority.BATTERY_FIRST,
    label: 'Lowest battery first',
  },
  {
    value: ChargingPolicyPriority.DEPARTURE_FIRST,
    label: 'Scheduled departure first',
  },
  {
    value: ChargingPolicyPriority.FIFO,
    label: 'First come, first served — FIFO',
  },
];

export const PRIORITY_LABELS = {
  [ChargingPolicyPriority.BATTERY_FIRST]: 'Battery first',
  [ChargingPolicyPriority.DEPARTURE_FIRST]: 'Departure first',
  dispatch_first: 'Departure first',
  [ChargingPolicyPriority.FIFO]: 'FIFO',
};

export const VEHICLE_CATEGORY_SHORT = {
  E_BIKE: 'E-bike',
  E_MOPED: 'E-moped',
  E_MOTORCYCLE: 'E-moto',
};

export const pad = (n) => String(n).padStart(2, '0');

export function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  if (!Number.isFinite(h)) return 0;
  return h * 60 + (Number.isFinite(m) ? m : 0);
}

export function barMinuteIntervals(p) {
  const s = toMinutes(p.startTime);
  const e = toMinutes(p.endTime);
  if (s === e) return [[0, 1440]];
  return s < e ? [[s, e]] : [[s, 1440], [0, e]];
}

export function formatDays(days) {
  if (!Array.isArray(days) || days.length === 0) return 'No days';
  if (days.length === 7) return 'Every day';
  if (days.length === 5 && ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].every((d) => days.includes(d))) {
    return 'Mon–Fri';
  }
  if (days.length === 2 && days.includes('Sat') && days.includes('Sun')) {
    return 'Sat–Sun';
  }
  return days.join(', ');
}

export function resolveEffectivePolicyClient(policies, now, selectedHubId) {
  return (
    resolveEffectivePolicyFromList(policies, selectedHubId || undefined, now) ?? {
      id: DEFAULT_POLICY_ID,
      name: 'Default policy',
      priority: ChargingPolicyPriority.FIFO,
      minimumVehicleBatteryPercent: 30,
    }
  );
}

/**
 * Renders 24h timeline rows ONLY for ACTIVE policies applicable to `selectedHubId`
 * (Hub-scoped policies for `selectedHubId` + active Global policies + POL-001).
 * Policies belonging to other hubs are excluded instead of shown dimmed.
 */
export function buildPolicyTimelineSegments(activePolicies, now, selectedHubId) {
  const vnNow = getVietnamClockParts(now);

  const runsToday = (p) =>
    p.id === DEFAULT_POLICY_ID ||
    !Array.isArray(p.days) ||
    p.days.length === 0 ||
    p.days.includes(vnNow.day);

  const scopedPolicies = activePolicies.filter(
    (p) => !p.hubId || !selectedHubId || p.hubId === selectedHubId
  );

  const applicableToday = scopedPolicies.filter((p) => runsToday(p));

  const boundaries = new Set([0, 1440]);
  for (const p of applicableToday) {
    for (const [s, e] of barMinuteIntervals(p)) {
      boundaries.add(s);
      boundaries.add(e);
    }
  }
  const sortedPoints = [...boundaries].sort((a, b) => a - b);

  const winnerAt = (midMin) => {
    const customAtMinute = applicableToday.filter(
      (p) =>
        p.id !== DEFAULT_POLICY_ID &&
        barMinuteIntervals(p).some(([s, e]) => midMin >= s && midMin <= e)
    );
    if (customAtMinute.length > 0) {
      return resolveEffectivePolicyFromList(
        customAtMinute.map((p) => ({
          ...p,
          startTime: '00:00',
          endTime: '23:59',
          days: [],
        })),
        selectedHubId || undefined,
        now
      );
    }
    return scopedPolicies.find((p) => p.id === DEFAULT_POLICY_ID) ?? null;
  };

  return scopedPolicies.map((p) => {
    const intervals = barMinuteIntervals(p);
    if (!runsToday(p)) {
      return {
        policy: p,
        dimmed: true,
        dimReason: `Off today (${formatDays(p.days)})`,
        segments: intervals.map(([startMin, endMin]) => ({
          startMin,
          endMin,
          kind: 'muted',
        })),
      };
    }

    const segments = [];
    for (const [barStart, barEnd] of intervals) {
      for (let i = 0; i < sortedPoints.length - 1; i++) {
        const segStart = Math.max(barStart, sortedPoints[i]);
        const segEnd = Math.min(barEnd, sortedPoints[i + 1]);
        if (segEnd <= segStart) continue;
        const winner = winnerAt((segStart + segEnd) / 2);
        const kind = winner?.id === p.id ? 'effective' : 'overridden';
        const prev = segments[segments.length - 1];
        if (prev && prev.kind === kind && prev.endMin === segStart) {
          prev.endMin = segEnd;
        } else {
          segments.push({ startMin: segStart, endMin: segEnd, kind });
        }
      }
    }
    return { policy: p, dimmed: false, dimReason: '', segments };
  });
}
