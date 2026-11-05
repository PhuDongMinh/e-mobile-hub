import { useMemo, useState } from 'react';
import { Button, Card, Confirm, Field, PageHeader, Tag, Toast, inputClass } from '../../components/operator/NetworkParts.jsx';
import { useNetwork } from '../../services/networkService.js';
import { act, useSoStore } from '../../services/soStore.js';

// Ranking rules a policy can chain, in priority order (UC-13).
const RULES = {
  battery: { label: (v) => `Battery < ${v}% first`, then: (v) => `Then battery < ${v}%`, value: { label: 'Battery below (%)', min: 5, max: 50, def: 20 } },
  reservation: { label: (v) => (v ? `Reservations in next ${v} min first` : 'Upcoming reservations first'), then: (v) => (v ? `Then reservations in next ${v} min` : 'Then upcoming reservations'), value: { label: 'Within (min)', min: 0, max: 240, def: 60, optional: true } },
  fifo: { label: () => 'First come, first served', then: () => 'Then first come, first served' },
  private: { label: () => 'Private EVs by booked end time', then: () => 'Private EVs by booked end time' },
  fleet: { label: (v) => `Charge shared fleet to ${v}%`, then: (v) => `Then charge shared fleet to ${v}%`, value: { label: 'Target (%)', min: 50, max: 100, def: 90 } },
  defer: { label: (v) => `Private EVs deferred to 0${v}:00`, then: (v) => `Private EVs deferred to 0${v}:00`, value: { label: 'Defer until (hour)', min: 0, max: 9, def: 5 } },
};
const ruleText = (r, i) => `${i + 1}. ${(i ? RULES[r.key].then : RULES[r.key].label)(r.value)}`;
const pad = (n) => String(n).padStart(2, '0');
const windowText = (p) => (p.start === 0 && p.end === 24 ? 'whenever no other policy applies' : `${pad(p.start)}:00–${pad(p.end % 24)}:00, ${p.days}`);
const scopeText = (p, hubs) => (p.hubs.length ? p.hubs.map((c) => hubs.find((h) => h.code === c)?.name.split(' ').slice(0, 2).join(' ') ?? c).map((n, i) => `${p.hubs[i]} ${n}`).join(' · ') : 'All hubs');
const covers = (p, hour) => (p.start <= p.end ? hour >= p.start && hour < p.end : hour >= p.start || hour < p.end);
const STATUS = { active: ['available', 'Active'], draft: ['neutral', 'Draft'], inactive: ['neutral', 'Inactive'] };

/** Which active policy ranks the queue at a hub right now: a scoped one wins over the default. */
function policyFor(policies, hubCode, hour) {
  const active = policies.filter((p) => p.status === 'active');
  return active.find((p) => !p.isDefault && (p.hubs.length === 0 || p.hubs.includes(hubCode)) && covers(p, hour)) ?? active.find((p) => p.isDefault);
}

/** Ranks vehicles waiting to charge at a hub with the policy’s rules (battery and arrival are the data we have). */
function rankQueue(waiting, policy) {
  const cmp = (a, b) => {
    for (const r of policy?.rules ?? []) {
      if (r.key === 'battery') {
        const d = Number(a.battery < r.value) - Number(b.battery < r.value);
        if (d) return -d;
      }
      if (r.key === 'fleet' && a.battery !== b.battery) return a.battery - b.battery;
      if (r.key === 'fifo') return a.order - b.order;
    }
    return a.battery - b.battery;
  };
  return [...waiting].sort(cmp).map((v) => ({ ...v, by: policy?.rules.find((r) => r.key === 'battery' && v.battery < r.value) ? `Battery < ${policy.rules.find((r) => r.key === 'battery').value}%` : 'FIFO' }));
}

// --------------------------------------------------------------------------- SO-05A / SO-05B / SO-05F · Edit policy

function PolicyEditor({ policy, hubs, onClose, onSaved }) {
  const isNew = !policy;
  const [form, setForm] = useState(() =>
    policy ? structuredClone(policy) : { id: `policy-${Date.now()}`, name: '', version: 1, status: 'draft', hubs: [], start: 22, end: 6, days: 'Every day', rules: [{ key: 'battery', value: 20 }] },
  );
  const [confirm, setConfirm] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const errors = {};
  if (!form.name.trim()) errors.name = 'Give the policy a name.';
  if (!form.isDefault && form.start === form.end) errors.window = 'Start and end can’t be the same hour.';
  form.rules.forEach((r, i) => {
    const spec = RULES[r.key].value;
    if (spec && !(spec.optional && !r.value) && !(r.value >= spec.min && r.value <= spec.max)) errors[`rule${i}`] = `${spec.min}–${spec.max}`;
  });
  if (!form.rules.length) errors.rules = 'Add at least one rule.';
  const valid = Object.keys(errors).length === 0;

  const save = (activate) => {
    const version = activate && policy?.status === 'active' ? form.version + 1 : form.version;
    const next = { ...form, name: form.name.trim(), version, status: activate ? 'active' : form.status === 'active' ? 'active' : 'draft', editedAt: new Date().toISOString(), editedBy: 'Trần Quốc Minh' };
    act({ module: 'Smart charging', action: activate ? 'Activated policy' : isNew ? 'Created policy draft' : 'Saved policy', target: `${next.name} v${next.version}`, detail: `${scopeText(next, hubs)} · ${windowText(next)}` }, (s) => {
      const i = s.policies.findIndex((p) => p.id === next.id);
      if (i >= 0) s.policies[i] = next;
      else s.policies.push(next);
    });
    setConfirm(false);
    onSaved(activate ? `${next.name} v${next.version} is now active` : `${next.name} saved as draft`);
  };
  const move = (i, d) => {
    const rules = [...form.rules];
    [rules[i], rules[i + d]] = [rules[i + d], rules[i]];
    set({ rules });
  };
  const unused = Object.keys(RULES).filter((k) => !form.rules.some((r) => r.key === k));

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title={isNew ? 'New policy' : `Edit policy — ${policy.name} v${policy.version}`}
        meta={isNew ? 'Starts as a draft · drafts never run' : policy.status === 'active' ? 'Saving an active policy publishes it as the next version' : 'Draft'}
      />
      <div className="flex items-start gap-3">
        <Card className="flex min-w-0 flex-1 flex-col gap-5 p-5">
          <Field label="Policy name" error={errors.name}>
            <input value={form.name} onChange={(e) => set({ name: e.target.value })} className={`${inputClass(errors.name)} max-w-[420px]`} />
          </Field>
          {!form.isDefault && (
            <>
              <Field label="Applies to" hint="No hub selected = all hubs">
                <div className="flex flex-wrap gap-1.5">
                  {hubs.map((h) => {
                    const on = form.hubs.includes(h.code);
                    return (
                      <button key={h.id} type="button" onClick={() => set({ hubs: on ? form.hubs.filter((c) => c !== h.code) : [...form.hubs, h.code] })} className={`rounded-full px-3 py-[5px] text-[13px] ${on ? 'bg-so-inverse text-white' : 'border border-so-border-strong bg-white'}`}>
                        {h.code} {h.name.split(' ').slice(0, 2).join(' ')}
                      </button>
                    );
                  })}
                </div>
              </Field>
              <div className="flex gap-4">
                <Field label="From" error={errors.window}>
                  <select value={form.start} onChange={(e) => set({ start: Number(e.target.value) })} className={`${inputClass(errors.window)} w-32`}>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{`${pad(h)}:00`}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Until">
                  <select value={form.end} onChange={(e) => set({ end: Number(e.target.value) })} className={`${inputClass(errors.window)} w-32`}>
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{`${pad(h)}:00`}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Days">
                  <select value={form.days} onChange={(e) => set({ days: e.target.value })} className={`${inputClass()} w-40`}>
                    {['Every day', 'Mon–Fri', 'Sat–Sun'].map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                </Field>
              </div>
            </>
          )}
          <Field label="Ranking rules" error={errors.rules} hint="Waiting requests are ranked by rule 1, ties by rule 2, and so on.">
            <div className="flex flex-col gap-2">
              {form.rules.map((r, i) => {
                const spec = RULES[r.key].value;
                return (
                  <div key={r.key} className="flex items-center gap-3 rounded-so-md border border-so-border px-3 py-2">
                    <span className="grid size-[22px] place-items-center rounded-full bg-so-subtle text-xs font-medium">{i + 1}</span>
                    <span className="min-w-0 flex-1 text-[13px]">{RULES[r.key].label(r.value)}</span>
                    {spec && (
                      <label className="flex items-center gap-2 text-xs text-so-text-secondary">
                        {spec.label}
                        <input
                          value={r.value ?? ''}
                          onChange={(e) => set({ rules: form.rules.map((x, j) => (j === i ? { ...x, value: e.target.value === '' ? undefined : Number(e.target.value) } : x)) })}
                          inputMode="numeric"
                          className={`h-8 w-16 rounded-so-sm border px-2 text-[13px] text-so-text ${errors[`rule${i}`] ? 'border-so-danger bg-so-danger-bg' : 'border-so-border-strong'}`}
                        />
                      </label>
                    )}
                    <Button variant="ghost" className="px-2" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                      ↑
                    </Button>
                    <Button variant="ghost" className="px-2" disabled={i === form.rules.length - 1} onClick={() => move(i, 1)} aria-label="Move down">
                      ↓
                    </Button>
                    <Button variant="ghost" className="px-2 text-so-danger" onClick={() => set({ rules: form.rules.filter((_, j) => j !== i) })} aria-label="Remove rule">
                      ×
                    </Button>
                  </div>
                );
              })}
              {Object.keys(errors).some((k) => k.startsWith('rule')) && <span className="text-xs text-so-danger">Some thresholds are out of range — check the highlighted values.</span>}
              {unused.length > 0 && (
                <select value="" onChange={(e) => set({ rules: [...form.rules, { key: e.target.value, value: RULES[e.target.value].value?.def }] })} className={`${inputClass()} max-w-[320px] text-so-text-secondary`}>
                  <option value="" disabled>
                    + Add rule
                  </option>
                  {unused.map((k) => (
                    <option key={k} value={k}>
                      {RULES[k].label(RULES[k].value?.def)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </Field>
        </Card>
        <Card className="w-[340px] shrink-0 p-4">
          <p className="mb-2 text-[11px] leading-4 font-semibold tracking-[0.6px] text-so-text-secondary uppercase">Preview</p>
          <p className="text-[13px] font-medium">
            {form.name || 'Untitled'} v{form.version}
          </p>
          <p className="mb-2 text-xs text-so-text-secondary">
            {scopeText(form, hubs)} · {windowText(form)}
          </p>
          <div className="flex flex-col gap-1.5">
            {form.rules.map((r, i) => (
              <span key={r.key} className="w-fit rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
                {ruleText(r, i)}
              </span>
            ))}
          </div>
        </Card>
      </div>
      <Card className="flex items-center gap-2 px-4 py-2.5">
        <p className="flex-1 text-xs text-so-text-muted">{valid ? 'Ready to save.' : 'Fix the highlighted fields to save.'}</p>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {!form.isDefault && (
          <Button disabled={!valid} onClick={() => save(false)}>
            Save draft
          </Button>
        )}
        <Button variant="primary" disabled={!valid} onClick={() => setConfirm(true)}>
          {policy?.status === 'active' ? 'Publish new version' : 'Activate'}
        </Button>
      </Card>
      {confirm && (
        <Confirm title={`Activate ${form.name} v${policy?.status === 'active' ? form.version + 1 : form.version}?`} confirmLabel="Activate" onCancel={() => setConfirm(false)} onConfirm={() => save(true)}>
          From the next scheduling cycle, waiting charging requests at {scopeText(form, hubs)} are ranked by these rules during {windowText(form)}.
        </Confirm>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- SO-05 · Smart charging policies

export default function UI15ChargingPolicyPage() {
  const network = useNetwork();
  const policies = useSoStore((s) => s.policies);
  const [editing, setEditing] = useState(null); // policy id | 'new'
  const [toast, setToast] = useState(null);
  const now = new Date();
  const hour = now.getHours() + now.getMinutes() / 60;

  // The queue panel follows the hub with the fewest online ports relative to demand.
  const queueHub = useMemo(() => {
    if (!network) return null;
    return [...network.hubs].filter((h) => h.portsTotal).sort((a, b) => a.portsOnline / a.portsTotal - b.portsOnline / b.portsTotal)[0] ?? network.hubs[0];
  }, [network]);

  if (!network) return <p className="text-[13px] text-so-text-muted">Loading policies…</p>;

  const flash = (msg) => {
    setEditing(null);
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };
  if (editing) return <PolicyEditor policy={policies.find((p) => p.id === editing)} hubs={network.hubs} onClose={() => setEditing(null)} onSaved={flash} />;

  const running = policyFor(policies, queueHub?.code, Math.floor(hour));
  const waiting = network.vehicles
    .filter((v) => v.hubId === queueHub?.id && (v.status === 'CHARGING' || (v.battery != null && v.battery < 40)))
    .map((v, order) => ({ ...v, order }));
  const queue = rankQueue(waiting, running).slice(0, 8);
  const activeCount = policies.filter((p) => p.status === 'active').length;
  const draftCount = policies.filter((p) => p.status === 'draft').length;
  const TL_LEFT = 200;
  const TL_W = 536;
  const x = (h) => TL_LEFT + (h / 24) * TL_W;
  const bars = (p) => (p.start <= p.end ? [[p.start, p.end]] : [[p.start, 24], [0, p.end]]);

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title="Smart charging"
        meta="Policies rank waiting charging requests when ports are scarce"
        actions={
          <Button variant="primary" onClick={() => setEditing('new')}>
            New policy
          </Button>
        }
      />
      <div className="flex items-start gap-3">
        <div className="flex w-[768px] shrink-0 flex-col gap-3">
          <Card className="overflow-hidden">
            <div className="flex items-center px-4 py-3">
              <h3 className="flex-1 font-display text-base leading-6 font-bold tracking-[-0.1px]">Policies</h3>
              <span className="text-xs text-so-text-muted">
                {activeCount} active · {draftCount} draft
              </span>
            </div>
            {policies.map((p) => {
              const [tone, label] = STATUS[p.status];
              return (
                <div key={p.id} className="flex items-start gap-4 border-t border-so-border px-4 py-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] leading-5 font-medium">{p.name}</span>
                      <span className="text-xs text-so-text-muted">v{p.version}</span>
                      <Tag tone={tone} hollow={tone === 'neutral'}>
                        {p.isDefault && p.status === 'active' ? 'Active · default' : label}
                      </Tag>
                    </div>
                    <p className="text-xs text-so-text-secondary">
                      {scopeText(p, network.hubs)}
                      {p.isDefault ? ', ' : ' · '}
                      {windowText(p)}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {p.rules.map((r, i) => (
                        <span key={r.key} className="rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
                          {ruleText(r, i)}
                        </span>
                      ))}
                    </div>
                    <p className="text-xs text-so-text-muted">
                      Edited {new Date(p.editedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · {p.status === 'active' ? p.editedBy : 'not active'}
                    </p>
                  </div>
                  <Button onClick={() => setEditing(p.id)}>{p.status === 'draft' ? 'Continue draft' : 'Edit'}</Button>
                </div>
              );
            })}
          </Card>

          <Card className="px-4 py-3">
            <div className="mb-2.5 flex items-baseline gap-2.5">
              <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">Which policy runs when</h3>
              <span className="text-xs text-so-text-muted">
                today, {now.toLocaleDateString('en-GB', { weekday: 'long' })} · now {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
            <div className="relative" style={{ height: 22 + policies.length * 26 }}>
              {[0, 4, 8, 12, 16, 20, 24].map((h) => (
                <span key={h} className="absolute top-0 text-xs text-so-text-muted" style={{ left: h === 24 ? x(24) - 15 : x(h) }}>
                  {pad(h)}
                </span>
              ))}
              {policies.map((p, i) => {
                const top = 16 + i * 26;
                const color = p.status !== 'active' ? 'bg-so-border-strong' : p.isDefault ? 'bg-[#9db5a7]' : 'bg-so-primary';
                // The default yields to scoped policies only at the hubs they cover, so its bar stays full width.
                return (
                  <div key={p.id}>
                    <span className="absolute w-[190px] truncate text-xs text-so-text-secondary" style={{ top: top + 3 }}>
                      {p.name} v{p.version} · {p.status === 'draft' ? 'draft' : p.hubs.length ? p.hubs.map((c) => c.replace('HUB-', '')).join(', ') : 'all hubs'}
                    </span>
                    <span className="absolute h-[18px] rounded-[4px] bg-so-subtle" style={{ top, left: TL_LEFT, width: TL_W }} />
                    {bars(p).map(([a, b]) => (
                      <span key={a} className={`absolute h-[18px] rounded-[4px] ${color}`} style={{ top, left: x(a), width: x(b) - x(a) }} />
                    ))}
                  </div>
                );
              })}
              <span className="absolute w-0.5 rounded bg-so-danger" style={{ top: 12, left: x(hour), height: 10 + policies.length * 26 }} />
            </div>
            <p className="mt-2.5 text-xs text-so-text-muted">Scoped policies override the default only at the hubs and hours they cover. Drafts never run.</p>
          </Card>
        </div>

        <Card className="min-w-0 flex-1 overflow-hidden">
          <div className="px-4 py-3">
            <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">Queue now · {queueHub?.name}</h3>
            <p className="text-xs text-so-text-secondary">
              {queue.length} waiting · {queueHub?.portsOnline} of {queueHub?.portsTotal} ports online · ranked by {running ? `${running.name} v${running.version}` : 'no active policy'}
            </p>
          </div>
          {queue.length === 0 && <p className="border-t border-so-border px-4 py-3 text-[13px] text-so-text-muted">Nobody is waiting to charge here.</p>}
          {queue.map((v, i) => (
            <div key={v.id} className="flex items-center gap-3 border-t border-so-border px-4 py-2">
              <span className={`grid size-[22px] shrink-0 place-items-center rounded-full text-xs font-medium ${i < (queueHub?.portsOnline ?? 0) ? 'bg-so-primary text-white' : 'bg-so-subtle'}`}>{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] leading-5">
                  {v.code} · Shared {v.kind.toLowerCase()}
                </p>
                <p className="truncate text-xs text-so-text-secondary">ranked by: {v.by}</p>
              </div>
              <span className={`font-display text-[13px] font-semibold ${v.battery < 20 ? 'text-so-danger' : ''}`}>{v.battery}%</span>
            </div>
          ))}
          <p className="border-t border-so-border px-4 py-3 text-xs text-so-text-muted">Top {queueHub?.portsOnline ?? 0} get the online ports.</p>
        </Card>
      </div>
      {toast && <Toast>{toast}</Toast>}
    </div>
  );
}
