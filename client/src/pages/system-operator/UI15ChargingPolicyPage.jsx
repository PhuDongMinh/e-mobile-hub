import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChargingPolicyPriority,
  SmartChargingPolicyStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { Button, Card, Confirm, Field, PageHeader, Tag, Toast, inputClass } from '../../components/operator/NetworkParts.jsx';
import {
  activateChargingPolicy,
  cancelFleetQueueItem,
  createChargingPolicy,
  deactivateChargingPolicy,
  deleteChargingPolicy,
  enqueueFleetVehicle,
  fetchChargingPolicyDetailsList,
  fetchFleetChargingQueue,
  plugInFleetQueueItem,
  stopFleetQueueItem,
  updateChargingPolicy,
} from '../../services/chargingService.js';
import { refreshNetwork, useNetwork } from '../../services/networkService.js';
import { act } from '../../services/soStore.js';

const DEFAULT_POLICY_ID = 'POL-001';
const ALL_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const IMMUTABLE_DEFAULT_POLICY = {
  id: DEFAULT_POLICY_ID,
  hubId: null,
  name: 'Default policy',
  isActive: true,
  status: SmartChargingPolicyStatus.ACTIVE,
  isDefault: true,
  startTime: '00:00',
  endTime: '23:59',
  days: [...ALL_DAYS],
  priority: ChargingPolicyPriority.FIFO,
  minimumVehicleBatteryPercent: 30,
};

function ensureImmutableDefaultPolicy(items = []) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  const fromApi = list.find((p) => p.id === DEFAULT_POLICY_ID);
  const custom = list
    .filter((p) => p.id !== DEFAULT_POLICY_ID)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const baseline = {
    ...IMMUTABLE_DEFAULT_POLICY,
    ...(fromApi ? { name: fromApi.name || IMMUTABLE_DEFAULT_POLICY.name, updatedAt: fromApi.updatedAt } : {}),
    days: [...ALL_DAYS],
  };
  return [baseline, ...custom];
}

const PRIORITIES = [
  {
    value: ChargingPolicyPriority.BATTERY_FIRST,
    label: 'Lowest battery first',
  },
  {
    value: ChargingPolicyPriority.DEPARTURE_FIRST,
    label: 'Earliest departure / ready-by first',
  },
  {
    value: ChargingPolicyPriority.FIFO,
    label: 'First come, first served — FIFO',
  },
];

const PRIORITY_LABELS = {
  [ChargingPolicyPriority.BATTERY_FIRST]: 'Battery first',
  [ChargingPolicyPriority.DEPARTURE_FIRST]: 'Departure first',
  [ChargingPolicyPriority.FIFO]: 'FIFO',
};

const pad = (n) => String(n).padStart(2, '0');

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  if (!Number.isFinite(h)) return 0;
  return h * 60 + (Number.isFinite(m) ? m : 0);
}

function windowDurationMinutes(startTime, endTime) {
  const s = toMinutes(startTime);
  const e = toMinutes(endTime);
  if (s === e) return 1440;
  return s < e ? e - s : 1440 - s + e;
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

function fmtQueueTime(iso) {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function resolveWinningCustomPolicy(activeToday, minuteOfDay) {
  const matchingCustom = activeToday.filter(
    (p) =>
      p.id !== DEFAULT_POLICY_ID &&
      barMinuteIntervals(p).some(([s, e]) => minuteOfDay >= s && minuteOfDay <= e)
  );
  if (matchingCustom.length === 0) return null;
  matchingCustom.sort((a, b) => {
    const scopeA = a.hubId ? 1 : 0;
    const scopeB = b.hubId ? 1 : 0;
    if (scopeB !== scopeA) return scopeB - scopeA;
    const durA = windowDurationMinutes(a.startTime, a.endTime);
    const durB = windowDurationMinutes(b.startTime, b.endTime);
    if (durA !== durB) return durA - durB;
    return Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0);
  });
  return matchingCustom[0];
}

function resolveEffectivePolicyClient(policies, now, selectedHubId) {
  const todayName = DAY_NAMES[now.getDay()];
  const minuteOfDay = now.getHours() * 60 + now.getMinutes();
  const activeToday = policies.filter(
    (p) =>
      p.id !== DEFAULT_POLICY_ID &&
      p.isActive &&
      (!Array.isArray(p.days) || p.days.length === 0 || p.days.includes(todayName)) &&
      (!p.hubId || (selectedHubId && p.hubId === selectedHubId))
  );
  return (
    resolveWinningCustomPolicy(activeToday, minuteOfDay) ??
    policies.find((p) => p.id === DEFAULT_POLICY_ID) ??
    IMMUTABLE_DEFAULT_POLICY
  );
}

/**
 * Splits each policy's 24h bar for today into sub-segments tagged as:
 *   - 'effective': winning active policy at that time interval
 *   - 'overridden': active policy running today, overridden by a higher-priority policy
 *   - 'inactive': policy is inactive or does not run on today's weekday
 */
function buildPolicyTimelineSegments(policies, now, selectedHubId) {
  const todayName = DAY_NAMES[now.getDay()];

  const runsToday = (p) =>
    p.id === DEFAULT_POLICY_ID ||
    (p.isActive && (!Array.isArray(p.days) || p.days.length === 0 || p.days.includes(todayName)));

  const scopeMatches = (p) => !p.hubId || (selectedHubId && p.hubId === selectedHubId);

  const activeToday = policies.filter((p) => runsToday(p) && scopeMatches(p));

  const boundaries = new Set([0, 1440]);
  for (const p of activeToday) {
    for (const [s, e] of barMinuteIntervals(p)) {
      boundaries.add(s);
      boundaries.add(e);
    }
  }
  const sortedPoints = [...boundaries].sort((a, b) => a - b);

  const winnerAt = (midMin) =>
    resolveWinningCustomPolicy(activeToday, midMin) ??
    policies.find((p) => p.id === DEFAULT_POLICY_ID) ??
    null;

  return policies.map((p) => {
    const intervals = barMinuteIntervals(p);
    const isRunningToday = runsToday(p) && scopeMatches(p);
    if (!isRunningToday) {
      return {
        policy: p,
        segments: intervals.map(([startMin, endMin]) => ({
          startMin,
          endMin,
          kind: 'inactive',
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
    return { policy: p, segments };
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
          days: Array.isArray(policy.days) ? [...policy.days] : [...ALL_DAYS],
          priority: policy.priority ?? ChargingPolicyPriority.BATTERY_FIRST,
          minimumVehicleBatteryPercent: policy.minimumVehicleBatteryPercent ?? 30,
        }
      : {
          name: '',
          hubId: '',
          startTime: '16:30',
          endTime: '20:30',
          days: [...ALL_DAYS],
          priority: ChargingPolicyPriority.BATTERY_FIRST,
          minimumVehicleBatteryPercent: 20,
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
  if (!TIME_PATTERN.test(form.startTime)) errors.startTime = 'Use HH:mm format.';
  if (!TIME_PATTERN.test(form.endTime)) errors.endTime = 'Use HH:mm format.';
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
      : ALL_DAYS.filter((d) => d === day || form.days.includes(d));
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
            ? 'Independent policy (currently ACTIVE)'
            : 'Independent policy · activates without turning off other policies'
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
                  ? 'Same start & end time covers full 24 hours'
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
              {ALL_DAYS.map((day) => {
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

          <Field label="Queue ranking priority">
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
              Priority: {PRIORITY_LABELS[form.priority] ?? form.priority}
            </span>
            <span className="w-fit rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
              Threshold: below {form.minimumVehicleBatteryPercent}% SoC
            </span>
            <span className="w-fit rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
              Concurrency: physical hub chargers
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
          {form.name} will become ACTIVE independently for {form.startTime}–{form.endTime} ({formatDays(form.days)}) without disabling other policies.
        </Confirm>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- SO-05 · Smart charging policies

export default function UI15ChargingPolicyPage() {
  const network = useNetwork();
  const [policies, setPolicies] = useState(() => ensureImmutableDefaultPolicy([]));
  const [loadingPolicies, setLoadingPolicies] = useState(true);
  const [policyError, setPolicyError] = useState(null);
  const [editing, setEditing] = useState(null); // policy id | 'new'
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [toast, setToast] = useState(null);
  const [togglingId, setTogglingId] = useState(null);

  const [selectedHubId, setSelectedHubId] = useState('');
  const [queueData, setQueueData] = useState(null);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState(null);
  const [queueBusyId, setQueueBusyId] = useState(null);

  const [showEnqueue, setShowEnqueue] = useState(false);
  const [enqueueForm, setEnqueueForm] = useState({
    vehicleId: '',
    leaveBy: '',
    force: false,
  });
  const [enqueuing, setEnqueuing] = useState(false);

  const flash = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2800);
  }, []);

  const loadPolicies = useCallback(async () => {
    setLoadingPolicies(true);
    setPolicyError(null);
    try {
      const items = await fetchChargingPolicyDetailsList();
      setPolicies(ensureImmutableDefaultPolicy(items));
    } catch (err) {
      setPolicies((prev) => ensureImmutableDefaultPolicy(prev));
      setPolicyError(err?.message || 'Unable to load smart charging policies.');
    } finally {
      setLoadingPolicies(false);
    }
  }, []);

  useEffect(() => {
    loadPolicies();
  }, [loadPolicies]);

  const hubs = useMemo(() => network?.hubs ?? [], [network]);

  useEffect(() => {
    if (!selectedHubId && hubs.length > 0) {
      const candidate =
        [...hubs]
          .filter((h) => h.portsTotal)
          .sort((a, b) => a.portsOnline / a.portsTotal - b.portsOnline / b.portsTotal)[0] ?? hubs[0];
      if (candidate?.id) setSelectedHubId(candidate.id);
    }
  }, [hubs, selectedHubId]);

  const loadQueue = useCallback(async (hubId) => {
    if (!hubId) return;
    setQueueLoading(true);
    setQueueError(null);
    try {
      const data = await fetchFleetChargingQueue(hubId);
      setQueueData(data);
    } catch (err) {
      setQueueError(err?.message || 'Unable to load hub charging queue.');
    } finally {
      setQueueLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedHubId) loadQueue(selectedHubId);
  }, [selectedHubId, loadQueue]);

  const eligibleHubVehicles = useMemo(() => {
    if (!network?.vehicles || !selectedHubId) return [];
    const queuedVehicleIds = new Set((queueData?.items ?? []).map((i) => i.vehicleId));
    return network.vehicles
      .filter(
        (v) =>
          v.hubId === selectedHubId &&
          v.status !== 'IN_USE' &&
          v.status !== 'CHARGING' &&
          !queuedVehicleIds.has(v.id)
      )
      .sort((a, b) => (a.battery ?? 100) - (b.battery ?? 100));
  }, [network, selectedHubId, queueData]);

  useEffect(() => {
    if (showEnqueue && !enqueueForm.vehicleId && eligibleHubVehicles.length > 0) {
      setEnqueueForm((f) => ({ ...f, vehicleId: eligibleHubVehicles[0].id }));
    }
  }, [showEnqueue, enqueueForm.vehicleId, eligibleHubVehicles]);

  const handleToggleActive = async (policy) => {
    setTogglingId(policy.id);
    try {
      if (policy.isActive) {
        await deactivateChargingPolicy(policy.id);
        act({
          module: 'Smart charging',
          action: 'Deactivated policy',
          target: policy.id,
          detail: policy.name,
        });
        flash(`${policy.name} deactivated`);
      } else {
        await activateChargingPolicy(policy.id);
        act({
          module: 'Smart charging',
          action: 'Activated policy',
          target: policy.id,
          detail: policy.name,
        });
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
      act({
        module: 'Smart charging',
        action: 'Deleted policy',
        target: deleteTarget.id,
        detail: deleteTarget.name,
      });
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
      act({
        module: 'Smart charging',
        action: 'Plugged in fleet vehicle',
        target: item.sessionId,
        detail: `${item.vehicleCode} at ${item.chargerCode}`,
      });
      await Promise.all([loadQueue(selectedHubId), refreshNetwork().catch(() => {})]);
      flash(`${item.vehicleCode} plugged in at ${item.chargerCode}`);
    } catch (err) {
      flash(err?.message || 'Could not plug in vehicle.');
    } finally {
      setQueueBusyId(null);
    }
  };

  const handleStop = async (item) => {
    setQueueBusyId(item.sessionId);
    try {
      const res = await stopFleetQueueItem(item.sessionId);
      act({
        module: 'Smart charging',
        action: 'Stopped fleet charging',
        target: item.sessionId,
        detail: `${item.vehicleCode} · final ${res?.finalBattery ?? item.currentBattery}%`,
      });
      await Promise.all([loadQueue(selectedHubId), refreshNetwork().catch(() => {})]);
      flash(`${item.vehicleCode} charging completed (${res?.finalBattery ?? item.currentBattery}%)`);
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
      act({
        module: 'Smart charging',
        action: 'Removed from charging queue',
        target: item.sessionId,
        detail: item.vehicleCode,
      });
      await Promise.all([loadQueue(selectedHubId), refreshNetwork().catch(() => {})]);
      flash(`${item.vehicleCode} removed from queue`);
    } catch (err) {
      flash(err?.message || 'Could not remove queue item.');
    } finally {
      setQueueBusyId(null);
    }
  };

  const handleEnqueueSubmit = async (e) => {
    e.preventDefault();
    if (!enqueueForm.vehicleId || !selectedHubId) return;
    setEnqueuing(true);
    try {
      const created = await enqueueFleetVehicle({
        vehicleId: enqueueForm.vehicleId,
        hubId: selectedHubId,
        leaveBy: enqueueForm.leaveBy,
        force: enqueueForm.force,
      });
      act({
        module: 'Smart charging',
        action: 'Queued fleet vehicle',
        target: created?.sessionId ?? enqueueForm.vehicleId,
        detail: `${created?.vehicleCode ?? enqueueForm.vehicleId}${enqueueForm.leaveBy ? ` · ready by ${enqueueForm.leaveBy}` : ''}`,
      });
      setShowEnqueue(false);
      setEnqueueForm({ vehicleId: '', leaveBy: '', force: false });
      await Promise.all([loadQueue(selectedHubId), refreshNetwork().catch(() => {})]);
      flash(`${created?.vehicleCode ?? 'Vehicle'} added to charging queue`);
    } catch (err) {
      flash(err?.message || 'Failed to enqueue vehicle.');
    } finally {
      setEnqueuing(false);
    }
  };

  if (editing) {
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

  const now = new Date();
  const hour = now.getHours() + now.getMinutes() / 60;
  const activeCount = policies.filter(
    (p) => p.status === SmartChargingPolicyStatus.ACTIVE || p.isActive
  ).length;
  const inactiveCount = policies.length - activeCount;

  const pct = (h) => `${(h / 24) * 100}%`;
  const pctMin = (m) => `${(m / 1440) * 100}%`;
  const timelineRows = buildPolicyTimelineSegments(policies, now, selectedHubId);

  const selectedHub = hubs.find((h) => h.id === selectedHubId);
  const effectivePolicy =
    queueData?.appliedPolicy ?? resolveEffectivePolicyClient(policies, now, selectedHubId);
  const queueItems = queueData?.items ?? [];
  const recommendedItem = queueItems.find(
    (i) => i.sessionId === queueData?.recommendedNextSessionId
  );

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title="Smart charging"
        meta=""
        actions={
          <Button variant="primary" onClick={() => setEditing('new')}>
            New policy
          </Button>
        }
      />

      {policyError && <Toast>{policyError}</Toast>}

      <div className="flex flex-col items-start gap-3 xl:flex-row">
        <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
          <Card className="overflow-hidden">
            <div className="flex items-center px-4 py-3">
              <h3 className="flex-1 font-display text-base leading-6 font-bold tracking-[-0.1px]">Policies</h3>
              <span className="text-xs text-so-text-muted">
                {loadingPolicies ? 'Loading…' : `${activeCount} active · ${inactiveCount} inactive`}
              </span>
            </div>

            {!loadingPolicies && policies.length === 0 && (
              <p className="border-t border-so-border px-4 py-3 text-[13px] text-so-text-muted">
                No smart charging policies configured.
              </p>
            )}

            {policies.map((p) => {
              const isDefault = p.isDefault || p.id === DEFAULT_POLICY_ID;
              const scopeHub = p.hubId ? hubs.find((h) => h.id === p.hubId) : null;

              return (
                <div key={p.id} className="flex items-start gap-4 border-t border-so-border px-4 py-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] leading-5 font-medium">{p.name}</span>
                      <span className="text-xs text-so-text-muted">{p.id}</span>
                      {isDefault ? (
                        <>
                          <Tag tone="available">Active</Tag>
                          <Tag tone="neutral" hollow>
                            Immutable default
                          </Tag>
                        </>
                      ) : p.isActive ? (
                        <Tag tone="available">Active</Tag>
                      ) : (
                        <Tag tone="neutral" hollow>
                          Inactive
                        </Tag>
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
                  {!isDefault && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        variant="ghost"
                        disabled={togglingId === p.id}
                        onClick={() => handleToggleActive(p)}
                      >
                        {p.isActive ? 'Deactivate' : 'Activate'}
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
          </Card>

          <Card className="px-4 py-3">
            <div className="mb-2 flex flex-wrap items-baseline gap-2.5">
              <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">Which policy runs when</h3>
              <span className="text-xs text-so-text-muted">
                today, {now.toLocaleDateString('en-GB', { weekday: 'long' })} · now{' '}
                {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                {selectedHub ? ` · ${selectedHub.name}` : ''}
              </span>
            </div>
            <div className="mb-2.5 flex flex-wrap items-center gap-4 text-[11px] text-so-text-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-4 rounded-[2px] bg-so-primary" />
                Active (in effect)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-4 rounded-[2px] border border-dashed border-amber-700/70 bg-amber-500/25" />
                Overridden by higher-priority policy
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-4 rounded-[2px] bg-so-border-strong" />
                Inactive / off today
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-3">
                <span className="w-[140px] shrink-0 sm:w-[180px]" />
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
                {timelineRows.map(({ policy: p, segments }) => {
                  const isDefault = p.isDefault || p.id === DEFAULT_POLICY_ID;
                  return (
                    <div key={p.id} className="flex items-center gap-3">
                      <span className="w-[140px] shrink-0 truncate text-xs text-so-text-secondary sm:w-[180px]">
                        {p.name} · {p.isActive ? formatDays(p.days) : 'inactive'}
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
                              title={`${p.name} (${seg.kind})`}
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
                <div className="pointer-events-none absolute inset-y-0 right-0 left-[152px] sm:left-[192px]">
                  <span
                    className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded bg-so-danger"
                    style={{ left: pct(hour) }}
                  />
                </div>
              </div>
            </div>
          </Card>
        </div>

        <Card className="w-full min-w-0 overflow-hidden xl:w-[430px] xl:shrink-0">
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
                <Button variant="ghost" disabled={queueLoading || !selectedHubId} onClick={() => loadQueue(selectedHubId)}>
                  {queueLoading ? 'Refreshing…' : 'Refresh'}
                </Button>
              </div>
            </div>
            {hubs.length > 0 && (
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
              {queueItems.length} in queue · {queueData?.activeChargingCount ?? 0} charging ·{' '}
              {queueData?.availableFleetChargersCount ?? 0}/{queueData?.usableFleetChargersCount ?? 0} fleet chargers free ·{' '}
              {`${effectivePolicy.name} (${PRIORITY_LABELS[effectivePolicy.priority] ?? effectivePolicy.priority})`}
            </p>
          </div>

          {showEnqueue && (
            <form onSubmit={handleEnqueueSubmit} className="flex flex-col gap-2 border-t border-so-border bg-so-subtle/50 px-4 py-3 text-xs">
              <p className="font-medium text-so-text">Queue hub vehicle for charging</p>
              {eligibleHubVehicles.length === 0 ? (
                <p className="text-so-text-muted">No idle vehicles available at this hub to queue.</p>
              ) : (
                <>
                  <select
                    value={enqueueForm.vehicleId}
                    onChange={(e) => setEnqueueForm((f) => ({ ...f, vehicleId: e.target.value }))}
                    className={`${inputClass()} h-8 text-xs`}
                  >
                    {eligibleHubVehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.code} · {v.battery ?? 0}% SoC ({v.status})
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5">
                      <span className="text-so-text-secondary">Ready by</span>
                      <input
                        type="time"
                        step="60"
                        value={enqueueForm.leaveBy}
                        onChange={(e) => setEnqueueForm((f) => ({ ...f, leaveBy: e.target.value }))}
                        className={`${inputClass()} h-7 w-28 text-xs`}
                      />
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={enqueueForm.force}
                        onChange={(e) => setEnqueueForm((f) => ({ ...f, force: e.target.checked }))}
                      />
                      <span>Force above threshold</span>
                    </label>
                  </div>
                  <div className="flex justify-end gap-1.5">
                    <Button variant="primary" type="submit" disabled={enqueuing}>
                      {enqueuing ? 'Adding…' : 'Add to queue'}
                    </Button>
                  </div>
                </>
              )}
            </form>
          )}

          {recommendedItem && (
            <div className="flex items-center gap-2.5 border-t border-so-border bg-so-available-bg/40 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-so-available">
                  Ready for plug-in · #{recommendedItem.rank} {recommendedItem.vehicleCode}
                </p>
                <p className="truncate text-[11px] text-so-text-secondary">
                  {recommendedItem.chargerCode} ({recommendedItem.slotNumber ?? 'Bay'}) · {recommendedItem.priorityScore.toFixed(1)} pts
                </p>
              </div>
              <Button
                variant="primary"
                disabled={queueBusyId === recommendedItem.sessionId}
                onClick={() => handlePlugIn(recommendedItem)}
              >
                Plug in #{recommendedItem.rank}
              </Button>
            </div>
          )}

          {queueData && !queueData.canStartMoreSessions && queueItems.some((i) => i.status === 'PENDING') && (
            <div className="border-t border-so-border bg-so-warning-bg px-4 py-2 text-xs text-so-warning">
              All fleet charging bays at this hub are currently occupied. Waiting vehicles remain queued in priority order.
            </div>
          )}

          {queueError && <p className="border-t border-so-border px-4 py-3 text-xs text-so-danger">{queueError}</p>}

          {!queueError && queueItems.length === 0 && (
            <p className="border-t border-so-border px-4 py-3 text-[13px] text-so-text-muted">
              {queueLoading ? 'Loading fleet charging requests…' : 'No hub vehicles queued for charging here.'}
            </p>
          )}

          {queueItems.map((item, i) => {
            const minPct = queueData?.appliedPolicy?.minimumVehicleBatteryPercent ?? 30;
            const isCharging = item.status === 'CHARGING';
            const busy = queueBusyId === item.sessionId;
            return (
              <div key={item.reservationId ?? item.sessionId} className="flex items-center gap-2.5 border-t border-so-border px-4 py-2.5">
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
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-[13px] leading-5 font-medium">
                      {item.vehicleCode} · {item.sessionId}
                    </p>
                    <span className="shrink-0 text-[11px] font-medium text-so-text-muted tabular-nums">
                      {Number(item.priorityScore ?? 0).toFixed(1)} pts
                    </span>
                  </div>
                  <p className="truncate text-xs text-so-text-secondary">
                    {item.slotNumber ?? 'Bay —'} · {item.chargerCode} ·{' '}
                    {fmtQueueTime(item.scheduledStartTime)}
                    {item.scheduledEndTime ? `–${fmtQueueTime(item.scheduledEndTime)}` : ''} ·{' '}
                    {item.priorityReason}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-display text-[13px] font-semibold ${
                        item.currentBattery < minPct ? 'text-so-danger' : ''
                      }`}
                    >
                      {item.currentBattery}%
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
                      <Button variant="ghost" disabled={busy} onClick={() => handleStop(item)}>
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
            Vehicles below {effectivePolicy?.minimumVehicleBatteryPercent ?? 30}%.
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
          This permanently removes {deleteTarget.name} ({deleteTarget.id}) from PostgreSQL. Queued vehicles will immediately re-rank under the remaining active policy or immutable POL-001.
        </Confirm>
      )}

      {toast && <Toast>{toast}</Toast>}
    </div>
  );
}
