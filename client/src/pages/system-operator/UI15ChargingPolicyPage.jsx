import { useCallback, useEffect, useMemo, useState } from 'react';
import { estimateBatterySocProgress } from '@e-mobile-hub/shared/charging/physics';
import {
  DEFAULT_POLICY_ID,
  POLICY_DAYS,
  POLICY_TIME_PATTERN,
  getVietnamClockParts,
  isPolicyInScheduleWindow,
  normalizePolicyPriority,
  resolveEffectivePolicyFromList,
  sortPoliciesByPriorityRank,
} from '@e-mobile-hub/shared/charging/policy';
import {
  ChargingPolicyPriority,
  SmartChargingPolicyStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import { Button, Card, Confirm, Field, PageHeader, Tag, Toast, inputClass } from '../../components/operator/NetworkParts.jsx';
import useSocketRefresh from '../../hooks/useSocketRefresh.js';
import { getSession } from '../../services/authService.js';
import {
  activateChargingPolicy,
  cancelFleetQueueItem,
  clearChargingBay,
  createChargingPolicy,
  deactivateChargingPolicy,
  deleteChargingPolicy,
  enqueueFleetVehiclesBatch,
  fetchChargingPolicyDetailsList,
  fetchFleetChargingQueue,
  plugInFleetQueueBatch,
  plugInFleetQueueItem,
  stopFleetQueueItem,
  updateChargingPolicy,
} from '../../services/chargingService.js';
import { refreshNetwork, useNetwork } from '../../services/networkService.js';
import { simNowMs, useSimClock } from '../../services/clockService.js';
import { act } from '../../services/soStore.js';

const CLEAR_PAGE_SIZE = 5;

const PRIORITIES = [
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

const PRIORITY_LABELS = {
  [ChargingPolicyPriority.BATTERY_FIRST]: 'Battery first',
  [ChargingPolicyPriority.DEPARTURE_FIRST]: 'Departure first',
  dispatch_first: 'Departure first',
  [ChargingPolicyPriority.FIFO]: 'FIFO',
};

const VEHICLE_CATEGORY_SHORT = {
  E_BIKE: 'E-bike',
  E_MOPED: 'E-moped',
  E_MOTORCYCLE: 'E-moto',
};

const pad = (n) => String(n).padStart(2, '0');

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  if (!Number.isFinite(h)) return 0;
  return h * 60 + (Number.isFinite(m) ? m : 0);
}

function barMinuteIntervals(p) {
  const s = toMinutes(p.startTime);
  const e = toMinutes(p.endTime);
  if (s === e) return [[0, 1440]];
  return s < e ? [[s, e]] : [[s, 1440], [0, e]];
}

function formatDays(days) {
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

function resolveEffectivePolicyClient(policies, now, selectedHubId) {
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
 * Renders 24h timeline rows ONLY for currently ACTIVE policies:
 *   - 'effective': active policy currently winning at that interval
 *   - 'overridden': active policy applicable today/hub, overridden by a higher priorityRank policy
 *   - 'muted': active policy disabled for today's weekday or assigned to a different hub
 */
function buildPolicyTimelineSegments(activePolicies, now, selectedHubId, hubsById) {
  const vnNow = getVietnamClockParts(now);

  const runsToday = (p) =>
    p.id === DEFAULT_POLICY_ID ||
    !Array.isArray(p.days) ||
    p.days.length === 0 ||
    p.days.includes(vnNow.day);

  const scopeMatches = (p) => !p.hubId || (selectedHubId && p.hubId === selectedHubId);

  const applicableToday = activePolicies.filter((p) => runsToday(p) && scopeMatches(p));

  const boundaries = new Set([0, 1440]);
  for (const p of applicableToday) {
    for (const [s, e] of barMinuteIntervals(p)) {
      boundaries.add(s);
      boundaries.add(e);
    }
  }
  const sortedPoints = [...boundaries].sort((a, b) => a - b);

  // Pick winning policy at a specific minute-of-day on today's VN weekday using strict priorityRank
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
    return activePolicies.find((p) => p.id === DEFAULT_POLICY_ID) ?? null;
  };

  return activePolicies.map((p) => {
    const intervals = barMinuteIntervals(p);
    const todayOk = runsToday(p);
    const hubOk = scopeMatches(p);
    if (!todayOk || !hubOk) {
      const dimReason = !hubOk
        ? `Applies to ${hubsById.get(p.hubId)?.name ?? p.hubId}`
        : `Off today (${formatDays(p.days)})`;
      return {
        policy: p,
        dimmed: true,
        dimReason,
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

// --------------------------------------------------------------------------- SO-05A / SO-05B · Edit policy

function PolicyEditor({ policy, hubs, onClose, onSaved }) {
  const isNew = !policy;
  const [form, setForm] = useState(() =>
    policy
      ? {
          name: policy.name ?? '',
          hubId: policy.hubId ?? '',
          startTime: policy.startTime ?? '00:00',
          endTime: policy.endTime ?? '23:59',
          days: Array.isArray(policy.days) ? [...policy.days] : [...POLICY_DAYS],
          priority: normalizePolicyPriority(policy.priority),
          minimumVehicleBatteryPercent: policy.minimumVehicleBatteryPercent ?? 30,
        }
      : {
          name: '',
          hubId: '',
          startTime: '16:30',
          endTime: '20:30',
          days: [...POLICY_DAYS],
          priority: ChargingPolicyPriority.BATTERY_FIRST,
          minimumVehicleBatteryPercent: 30,
        }
  );
  const [saving, setSaving] = useState(false);
  const [confirmActivate, setConfirmActivate] = useState(false);
  const [apiError, setApiError] = useState(null);

  const set = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    setApiError(null);
  };

  const errors = {};
  if (!form.name.trim()) errors.name = 'Give the policy a name.';
  if (!POLICY_TIME_PATTERN.test(form.startTime)) errors.startTime = 'Use HH:mm format.';
  if (!POLICY_TIME_PATTERN.test(form.endTime)) {
    errors.endTime = 'Use HH:mm format.';
  } else if (form.startTime === form.endTime) {
    errors.endTime = 'Start and end time cannot match (use 00:00–23:59 for 24h).';
  }
  if (!form.days.length) errors.days = 'Select at least one active day.';
  const minBat = Number(form.minimumVehicleBatteryPercent);
  if (!Number.isInteger(minBat) || minBat < 0 || minBat > 100) {
    errors.minimumVehicleBatteryPercent = 'Enter an integer from 0 to 100.';
  }
  const valid = Object.keys(errors).length === 0;

  const toggleDay = (day) => {
    const exists = form.days.includes(day);
    const nextDays = exists
      ? form.days.filter((d) => d !== day)
      : POLICY_DAYS.filter((d) => d === day || form.days.includes(d));
    set({ days: nextDays });
  };

  const handleSubmit = async (shouldActivate) => {
    if (!valid) return;
    setSaving(true);
    setApiError(null);
    const payload = {
      name: form.name.trim(),
      hubId: form.hubId || null,
      startTime: form.startTime,
      endTime: form.endTime,
      days: form.days,
      priority: form.priority,
      minimumVehicleBatteryPercent: Number(form.minimumVehicleBatteryPercent),
    };
    try {
      const saved = isNew
        ? await createChargingPolicy(payload)
        : await updateChargingPolicy(policy.id, payload);
      if (shouldActivate && !saved.isActive) {
        await activateChargingPolicy(saved.id);
      }
      act({
        module: 'Smart charging',
        action: isNew ? 'Created charging policy' : 'Updated charging policy',
        target: saved.id,
        detail: `${payload.name} · ${payload.startTime}–${payload.endTime} · ${payload.priority}${shouldActivate ? ' (activated)' : ''}`,
      });
      setConfirmActivate(false);
      await onSaved(
        shouldActivate ? `${payload.name} saved and activated` : `${payload.name} saved`
      );
    } catch (err) {
      setApiError(err?.message || 'Failed to save smart charging policy.');
    } finally {
      setSaving(false);
    }
  };

  const scopeHub = hubs.find((h) => h.id === form.hubId);

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title={isNew ? 'New charging policy' : `Edit policy — ${policy.name}`}
        meta={
          policy?.isActive
            ? `Active · Priority #${policy.priorityRank ?? '—'} (drag rows in list to reorder)`
            : 'Inactive · receives next priority rank automatically upon activation'
        }
      />
      {apiError && <Toast>{apiError}</Toast>}
      <div className="flex flex-col items-start gap-3 lg:flex-row">
        <Card className="flex w-full min-w-0 flex-1 flex-col gap-5 p-5">
          <div className="flex flex-wrap gap-4">
            <Field label="Policy name" error={errors.name}>
              <input
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
                placeholder="e.g. Evening Peak Priority"
                className={`${inputClass(errors.name)} w-full min-w-[260px] max-w-[380px]`}
              />
            </Field>
            <Field label="Hub scope" hint="Optional: limit policy to one hub">
              <select
                value={form.hubId}
                onChange={(e) => set({ hubId: e.target.value })}
                className={`${inputClass()} w-64`}
              >
                <option value="">All hubs (network-wide)</option>
                {hubs.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.code ?? h.id} · {h.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="flex flex-wrap gap-4">
            <Field label="Start time (HH:mm)" error={errors.startTime}>
              <input
                type="time"
                step="60"
                value={form.startTime}
                onChange={(e) => set({ startTime: e.target.value })}
                className={`${inputClass(errors.startTime)} w-36`}
              />
            </Field>
            <Field
              label="End time (HH:mm)"
              error={errors.endTime}
              hint={
                form.startTime === form.endTime
                  ? 'Use 00:00–23:59 for full 24 hours'
                  : form.startTime > form.endTime
                    ? 'Cross-midnight schedule'
                    : 'Same-day schedule'
              }
            >
              <input
                type="time"
                step="60"
                value={form.endTime}
                onChange={(e) => set({ endTime: e.target.value })}
                className={`${inputClass(errors.endTime)} w-36`}
              />
            </Field>
          </div>

          <Field label="Active days" error={errors.days}>
            <div className="flex flex-wrap gap-1.5">
              {POLICY_DAYS.map((day) => {
                const selected = form.days.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    className={`rounded-full px-3 py-[5px] text-[13px] ${
                      selected ? 'bg-so-inverse text-white' : 'border border-so-border-strong bg-white'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </Field>

          <Field label="Queue strategy (vehicle ranking within hub)">
            <select
              value={form.priority}
              onChange={(e) => set({ priority: e.target.value })}
              className={`${inputClass()} max-w-[440px]`}
            >
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="Auto-charge battery threshold (%)"
            error={errors.minimumVehicleBatteryPercent}
          >
            <input
              type="number"
              min={0}
              max={100}
              value={form.minimumVehicleBatteryPercent}
              onChange={(e) =>
                set({
                  minimumVehicleBatteryPercent: e.target.value === '' ? '' : Number(e.target.value),
                })
              }
              className={`${inputClass(errors.minimumVehicleBatteryPercent)} w-36`}
            />
          </Field>
        </Card>

        <Card className="w-full shrink-0 p-4 lg:w-[340px]">
          <p className="mb-2 text-[11px] leading-4 font-semibold tracking-[0.6px] text-so-text-secondary uppercase">
            Preview
          </p>
          <p className="text-[13px] font-medium">{form.name || 'Untitled policy'}</p>
          <p className="mb-3 text-xs text-so-text-secondary">
            {form.startTime}–{form.endTime} · {formatDays(form.days)} ·{' '}
            {scopeHub ? scopeHub.name : 'All hubs'}
          </p>
          <div className="flex flex-col gap-1.5">
            <span className="w-fit rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
              Strategy: {PRIORITY_LABELS[form.priority] ?? form.priority}
            </span>
            <span className="w-fit rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
              Threshold: below {form.minimumVehicleBatteryPercent}% SoC
            </span>
            <span className="w-fit rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
              Concurrency: dynamic power sharing
            </span>
          </div>
        </Card>
      </div>

      <Card className="flex flex-wrap items-center gap-2 px-4 py-2.5">
        <p className="flex-1 text-xs text-so-text-muted">
          {valid ? 'Ready to save to PostgreSQL.' : 'Fix the highlighted fields to save.'}
        </p>
        <Button variant="ghost" disabled={saving} onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!valid || saving} onClick={() => handleSubmit(false)}>
          {isNew ? 'Save policy' : 'Save changes'}
        </Button>
        {!policy?.isActive && (
          <Button variant="primary" disabled={!valid || saving} onClick={() => setConfirmActivate(true)}>
            Save & activate
          </Button>
        )}
      </Card>

      {confirmActivate && (
        <Confirm
          title={`Activate ${form.name}?`}
          confirmLabel="Activate"
          onCancel={() => setConfirmActivate(false)}
          onConfirm={() => handleSubmit(true)}
        >
          {form.name} will become ACTIVE for {form.startTime}–{form.endTime} ({formatDays(form.days)}) and take the next rank above POL-001. You can drag it higher afterwards.
        </Confirm>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- SO-05 · Smart charging policies

export default function UI15ChargingPolicyPage({ hubOperatorMode = false }) {
  const network = useNetwork();
  const managedHubId = hubOperatorMode ? getSession()?.user?.managedHubId ?? '' : '';
  const [policies, setPolicies] = useState([]);
  const [loadingPolicies, setLoadingPolicies] = useState(true);
  const [policyError, setPolicyError] = useState(null);
  const [editing, setEditing] = useState(null); // policy id | 'new'
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [toast, setToast] = useState(null);
  const [togglingId, setTogglingId] = useState(null);
  const [showInactive, setShowInactive] = useState(false);

  // Drag & drop priorityRank state
  const [draggedPolicyId, setDraggedPolicyId] = useState(null);
  const [dragOverPolicyId, setDragOverPolicyId] = useState(null);

  const { nowMs: simClockMs } = useSimClock(1000);
  const [selectedHubId, setSelectedHubId] = useState(managedHubId);
  const [queueData, setQueueData] = useState(null);
  const [liveNowMs, setLiveNowMs] = useState(() => simNowMs());
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState(null);
  const [queueBusyId, setQueueBusyId] = useState(null);

  // Clear bay pagination (< > 5 rows/page)
  const [clearPage, setClearPage] = useState(1);

  // Mass Enqueue state
  const [showEnqueue, setShowEnqueue] = useState(false);
  const [enqueueSearch, setEnqueueSearch] = useState('');
  const [selectedVehicleIds, setSelectedVehicleIds] = useState([]);
  const [enqueueForce, setEnqueueForce] = useState(false);
  const [enqueuing, setEnqueuing] = useState(false);

  // Mass Plug-in state
  const [selectedReadyCodes, setSelectedReadyCodes] = useState([]);
  const [batchPlugging, setBatchPlugging] = useState(false);

  const flash = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2800);
  }, []);

  const loadPolicies = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoadingPolicies(true);
    setPolicyError(null);
    try {
      const items = await fetchChargingPolicyDetailsList();
      setPolicies(sortPoliciesByPriorityRank(items));
    } catch (err) {
      if (!silent) setPolicyError(err?.message || 'Unable to load smart charging policies.');
    } finally {
      if (!silent) setLoadingPolicies(false);
    }
  }, []);

  useEffect(() => {
    loadPolicies();
  }, [loadPolicies]);

  const hubs = useMemo(() => network?.hubs ?? [], [network]);
  const hubsById = useMemo(() => new Map(hubs.map((h) => [h.id, h])), [hubs]);

  useEffect(() => {
    if (managedHubId) {
      if (selectedHubId !== managedHubId) setSelectedHubId(managedHubId);
      return;
    }
    if (!selectedHubId && hubs.length > 0) {
      const candidate =
        [...hubs]
          .filter((h) => h.portsTotal)
          .sort((a, b) => a.portsOnline / a.portsTotal - b.portsOnline / b.portsTotal)[0] ?? hubs[0];
      if (candidate?.id) setSelectedHubId(candidate.id);
    }
  }, [hubs, selectedHubId, managedHubId]);

  const loadQueue = useCallback(async (hubId, { silent = false } = {}) => {
    if (!hubId) return;
    if (!silent) setQueueLoading(true);
    setQueueError(null);
    try {
      const data = await fetchFleetChargingQueue(hubId);
      setQueueData(data);
    } catch (err) {
      if (!silent) setQueueError(err?.message || 'Unable to load hub charging queue.');
    } finally {
      if (!silent) setQueueLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedHubId) {
      setClearPage(1);
      setSelectedReadyCodes([]);
      loadQueue(selectedHubId);
    }
  }, [selectedHubId, loadQueue]);

  const hasActiveCharging = useMemo(
    () => (queueData?.items ?? []).some((i) => i.status === 'CHARGING'),
    [queueData]
  );

  useEffect(() => {
    if (!hasActiveCharging) return;
    setLiveNowMs(simNowMs());
    const id = setInterval(() => setLiveNowMs(simNowMs()), 1000);
    return () => clearInterval(id);
  }, [hasActiveCharging]);

  useSocketRefresh(
    [
      SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED,
      SOCKET_EVENTS.CHARGING_FLEET_COMPLETED,
      SOCKET_EVENTS.CHARGING_POLICY_UPDATED,
      SOCKET_EVENTS.CHARGING_UPDATED,
      SOCKET_EVENTS.CHARGING_STATION_STATUS_CHANGED,
    ],
    () => {
      loadPolicies({ silent: true });
      if (selectedHubId) loadQueue(selectedHubId, { silent: true });
    }
  );

  const eligibleHubVehicles = useMemo(() => {
    if (!network?.vehicles || !selectedHubId) return [];
    const queuedVehicleIds = new Set((queueData?.items ?? []).map((i) => i.vehicleId));
    return network.vehicles
      .filter(
        (v) =>
          v.hubId === selectedHubId &&
          v.status !== 'IN_USE' &&
          v.status !== 'CHARGING' &&
          v.status !== 'RESERVED' &&
          v.status !== 'MAINTENANCE' &&
          !queuedVehicleIds.has(v.id)
      )
      .sort((a, b) => (a.battery ?? 100) - (b.battery ?? 100));
  }, [network, selectedHubId, queueData]);

  const filteredEnqueueVehicles = useMemo(() => {
    const q = enqueueSearch.trim().toLowerCase();
    if (!q) return eligibleHubVehicles;
    return eligibleHubVehicles.filter(
      (v) =>
        String(v.code ?? '').toLowerCase().includes(q) ||
        String(v.kind ?? '').toLowerCase().includes(q)
    );
  }, [eligibleHubVehicles, enqueueSearch]);

  useEffect(() => {
    const eligibleSet = new Set(eligibleHubVehicles.map((v) => v.id));
    setSelectedVehicleIds((prev) => prev.filter((id) => eligibleSet.has(id)));
  }, [eligibleHubVehicles]);

  const activePolicies = useMemo(
    () =>
      policies.filter(
        (p) => p.isDefault || p.id === DEFAULT_POLICY_ID || p.isActive || p.status === SmartChargingPolicyStatus.ACTIVE
      ),
    [policies]
  );

  const inactivePolicies = useMemo(
    () =>
      policies.filter(
        (p) => !p.isDefault && p.id !== DEFAULT_POLICY_ID && !p.isActive && p.status !== SmartChargingPolicyStatus.ACTIVE
      ),
    [policies]
  );

  const activeCustomPolicies = useMemo(
    () => activePolicies.filter((p) => !p.isDefault && p.id !== DEFAULT_POLICY_ID),
    [activePolicies]
  );

  const handleReorderDrop = async (targetPolicy) => {
    if (hubOperatorMode || !draggedPolicyId || draggedPolicyId === targetPolicy.id) {
      setDraggedPolicyId(null);
      setDragOverPolicyId(null);
      return;
    }
    const draggedPolicy = activeCustomPolicies.find((p) => p.id === draggedPolicyId);
    const targetRank = targetPolicy.priorityRank;
    setDraggedPolicyId(null);
    setDragOverPolicyId(null);
    if (!draggedPolicy || !targetRank) return;

    // Optimistic reorder in local state before saving atomic auto-shift to PostgreSQL
    const reordered = activeCustomPolicies.filter((p) => p.id !== draggedPolicy.id);
    const targetIndex = activeCustomPolicies.findIndex((p) => p.id === targetPolicy.id);
    if (targetIndex < 0) return;
    reordered.splice(targetIndex, 0, draggedPolicy);
    const optimisticActive = [
      ...reordered.map((p, idx) => ({ ...p, priorityRank: idx + 1 })),
      ...activePolicies.filter((p) => p.isDefault || p.id === DEFAULT_POLICY_ID),
    ];
    setPolicies(sortPoliciesByPriorityRank([...optimisticActive, ...inactivePolicies]));

    try {
      await updateChargingPolicy(draggedPolicy.id, { priorityRank: targetRank });
      await loadPolicies({ silent: true });
      if (selectedHubId) await loadQueue(selectedHubId, { silent: true });
      flash(`${draggedPolicy.name} moved to rank #${targetRank}`);
    } catch (err) {
      flash(err?.message || 'Could not reorder policy priority.');
      await loadPolicies({ silent: true });
    }
  };

  const handleToggleActive = async (policy) => {
    setTogglingId(policy.id);
    try {
      if (policy.isActive) {
        await deactivateChargingPolicy(policy.id);
        act({ module: 'Smart charging', action: 'Deactivated policy', target: policy.id, detail: policy.name });
        flash(`${policy.name} deactivated`);
      } else {
        await activateChargingPolicy(policy.id);
        act({ module: 'Smart charging', action: 'Activated policy', target: policy.id, detail: policy.name });
        flash(`${policy.name} activated`);
      }
      await loadPolicies();
      if (selectedHubId) await loadQueue(selectedHubId);
    } catch (err) {
      flash(err?.message || 'Could not update policy status.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeletePolicy = async () => {
    if (!deleteTarget) return;
    try {
      await deleteChargingPolicy(deleteTarget.id);
      act({ module: 'Smart charging', action: 'Deleted policy', target: deleteTarget.id, detail: deleteTarget.name });
      flash(`${deleteTarget.name} deleted`);
      setDeleteTarget(null);
      await loadPolicies();
      if (selectedHubId) await loadQueue(selectedHubId);
    } catch (err) {
      flash(err?.message || 'Could not delete policy.');
    }
  };

  const handlePlugIn = async (item) => {
    setQueueBusyId(item.sessionId);
    try {
      await plugInFleetQueueItem(item.sessionId);
      act({ module: 'Smart charging', action: 'Plugged in fleet vehicle', target: item.sessionId, detail: `${item.vehicleCode} at ${item.chargerCode}` });
      await Promise.all([loadQueue(selectedHubId), refreshNetwork().catch(() => {})]);
      flash(`${item.vehicleCode} plugged in at ${item.chargerCode}`);
    } catch (err) {
      flash(err?.message || 'Could not plug in vehicle.');
    } finally {
      setQueueBusyId(null);
    }
  };

  const handleBatchPlugIn = async () => {
    if (!selectedHubId) return;
    const readyItems = (queueData?.items ?? []).filter((i) => i.status === 'PENDING' && i.canPlugInNow);
    const targetIds =
      selectedReadyCodes.length > 0
        ? selectedReadyCodes
        : readyItems.map((i) => i.sessionId);
    if (targetIds.length === 0) return;

    setBatchPlugging(true);
    try {
      const res = await plugInFleetQueueBatch({ hubId: selectedHubId, sessionIds: targetIds });
      const okCount = res?.pluggedIn?.length ?? 0;
      const skipCount = res?.skipped?.length ?? 0;
      setSelectedReadyCodes([]);
      await Promise.all([loadQueue(selectedHubId), refreshNetwork().catch(() => {})]);
      flash(
        skipCount > 0
          ? `Plugged in ${okCount} vehicle(s) · ${skipCount} skipped`
          : `Plugged in ${okCount} vehicle(s)`
      );
    } catch (err) {
      flash(err?.message || 'Batch plug-in failed.');
    } finally {
      setBatchPlugging(false);
    }
  };

  const handleStop = async (item) => {
    setQueueBusyId(item.sessionId);
    try {
      const res = await stopFleetQueueItem(item.sessionId);
      act({ module: 'Smart charging', action: 'Stopped fleet charging', target: item.sessionId, detail: `${item.vehicleCode} · final ${res?.finalBattery ?? item.currentBattery}%` });
      await Promise.all([loadQueue(selectedHubId), refreshNetwork().catch(() => {})]);
      flash(`${item.vehicleCode} completed (${res?.finalBattery ?? item.currentBattery}%)`);
    } catch (err) {
      flash(err?.message || 'Could not stop charging session.');
    } finally {
      setQueueBusyId(null);
    }
  };

  const handleCancelQueue = async (item) => {
    setQueueBusyId(item.sessionId);
    try {
      await cancelFleetQueueItem(item.sessionId);
      act({ module: 'Smart charging', action: 'Removed from charging queue', target: item.sessionId, detail: item.vehicleCode });
      await Promise.all([loadQueue(selectedHubId), refreshNetwork().catch(() => {})]);
      flash(`${item.vehicleCode} removed from queue`);
    } catch (err) {
      flash(err?.message || 'Could not remove queue item.');
    } finally {
      setQueueBusyId(null);
    }
  };

  const handleClearBay = async (bay) => {
    setQueueBusyId(`clear:${bay.chargerId}`);
    try {
      await clearChargingBay(bay.chargerId);
      act({ module: 'Smart charging', action: 'Cleared charging bay', target: bay.chargerCode, detail: `Moved ${bay.vehicleCode} out of ${bay.slotNumber}` });
      await Promise.all([loadQueue(selectedHubId), refreshNetwork().catch(() => {})]);
      flash(`Bay ${bay.slotNumber} (${bay.chargerCode}) cleared`);
    } catch (err) {
      flash(err?.message || 'Could not clear charging bay.');
    } finally {
      setQueueBusyId(null);
    }
  };

  const handleBatchEnqueueSubmit = async (e) => {
    e.preventDefault();
    if (!selectedHubId || selectedVehicleIds.length === 0) return;
    setEnqueuing(true);
    try {
      const res = await enqueueFleetVehiclesBatch({
        hubId: selectedHubId,
        vehicleIds: selectedVehicleIds,
        force: enqueueForce,
      });
      const okCount = res?.enqueued?.length ?? 0;
      const skipCount = res?.skipped?.length ?? 0;
      act({
        module: 'Smart charging',
        action: 'Batch queued fleet vehicles',
        target: selectedHubId,
        detail: `${okCount} queued${enqueueForce ? ' · forced' : ''}${skipCount ? ` · ${skipCount} skipped` : ''}`,
      });
      setShowEnqueue(false);
      setEnqueueSearch('');
      setSelectedVehicleIds([]);
      setEnqueueForce(false);
      await Promise.all([loadQueue(selectedHubId), refreshNetwork().catch(() => {})]);
      flash(
        skipCount > 0
          ? `Queued ${okCount} vehicle(s) · ${skipCount} skipped (${res.skipped[0]?.reason ?? ''})`
          : `Queued ${okCount} vehicle(s)`
      );
    } catch (err) {
      flash(err?.message || 'Failed to queue selected vehicles.');
    } finally {
      setEnqueuing(false);
    }
  };

  if (editing && !hubOperatorMode) {
    return (
      <PolicyEditor
        policy={editing === 'new' ? null : policies.find((p) => p.id === editing)}
        hubs={hubs}
        onClose={() => setEditing(null)}
        onSaved={async (msg) => {
          setEditing(null);
          await loadPolicies();
          if (selectedHubId) await loadQueue(selectedHubId);
          flash(msg);
        }}
      />
    );
  }

  const now = new Date(simClockMs);
  const vnNow = getVietnamClockParts(now);
  const hour = vnNow.minutesOfDay / 60;
  const pct = (h) => `${(h / 24) * 100}%`;
  const pctMin = (m) => `${(m / 1440) * 100}%`;

  const timelineRows = buildPolicyTimelineSegments(activePolicies, now, selectedHubId, hubsById);

  const selectedHub = hubsById.get(selectedHubId) ?? null;
  const effectivePolicy =
    queueData?.appliedPolicy ?? resolveEffectivePolicyClient(policies, now, selectedHubId);
  const queueItems = queueData?.items ?? [];
  const readyItems = queueItems.filter((i) => i.status === 'PENDING' && i.canPlugInNow);
  const recommendedItem = queueItems.find(
    (i) => i.sessionId === queueData?.recommendedNextSessionId
  );

  // Clear bay 5-row pagination (< >)
  const baysAwaitingClear = queueData?.baysAwaitingClear ?? [];
  const totalClearPages = Math.max(1, Math.ceil(baysAwaitingClear.length / CLEAR_PAGE_SIZE));
  const safeClearPage = Math.min(clearPage, totalClearPages);
  const visibleClearBays = baysAwaitingClear.slice(
    (safeClearPage - 1) * CLEAR_PAGE_SIZE,
    safeClearPage * CLEAR_PAGE_SIZE
  );

  const allFilteredSelected =
    filteredEnqueueVehicles.length > 0 &&
    filteredEnqueueVehicles.every((v) => selectedVehicleIds.includes(v.id));

  const toggleSelectAllEnqueue = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredEnqueueVehicles.map((v) => v.id));
      setSelectedVehicleIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setSelectedVehicleIds((prev) => [
        ...new Set([...prev, ...filteredEnqueueVehicles.map((v) => v.id)]),
      ]);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title={hubOperatorMode ? 'Hub fleet charging' : 'Smart charging'}
        meta={hubOperatorMode && selectedHub ? `${selectedHub.code ?? selectedHub.id} · ${selectedHub.name}` : ''}
        actions={
          !hubOperatorMode ? (
            <Button variant="primary" onClick={() => setEditing('new')}>
              New policy
            </Button>
          ) : null
        }
      />

      {policyError && <Toast>{policyError}</Toast>}

      <div className="flex flex-col items-start gap-3 xl:flex-row">
        <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
          <Card className="overflow-hidden">
            <div className="flex items-center px-4 py-3">
              <div className="flex-1">
                <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">
                  Active policies
                </h3>
                {!hubOperatorMode && activeCustomPolicies.length > 1 && (
                  <p className="text-[11px] text-so-text-muted">
                    Drag rows to reorder precedence (#1 overrides lower ranks)
                  </p>
                )}
              </div>
              <span className="text-xs text-so-text-muted">
                {loadingPolicies
                  ? 'Loading…'
                  : `${activePolicies.length} active · ${inactivePolicies.length} inactive`}
              </span>
            </div>

            {!loadingPolicies && activePolicies.length === 0 && (
              <p className="border-t border-so-border px-4 py-3 text-[13px] text-so-text-muted">
                No active smart charging policies configured.
              </p>
            )}

            {activePolicies.map((p) => {
              const isDefault = p.isDefault || p.id === DEFAULT_POLICY_ID;
              const scopeHub = p.hubId ? hubsById.get(p.hubId) : null;
              const canDrag = !hubOperatorMode && !isDefault;
              const isDropTarget = dragOverPolicyId === p.id && draggedPolicyId !== p.id;
              const offScheduleNow = !isDefault && !isPolicyInScheduleWindow(p, now);

              return (
                <div
                  key={p.id}
                  draggable={canDrag}
                  onDragStart={
                    canDrag
                      ? (e) => {
                          setDraggedPolicyId(p.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }
                      : undefined
                  }
                  onDragOver={
                    canDrag
                      ? (e) => {
                          e.preventDefault();
                          if (dragOverPolicyId !== p.id) setDragOverPolicyId(p.id);
                        }
                      : undefined
                  }
                  onDragLeave={
                    canDrag
                      ? () => {
                          if (dragOverPolicyId === p.id) setDragOverPolicyId(null);
                        }
                      : undefined
                  }
                  onDrop={
                    canDrag
                      ? (e) => {
                          e.preventDefault();
                          handleReorderDrop(p);
                        }
                      : undefined
                  }
                  onDragEnd={() => {
                    setDraggedPolicyId(null);
                    setDragOverPolicyId(null);
                  }}
                  className={`flex items-start gap-3 border-t border-so-border px-4 py-3 transition-colors ${
                    canDrag ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${draggedPolicyId === p.id ? 'opacity-50' : ''} ${
                    isDropTarget ? 'bg-so-primary/5 ring-2 ring-inset ring-so-primary/40' : ''
                  }`}
                >
                  <span
                    className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-so-sm text-xs font-semibold tabular-nums ${
                      isDefault
                        ? 'bg-so-subtle text-so-text-muted'
                        : 'bg-so-primary/10 text-so-primary'
                    }`}
                    title={canDrag ? 'Drag to change priority rank' : 'Fallback default'}
                  >
                    {isDefault ? '—' : `#${p.priorityRank ?? '—'}`}
                  </span>

                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {canDrag && (
                        <span className="select-none text-xs text-so-text-muted" aria-hidden="true">
                          ⋮⋮
                        </span>
                      )}
                      <span className="text-[13px] leading-5 font-medium">{p.name}</span>
                      <span className="text-xs text-so-text-muted">{p.id}</span>
                      {isDefault ? (
                        <Tag tone="neutral" hollow>
                          Fallback default
                        </Tag>
                      ) : offScheduleNow ? (
                        <Tag tone="neutral" hollow>
                          Scheduled
                        </Tag>
                      ) : (
                        <Tag tone="available">Active</Tag>
                      )}
                    </div>
                    <p className="text-xs text-so-text-secondary">
                      {p.startTime}–{p.endTime} · {formatDays(p.days)} ·{' '}
                      {scopeHub ? scopeHub.name : 'All hubs'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <span className="rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
                        {PRIORITY_LABELS[p.priority] ?? p.priority}
                      </span>
                      <span className="rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
                        Battery &lt; {p.minimumVehicleBatteryPercent}%
                      </span>
                    </div>
                  </div>

                  {!hubOperatorMode && !isDefault && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        variant="ghost"
                        disabled={togglingId === p.id}
                        onClick={() => handleToggleActive(p)}
                      >
                        Deactivate
                      </Button>
                      <Button onClick={() => setEditing(p.id)}>Edit</Button>
                      <Button variant="ghost" onClick={() => setDeleteTarget(p)}>
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}

            {inactivePolicies.length > 0 && (
              <div className="border-t border-so-border bg-so-subtle/40">
                <button
                  type="button"
                  onClick={() => setShowInactive((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-2 text-xs font-medium text-so-text-secondary hover:bg-so-subtle"
                >
                  <span>Inactive policies ({inactivePolicies.length})</span>
                  <span>{showInactive ? 'Hide' : 'Show'}</span>
                </button>
                {showInactive &&
                  inactivePolicies.map((p) => {
                    const scopeHub = p.hubId ? hubsById.get(p.hubId) : null;
                    return (
                      <div
                        key={p.id}
                        className="flex items-center gap-3 border-t border-so-border/70 px-4 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-so-text">{p.name}</span>
                            <span className="text-so-text-muted">{p.id}</span>
                          </div>
                          <p className="text-so-text-secondary">
                            {p.startTime}–{p.endTime} · {formatDays(p.days)} ·{' '}
                            {scopeHub ? scopeHub.name : 'All hubs'} ·{' '}
                            {PRIORITY_LABELS[p.priority] ?? p.priority} (&lt;
                            {p.minimumVehicleBatteryPercent}%)
                          </p>
                        </div>
                        {!hubOperatorMode && (
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              variant="ghost"
                              disabled={togglingId === p.id}
                              onClick={() => handleToggleActive(p)}
                            >
                              Activate
                            </Button>
                            <Button onClick={() => setEditing(p.id)}>Edit</Button>
                            <Button variant="ghost" onClick={() => setDeleteTarget(p)}>
                              Delete
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </Card>

          <Card className="px-4 py-3">
            <div className="mb-2 flex flex-wrap items-baseline gap-2.5">
              <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">
                Which policy runs when
              </h3>
              <span className="text-xs text-so-text-muted">
                today, {vnNow.day} · {pad(Math.floor(hour))}:{pad(vnNow.minutesOfDay % 60)} (+07:00)
                {selectedHub ? ` · ${selectedHub.name}` : ''}
              </span>
            </div>
            <div className="mb-2.5 flex flex-wrap items-center gap-4 text-[11px] text-so-text-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-4 rounded-[2px] bg-so-primary" />
                In effect
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-4 rounded-[2px] border border-dashed border-amber-700/70 bg-amber-500/25" />
                Overridden by higher rank
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-4 rounded-[2px] bg-so-border-strong opacity-45" />
                Off today / other hub
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-3">
                <span className="w-[150px] shrink-0 sm:w-[190px]" />
                <div className="relative h-4 min-w-0 flex-1">
                  {[0, 4, 8, 12, 16, 20, 24].map((h) => (
                    <span
                      key={h}
                      className={`absolute top-0 text-xs text-so-text-muted ${
                        h === 24 ? '-translate-x-full' : h === 0 ? '' : '-translate-x-1/2'
                      }`}
                      style={{ left: pct(h) }}
                    >
                      {pad(h)}
                    </span>
                  ))}
                </div>
              </div>
              <div className="relative flex flex-col gap-2">
                {timelineRows.map(({ policy: p, dimmed, dimReason, segments }) => {
                  const isDefault = p.isDefault || p.id === DEFAULT_POLICY_ID;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center gap-3 ${dimmed ? 'opacity-45' : ''}`}
                      title={dimmed ? dimReason : `${p.name} · #${p.priorityRank ?? '—'}`}
                    >
                      <span className="w-[150px] shrink-0 truncate text-xs text-so-text-secondary sm:w-[190px]">
                        {isDefault ? p.name : `#${p.priorityRank ?? '—'} ${p.name}`}
                      </span>
                      <div className="relative h-[18px] min-w-0 flex-1 overflow-hidden rounded-[4px] bg-so-subtle">
                        {segments.map((seg, idx) => {
                          const cls =
                            seg.kind === 'effective'
                              ? isDefault
                                ? 'bg-[#4d7c5d]'
                                : 'bg-so-primary'
                              : seg.kind === 'overridden'
                                ? 'bg-amber-500/25 border border-dashed border-amber-700/70'
                                : 'bg-so-border-strong';
                          return (
                            <span
                              key={`${seg.startMin}-${idx}`}
                              title={dimmed ? `${p.name} (${dimReason})` : `${p.name} (${seg.kind})`}
                              className={`absolute inset-y-0 rounded-[3px] ${cls}`}
                              style={{
                                left: pctMin(seg.startMin),
                                width: `${Math.max(1.2, ((seg.endMin - seg.startMin) / 1440) * 100)}%`,
                              }}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                <div className="pointer-events-none absolute inset-y-0 right-0 left-[162px] sm:left-[202px]">
                  <span
                    className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded bg-so-danger"
                    style={{ left: pct(hour) }}
                  />
                </div>
              </div>
            </div>
          </Card>
        </div>

        <Card className="w-full min-w-0 overflow-hidden xl:w-[440px] xl:shrink-0">
          <div className="flex flex-col gap-2 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="truncate font-display text-base leading-6 font-bold tracking-[-0.1px]">
                Queue now {selectedHub ? `· ${selectedHub.name}` : ''}
              </h3>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  disabled={!selectedHubId}
                  onClick={() => setShowEnqueue((v) => !v)}
                >
                  {showEnqueue ? 'Close' : '+ Queue vehicle'}
                </Button>
                <Button
                  variant="ghost"
                  disabled={queueLoading || !selectedHubId}
                  onClick={() => loadQueue(selectedHubId)}
                >
                  {queueLoading ? 'Refreshing…' : 'Refresh'}
                </Button>
              </div>
            </div>
            {!hubOperatorMode && hubs.length > 0 && (
              <select
                value={selectedHubId}
                onChange={(e) => setSelectedHubId(e.target.value)}
                className={`${inputClass()} h-8 text-xs`}
                aria-label="Select hub queue"
              >
                {hubs.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.code ?? h.id} · {h.name}
                  </option>
                ))}
              </select>
            )}
            <p className="text-xs text-so-text-secondary">
              {queueItems.length} queued · {queueData?.activeChargingCount ?? 0} charging ·{' '}
              {queueData?.availableFleetChargersCount ?? 0}/{queueData?.usableFleetChargersCount ?? 0} chargers free ·{' '}
              {`${effectivePolicy.name} (${PRIORITY_LABELS[effectivePolicy.priority] ?? effectivePolicy.priority})`}
            </p>
            {queueData?.maxHubPowerKw != null && (
              <div className="flex flex-col gap-1 pt-0.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-so-text-secondary tabular-nums">
                    Grid Load: {Number(queueData.totalAllocatedPowerKw ?? 0).toFixed(1)} /{' '}
                    {Number(queueData.maxHubPowerKw).toFixed(1)} kW
                  </span>
                  {queueData.isPowerSharingActive && <Tag tone="warning">Power sharing</Tag>}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-so-subtle">
                  <div
                    className={`h-full rounded-full transition-all ${
                      queueData.isPowerSharingActive ? 'bg-amber-500' : 'bg-so-primary'
                    }`}
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          ((queueData.totalAllocatedPowerKw ?? 0) /
                            Math.max(1, queueData.maxHubPowerKw)) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {showEnqueue && (
            <form
              onSubmit={handleBatchEnqueueSubmit}
              className="flex flex-col gap-2 border-t border-so-border bg-so-subtle/50 px-4 py-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-so-text">Queue hub vehicles</p>
                {filteredEnqueueVehicles.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAllEnqueue}
                    className="font-medium text-so-primary hover:underline"
                  >
                    {allFilteredSelected ? 'Clear selection' : 'Select all'}
                  </button>
                )}
              </div>
              {eligibleHubVehicles.length === 0 ? (
                <p className="text-so-text-muted">No idle vehicles available at this hub to queue.</p>
              ) : (
                <>
                  <input
                    value={enqueueSearch}
                    onChange={(e) => setEnqueueSearch(e.target.value)}
                    placeholder="Filter by vehicle code…"
                    className={`${inputClass()} h-8 text-xs`}
                  />
                  <div className="hub-scroll flex max-h-44 flex-col divide-y divide-so-border overflow-y-auto rounded-so-md border border-so-border bg-white">
                    {filteredEnqueueVehicles.map((v) => {
                      const checked = selectedVehicleIds.includes(v.id);
                      return (
                        <label
                          key={v.id}
                          className="flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-so-subtle/60"
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedVehicleIds((prev) =>
                                  checked ? prev.filter((id) => id !== v.id) : [...prev, v.id]
                                )
                              }
                            />
                            <span className="font-medium">{v.code}</span>
                            <span className="text-so-text-muted">{v.kind}</span>
                          </span>
                          <span className="tabular-nums text-so-text-secondary">
                            {v.battery ?? 0}%
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={enqueueForce}
                        onChange={(e) => setEnqueueForce(e.target.checked)}
                      />
                      <span>Force top priority</span>
                    </label>
                    <Button
                      variant="primary"
                      type="submit"
                      disabled={enqueuing || selectedVehicleIds.length === 0}
                    >
                      {enqueuing
                        ? 'Adding…'
                        : `Add selected (${selectedVehicleIds.length})`}
                    </Button>
                  </div>
                </>
              )}
            </form>
          )}

          {baysAwaitingClear.length > 0 && (
            <div className="border-t border-so-border bg-amber-500/10 px-4 py-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-amber-800">
                  Bays awaiting clear ({baysAwaitingClear.length})
                </p>
                {totalClearPages > 1 && (
                  <div className="flex items-center gap-1 text-xs">
                    <button
                      type="button"
                      disabled={safeClearPage <= 1}
                      onClick={() => setClearPage((p) => Math.max(1, p - 1))}
                      aria-label="Previous clear bay page"
                      className="grid size-6 place-items-center rounded-so-sm border border-so-border-strong bg-white text-xs font-medium disabled:opacity-40"
                    >
                      &lt;
                    </button>
                    <span className="px-1 text-[11px] text-so-text-secondary tabular-nums">
                      {safeClearPage}/{totalClearPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeClearPage >= totalClearPages}
                      onClick={() => setClearPage((p) => Math.min(totalClearPages, p + 1))}
                      aria-label="Next clear bay page"
                      className="grid size-6 place-items-center rounded-so-sm border border-so-border-strong bg-white text-xs font-medium disabled:opacity-40"
                    >
                      &gt;
                    </button>
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                {visibleClearBays.map((bay) => (
                  <div key={bay.chargerId} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-so-text-secondary">
                      {bay.slotNumber} ({bay.chargerCode}) · {bay.vehicleCode}
                    </span>
                    <Button
                      variant="ghost"
                      disabled={queueBusyId === `clear:${bay.chargerId}`}
                      onClick={() => handleClearBay(bay)}
                    >
                      Clear bay
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {recommendedItem && (
            <div className="flex items-center justify-between gap-2 border-t border-so-border bg-so-available-bg/40 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-so-available">
                  Next · #{recommendedItem.rank} {recommendedItem.vehicleCode}
                </p>
                <p className="truncate text-[11px] text-so-text-secondary">
                  {recommendedItem.chargerCode} ({recommendedItem.slotNumber ?? 'Bay'})
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {readyItems.length > 1 && (
                  <Button
                    disabled={batchPlugging}
                    onClick={handleBatchPlugIn}
                  >
                    {batchPlugging
                      ? 'Plugging…'
                      : selectedReadyCodes.length > 0
                        ? `Plug selected (${selectedReadyCodes.length})`
                        : `Plug all (${readyItems.length})`}
                  </Button>
                )}
                <Button
                  variant="primary"
                  disabled={queueBusyId === recommendedItem.sessionId}
                  onClick={() => handlePlugIn(recommendedItem)}
                >
                  Plug in
                </Button>
              </div>
            </div>
          )}

          {queueData && !queueData.canStartMoreSessions && queueItems.some((i) => i.status === 'PENDING') && (
            <div className="border-t border-so-border bg-so-warning-bg px-4 py-2 text-xs text-so-warning">
              Compatible fleet charging bays are occupied. Vehicles wait in rank order.
            </div>
          )}

          {queueError && (
            <p className="border-t border-so-border px-4 py-3 text-xs text-so-danger">{queueError}</p>
          )}

          {!queueError && queueItems.length === 0 && (
            <p className="border-t border-so-border px-4 py-3 text-[13px] text-so-text-muted">
              {queueLoading ? 'Loading fleet charging requests…' : 'No hub vehicles queued for charging here.'}
            </p>
          )}

          {queueItems.map((item, i) => {
            const minPct = effectivePolicy?.minimumVehicleBatteryPercent ?? 30;
            const isCharging = item.status === 'CHARGING';
            const busy = queueBusyId === item.sessionId;
            const catLabel = VEHICLE_CATEGORY_SHORT[item.vehicleCategory] ?? null;
            const readyChecked = selectedReadyCodes.includes(item.sessionId);
            const checkpointMs = item.batteryCheckpointAt ? Date.parse(item.batteryCheckpointAt) : NaN;
            const displayBattery =
              isCharging && Number.isFinite(checkpointMs)
                ? estimateBatterySocProgress({
                    elapsedMs: Math.max(0, liveNowMs - checkpointMs),
                    allocatedPowerKw: item.allocatedPowerKw ?? 0,
                    startingTotalEnergyKwh: item.totalEnergyKwh ?? 0,
                    batteryStartSoc: item.batteryStart ?? item.currentBattery,
                    targetBatterySoc: item.targetBattery ?? 90,
                    batteryCapacityKwh: item.batteryCapacityKwh ?? 3.9,
                    speedMultiplier: item.simulationSpeedMultiplier ?? 6,
                  }).nextSocPercent
                : item.currentBattery;

            return (
              <div
                key={item.reservationId ?? item.sessionId}
                className="flex items-center gap-2.5 border-t border-so-border px-4 py-2.5"
              >
                {item.canPlugInNow && readyItems.length > 1 && (
                  <input
                    type="checkbox"
                    checked={readyChecked}
                    aria-label={`Select ${item.vehicleCode} for plug-in`}
                    onChange={() =>
                      setSelectedReadyCodes((prev) =>
                        readyChecked
                          ? prev.filter((c) => c !== item.sessionId)
                          : [...prev, item.sessionId]
                      )
                    }
                  />
                )}
                <span
                  className={`grid size-[22px] shrink-0 place-items-center rounded-full text-xs font-medium ${
                    isCharging
                      ? 'bg-so-primary text-white'
                      : item.canPlugInNow
                        ? 'bg-so-available text-white'
                        : 'bg-so-subtle'
                  }`}
                >
                  {isCharging ? '⚡' : item.rank ?? i + 1}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[13px] leading-5 font-medium">
                      {item.vehicleCode}
                    </span>
                    {catLabel && (
                      <span className="text-[11px] text-so-text-muted">{catLabel}</span>
                    )}
                    {item.isForced && <Tag tone="warning">Forced</Tag>}
                    {isCharging && item.allocatedPowerKw != null && (
                      <span className="shrink-0 rounded-so-sm bg-so-subtle px-1.5 py-0.5 text-[11px] font-medium tabular-nums">
                        {item.isPriorityHold
                          ? 'Hold 0 kW'
                          : `⚡ ${Number(item.allocatedPowerKw).toFixed(1)} kW`}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-so-text-secondary">
                    {item.chargerCode} ({item.slotNumber ?? '—'}) · {item.priorityReason}
                  </p>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-display text-[13px] font-semibold tabular-nums ${
                        displayBattery < minPct ? 'text-so-danger' : ''
                      }`}
                    >
                      {displayBattery}%
                    </span>
                    <Tag
                      tone={isCharging ? 'available' : item.canPlugInNow ? 'info' : 'neutral'}
                      hollow={!isCharging && !item.canPlugInNow}
                    >
                      {isCharging ? 'Charging' : item.canPlugInNow ? 'Ready' : 'Queued'}
                    </Tag>
                  </div>
                  <div className="flex items-center gap-1">
                    {isCharging ? (
                      <Button variant="danger" disabled={busy} onClick={() => handleStop(item)}>
                        Stop
                      </Button>
                    ) : (
                      <>
                        {item.canPlugInNow && (
                          <Button variant="primary" disabled={busy} onClick={() => handlePlugIn(item)}>
                            Plug in
                          </Button>
                        )}
                        <Button variant="ghost" disabled={busy} onClick={() => handleCancelQueue(item)}>
                          Remove
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          <p className="border-t border-so-border px-4 py-3 text-xs text-so-text-muted">
            Auto-charge floor: &lt;{effectivePolicy?.minimumVehicleBatteryPercent ?? 30}% SoC
          </p>
        </Card>
      </div>

      {deleteTarget && (
        <Confirm
          title={`Delete ${deleteTarget.name}?`}
          confirmLabel="Delete policy"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={handleDeletePolicy}
        >
          This permanently removes {deleteTarget.name} ({deleteTarget.id}) from PostgreSQL. Remaining active policies will shift rank automatically.
        </Confirm>
      )}

      {toast && <Toast>{toast}</Toast>}
    </div>
  );
}
