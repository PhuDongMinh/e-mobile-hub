import { useState } from 'react';
import {
  POLICY_DAYS,
  POLICY_TIME_PATTERN,
  normalizePolicyPriority,
} from '@e-mobile-hub/shared/charging/policy';
import { ChargingPolicyPriority } from '@e-mobile-hub/shared/domain/enum';
import { Button, Card, Confirm, Field, PageHeader, Toast, inputClass } from '../NetworkParts.jsx';
import {
  activateChargingPolicy,
  createChargingPolicy,
  updateChargingPolicy,
} from '../../../services/chargingService.js';
import { act } from '../../../services/soStore.js';
import { PRIORITIES, PRIORITY_LABELS, formatDays } from './chargingPolicyUtils.js';

export default function PolicyEditor({
  policy,
  hubs,
  lockedHubId = '',
  padded = false,
  onClose,
  onSaved,
}) {
  const isNew = !policy;
  const [form, setForm] = useState(() =>
    policy
      ? {
          name: policy.name ?? '',
          hubId: lockedHubId || (policy.hubId ?? ''),
          startTime: policy.startTime ?? '00:00',
          endTime: policy.endTime ?? '23:59',
          days: Array.isArray(policy.days) ? [...policy.days] : [...POLICY_DAYS],
          priority: normalizePolicyPriority(policy.priority),
          minimumVehicleBatteryPercent: policy.minimumVehicleBatteryPercent ?? 30,
        }
      : {
          name: '',
          hubId: lockedHubId || '',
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
    const effectiveHubId = lockedHubId || form.hubId || null;
    const payload = {
      name: form.name.trim(),
      hubId: effectiveHubId,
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

  const effectiveHubId = lockedHubId || form.hubId;
  const scopeHub = hubs.find((h) => h.id === effectiveHubId);

  return (
    <div className={`flex flex-col gap-3 ${padded ? 'px-6 py-4' : ''}`}>
      <PageHeader
        title={isNew ? 'New charging policy' : `Edit policy — ${policy.name}`}
        meta={
          policy?.isActive
            ? `Active · Priority #${policy.priorityRank ?? '—'} (drag rows in list to reorder)`
            : 'Inactive · receives priority rank automatically upon activation'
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
            <Field
              label="Hub scope"
              hint={lockedHubId ? 'Scoped to your assigned hub' : 'Optional: limit policy to one hub'}
            >
              {lockedHubId ? (
                <div className="flex h-9 w-64 items-center rounded-so-md border border-so-border bg-so-subtle px-3 text-[13px] font-medium text-so-text-secondary">
                  {scopeHub ? `${scopeHub.code ?? scopeHub.id} · ${scopeHub.name}` : lockedHubId}
                </div>
              ) : (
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
              )}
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
            {scopeHub ? scopeHub.name : effectiveHubId || 'All hubs'}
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
          {form.name} will become ACTIVE for {form.startTime}–{form.endTime} ({formatDays(form.days)}). You can drag rows to reorder priority afterwards.
        </Confirm>
      )}
    </div>
  );
}
