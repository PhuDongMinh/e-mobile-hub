import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Confirm, Field, PageHeader, Tag, Toast, inputClass } from '../../components/operator/NetworkParts.jsx';
import {
  activateChargingPolicy,
  createChargingPolicy,
  deactivateChargingPolicy,
  fetchChargingPolicyDetailsList,
  fetchFleetChargingQueue,
  updateChargingPolicy,
} from '../../services/chargingService.js';
import { useNetwork } from '../../services/networkService.js';

const ALL_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PRIORITIES = [
  { value: 'battery_first', label: 'Lowest battery first (below minimum % prioritized)' },
  { value: 'departure_first', label: 'Earliest departure / return window first' },
  { value: 'fifo', label: 'First come, first served (FIFO)' },
];

const PRIORITY_LABELS = {
  battery_first: 'Battery first',
  departure_first: 'Departure first',
  fifo: 'FIFO',
};

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`);

const pad = (n) => String(n).padStart(2, '0');

function toHours(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  if (!Number.isFinite(h)) return 0;
  return h + (Number.isFinite(m) ? m / 60 : 0);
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

// --------------------------------------------------------------------------- SO-05A / SO-05B · Edit policy

function PolicyEditor({ policy, onClose, onSaved }) {
  const isNew = !policy;
  const isDefault = policy?.id === 'POL-001';
  const [form, setForm] = useState(() =>
    policy
      ? {
          name: policy.name ?? '',
          startTime: policy.startTime ?? '00:00',
          endTime: policy.endTime ?? '23:00',
          days: Array.isArray(policy.days) ? [...policy.days] : [...ALL_DAYS],
          priority: policy.priority ?? 'battery_first',
          minimumVehicleBatteryPercent: policy.minimumVehicleBatteryPercent ?? 20,
          maximumConcurrentSessions: policy.maximumConcurrentSessions ?? 3,
        }
      : {
          name: '',
          startTime: '22:00',
          endTime: '06:00',
          days: [...ALL_DAYS],
          priority: 'battery_first',
          minimumVehicleBatteryPercent: 30,
          maximumConcurrentSessions: 3,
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
  if (!form.days.length) errors.days = 'Select at least one active day.';
  const minBat = Number(form.minimumVehicleBatteryPercent);
  if (!Number.isInteger(minBat) || minBat < 0 || minBat > 100) {
    errors.minimumVehicleBatteryPercent = 'Enter an integer from 0 to 100.';
  }
  const maxConcurrent = Number(form.maximumConcurrentSessions);
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 1000) {
    errors.maximumConcurrentSessions = 'Enter an integer from 1 to 1000.';
  }
  const valid = Object.keys(errors).length === 0;

  const toggleDay = (day) => {
    const exists = form.days.includes(day);
    const nextDays = exists ? form.days.filter((d) => d !== day) : ALL_DAYS.filter((d) => d === day || form.days.includes(d));
    set({ days: nextDays });
  };

  const handleSubmit = async (shouldActivate) => {
    if (!valid) return;
    setSaving(true);
    setApiError(null);
    const payload = {
      name: form.name.trim(),
      startTime: form.startTime,
      endTime: form.endTime,
      days: form.days,
      priority: form.priority,
      minimumVehicleBatteryPercent: Number(form.minimumVehicleBatteryPercent),
      maximumConcurrentSessions: Number(form.maximumConcurrentSessions),
    };
    try {
      const saved = isNew ? await createChargingPolicy(payload) : await updateChargingPolicy(policy.id, payload);
      if (shouldActivate && !saved.isActive) {
        await activateChargingPolicy(saved.id);
      }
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

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title={isNew ? 'New charging policy' : `Edit policy — ${policy.name}`}
        meta={isDefault ? 'Default fallback policy (POL-001)' : policy?.isActive ? 'Currently active' : 'Inactive policy'}
      />
      {apiError && <Toast>{apiError}</Toast>}
      {/* CHANGED: stack policy editor and preview card on medium viewports */}
      <div className="flex flex-col items-start gap-3 lg:flex-row">
        <Card className="flex w-full min-w-0 flex-1 flex-col gap-5 p-5">
          <Field label="Policy name" error={errors.name}>
            <input
              value={form.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="e.g. Overnight Fleet Top-Up"
              className={`${inputClass(errors.name)} max-w-[420px]`}
            />
          </Field>

          <div className="flex flex-wrap gap-4">
            <Field label="Start time">
              <select
                value={form.startTime}
                onChange={(e) => set({ startTime: e.target.value })}
                className={`${inputClass()} w-32`}
              >
                {HOUR_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="End time">
              <select
                value={form.endTime}
                onChange={(e) => set({ endTime: e.target.value })}
                className={`${inputClass()} w-32`}
              >
                {[...HOUR_OPTIONS, '23:59'].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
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
              className={`${inputClass()} max-w-[420px]`}
            >
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>

          <div className="flex flex-wrap gap-4">
            <Field
              label="Auto-charge battery threshold (%)"
              error={errors.minimumVehicleBatteryPercent}
              hint="Vehicles below this SoC trigger fleet queue priority"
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

            <Field
              label="Max concurrent sessions"
              error={errors.maximumConcurrentSessions}
              hint="Maximum simultaneous active sessions per hub"
            >
              <input
                type="number"
                min={1}
                max={1000}
                value={form.maximumConcurrentSessions}
                onChange={(e) =>
                  set({
                    maximumConcurrentSessions: e.target.value === '' ? '' : Number(e.target.value),
                  })
                }
                className={`${inputClass(errors.maximumConcurrentSessions)} w-36`}
              />
            </Field>
          </div>
        </Card>

        {/* CHANGED: responsive preview card width */}
        <Card className="w-full shrink-0 p-4 lg:w-[340px]">
          <p className="mb-2 text-[11px] leading-4 font-semibold tracking-[0.6px] text-so-text-secondary uppercase">
            Preview
          </p>
          <p className="text-[13px] font-medium">{form.name || 'Untitled policy'}</p>
          <p className="mb-3 text-xs text-so-text-secondary">
            {form.startTime}–{form.endTime} · {formatDays(form.days)}
          </p>
          <div className="flex flex-col gap-1.5">
            <span className="w-fit rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
              Priority: {PRIORITY_LABELS[form.priority] ?? form.priority}
            </span>
            <span className="w-fit rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
              Trigger / Priority below {form.minimumVehicleBatteryPercent}% SoC
            </span>
            <span className="w-fit rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
              Max {form.maximumConcurrentSessions} concurrent sessions / hub
            </span>
          </div>
        </Card>
      </div>

      <Card className="flex items-center gap-2 px-4 py-2.5">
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
          Waitlisted fleet charging requests during {form.startTime}–{form.endTime} ({formatDays(form.days)}) will rank using{' '}
          {PRIORITY_LABELS[form.priority] ?? form.priority}.
        </Confirm>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- SO-05 · Smart charging policies

export default function UI15ChargingPolicyPage() {
  const network = useNetwork();
  const [policies, setPolicies] = useState([]);
  const [loadingPolicies, setLoadingPolicies] = useState(true);
  const [policyError, setPolicyError] = useState(null);
  const [editing, setEditing] = useState(null); // policy id | 'new'
  const [toast, setToast] = useState(null);
  const [togglingId, setTogglingId] = useState(null);

  const [selectedHubId, setSelectedHubId] = useState('');
  const [queueData, setQueueData] = useState(null);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState(null);

  const flash = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2800);
  }, []);

  const loadPolicies = useCallback(async () => {
    setLoadingPolicies(true);
    setPolicyError(null);
    try {
      const items = await fetchChargingPolicyDetailsList();
      setPolicies(items.filter(Boolean));
    } catch (err) {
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

  const handleToggleActive = async (policy) => {
    setTogglingId(policy.id);
    try {
      if (policy.isActive) {
        await deactivateChargingPolicy(policy.id);
        flash(`${policy.name} deactivated`);
      } else {
        await activateChargingPolicy(policy.id);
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

  if (editing) {
    return (
      <PolicyEditor
        policy={editing === 'new' ? null : policies.find((p) => p.id === editing)}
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
  const activeCount = policies.filter((p) => p.isActive).length;
  const inactiveCount = policies.length - activeCount;

  const pct = (h) => `${(h / 24) * 100}%`;
  const bars = (p) => {
    const startH = toHours(p.startTime);
    const endH = toHours(p.endTime);
    if (startH === endH) return [[0, 24]];
    return startH < endH ? [[startH, endH]] : [[startH, 24], [0, endH]];
  };

  const selectedHub = hubs.find((h) => h.id === selectedHubId);
  const queueItems = queueData?.items ?? [];

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title="Smart charging"
        meta="Policies rank waiting fleet & private charging requests stored in PostgreSQL"
        actions={
          <Button variant="primary" onClick={() => setEditing('new')}>
            New policy
          </Button>
        }
      />

      {policyError && <Toast>{policyError}</Toast>}

      {/* CHANGED: remove rigid w-[768px] and stack policies + queue cleanly on narrower screens */}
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
              const isDefault = p.id === 'POL-001';
              return (
                <div key={p.id} className="flex items-start gap-4 border-t border-so-border px-4 py-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] leading-5 font-medium">{p.name}</span>
                      <span className="text-xs text-so-text-muted">{p.id}</span>
                      <Tag tone={p.isActive ? 'available' : 'neutral'} hollow={!p.isActive}>
                        {isDefault && p.isActive ? 'Active · default' : p.isActive ? 'Active' : 'Inactive'}
                      </Tag>
                    </div>
                    <p className="text-xs text-so-text-secondary">
                      {p.startTime}–{p.endTime} · {formatDays(p.days)}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <span className="rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
                        {PRIORITY_LABELS[p.priority] ?? p.priority}
                      </span>
                      <span className="rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
                        Battery &lt; {p.minimumVehicleBatteryPercent}%
                      </span>
                      <span className="rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
                        Max {p.maximumConcurrentSessions} concurrent
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {!isDefault && (
                      <Button
                        variant="ghost"
                        disabled={togglingId === p.id}
                        onClick={() => handleToggleActive(p)}
                      >
                        {p.isActive ? 'Deactivate' : 'Activate'}
                      </Button>
                    )}
                    <Button onClick={() => setEditing(p.id)}>Edit</Button>
                  </div>
                </div>
              );
            })}
          </Card>

          <Card className="px-4 py-3">
            <div className="mb-2.5 flex items-baseline gap-2.5">
              <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">Which policy runs when</h3>
              <span className="text-xs text-so-text-muted">
                today, {now.toLocaleDateString('en-GB', { weekday: 'long' })} · now{' '}
                {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
            {/* CHANGED: fluid percentage-based 24h timeline so it never overflows horizontally */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-3">
                <span className="w-[140px] shrink-0 sm:w-[180px]" />
                <div className="relative h-4 min-w-0 flex-1">
                  {[0, 4, 8, 12, 16, 20, 24].map((h) => (
                    <span
                      key={h}
                      className={`absolute top-0 text-xs text-so-text-muted ${h === 24 ? '-translate-x-full' : h > 0 ? '-translate-x-1/2' : ''}`}
                      style={{ left: pct(h) }}
                    >
                      {pad(h)}
                    </span>
                  ))}
                </div>
              </div>
              <div className="relative flex flex-col gap-2">
                {policies.map((p) => {
                  const isDefault = p.id === 'POL-001';
                  const color = !p.isActive ? 'bg-so-border-strong' : isDefault ? 'bg-[#9db5a7]' : 'bg-so-primary';
                  return (
                    <div key={p.id} className="flex items-center gap-3">
                      <span className="w-[140px] shrink-0 truncate text-xs text-so-text-secondary sm:w-[180px]">
                        {p.name} · {p.isActive ? formatDays(p.days) : 'inactive'}
                      </span>
                      <div className="relative h-[18px] min-w-0 flex-1 rounded-[4px] bg-so-subtle">
                        {bars(p).map(([a, b]) => (
                          <span
                            key={a}
                            className={`absolute top-0 h-[18px] rounded-[4px] ${color}`}
                            style={{ left: pct(a), width: `max(4px, ${((b - a) / 24) * 100}%)` }}
                          />
                        ))}
                        <span
                          className="pointer-events-none absolute -top-0.5 h-[22px] w-0.5 rounded bg-so-danger"
                          style={{ left: pct(hour) }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <p className="mt-2.5 text-xs text-so-text-muted">
              Active time-windowed policies override default POL-001 when their window and weekday match.
            </p>
          </Card>
        </div>

        {/* CHANGED: responsive queue panel width */}
        <Card className="w-full min-w-0 shrink-0 overflow-hidden xl:w-[360px]">
          <div className="flex flex-col gap-2 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">
                Queue now {selectedHub ? `· ${selectedHub.name}` : ''}
              </h3>
              <Button variant="ghost" disabled={queueLoading || !selectedHubId} onClick={() => loadQueue(selectedHubId)}>
                {queueLoading ? 'Refreshing…' : 'Refresh'}
              </Button>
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
              {queueItems.length} in queue · {queueData?.activeChargingCount ?? 0}/
              {queueData?.maximumConcurrentSessions ?? 0} active sessions ·{' '}
              {queueData?.appliedPolicy
                ? `${queueData.appliedPolicy.name} (${PRIORITY_LABELS[queueData.appliedPolicy.priority] ?? queueData.appliedPolicy.priority})`
                : 'default policy'}
            </p>
          </div>

          {queueError && <p className="border-t border-so-border px-4 py-3 text-xs text-so-danger">{queueError}</p>}

          {!queueError && queueItems.length === 0 && (
            <p className="border-t border-so-border px-4 py-3 text-[13px] text-so-text-muted">
              {queueLoading ? 'Loading fleet charging requests…' : 'No hub vehicles queued for charging here.'}
            </p>
          )}

          {queueItems.map((item, i) => {
            const minPct = queueData?.appliedPolicy?.minimumVehicleBatteryPercent ?? 20;
            const isCharging = item.status === 'CHARGING';
            return (
              <div key={item.reservationId ?? item.sessionId} className="flex items-center gap-3 border-t border-so-border px-4 py-2.5">
                <span
                  className={`grid size-[22px] shrink-0 place-items-center rounded-full text-xs font-medium ${
                    isCharging ? 'bg-so-primary text-white' : 'bg-so-subtle'
                  }`}
                >
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] leading-5 font-medium">
                    {item.vehicleCode} · {item.sessionId}
                  </p>
                  <p className="truncate text-xs text-so-text-secondary">
                    {item.slotNumber ?? 'Bay —'} · {item.chargerCode} · {fmtQueueTime(item.scheduledStartTime)} ·{' '}
                    {item.priorityReason}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  <span
                    className={`font-display text-[13px] font-semibold ${
                      item.currentBattery < minPct ? 'text-so-danger' : ''
                    }`}
                  >
                    {item.currentBattery}%
                  </span>
                  <Tag tone={isCharging ? 'available' : 'neutral'} hollow={!isCharging}>
                    {isCharging ? 'Charging' : 'Pending'}
                  </Tag>
                </div>
              </div>
            );
          })}
          <p className="border-t border-so-border px-4 py-3 text-xs text-so-text-muted">
            Hub fleet vehicles with SoC &lt; {Math.max(30, queueData?.appliedPolicy?.minimumVehicleBatteryPercent ?? 20)}% are auto-queued on return.
          </p>
        </Card>
      </div>
      {toast && <Toast>{toast}</Toast>}
    </div>
  );
}
