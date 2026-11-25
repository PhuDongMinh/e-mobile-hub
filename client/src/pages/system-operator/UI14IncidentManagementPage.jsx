import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { isChargerOnline } from '@e-mobile-hub/shared/charging/policy';
import { Button, Card, Confirm, Drawer, Field, PageHeader, Segmented, Tabs, Tag, Toast, inputClass } from '../../components/operator/NetworkParts.jsx';
// CHANGED: Import refreshNetwork & real Incident API helpers
import { refreshNetwork, useNetwork } from '../../services/networkService.js';
import { act, dismissIncidentApi, dispatchIncidentApi, updateIncidentApi } from '../../services/soStore.js';

const TYPES = ['Charging fault', 'Vehicle fault', 'Parking sensor', 'Hub facility', 'Other'];
const SEVERITY = [
  { id: 'LOW', label: 'Low', hint: 'Any time', tone: 'neutral' },
  { id: 'MEDIUM', label: 'Medium', hint: 'Today', tone: 'info' },
  { id: 'HIGH', label: 'High', hint: 'Within 2 h', tone: 'warning' },
  { id: 'CRITICAL', label: 'Critical', hint: 'Now · locks', tone: 'danger' },
];
const SEV = Object.fromEntries(SEVERITY.map((s) => [s.id, s]));
const BAR = { CRITICAL: 'bg-so-danger', HIGH: 'bg-so-warning', MEDIUM: 'bg-[#2f5fc4]', LOW: 'bg-so-border-strong' };
const TEAMS = [
  { id: 'Team A', skill: 'Electrical · charging', load: 1, eta: '25 min' },
  { id: 'Team B', skill: 'Mechanical · vehicles', load: 2, eta: '40 min' },
  { id: 'Team C', skill: 'General · parking & facility', load: 0, eta: '15 min' },
];
const STEPS = ['Review', 'Classify', 'Isolate', 'Dispatch'];
// What the maintenance team reported back from its workspace (MT-02).
const teamState = (inc) => (inc.workDone ? 'fix reported' : inc.blocked ? 'blocked' : inc.status === 'IN_PROGRESS' ? 'repairing' : inc.status === 'ASSIGNED' ? 'not accepted' : 'done');

const sinceLabel = (iso) => {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h ${String(min % 60).padStart(2, '0')}` : `${Math.floor(h / 24)} d`;
};
const stepOf = (inc) => (inc.status === 'REPORTED' ? (inc.severity ? (inc.locked ? 3 : 2) : 0) : 4);
const isOpen = (inc) => ['REPORTED', 'ASSIGNED', 'IN_PROGRESS'].includes(inc.status);
const resolvedToday = (inc) => ['RESOLVED', 'REJECTED', 'CLOSED'].includes(inc.status) && new Date(inc.closedAt ?? inc.reportedAt).toDateString() === new Date().toDateString();

/** Resources an incident touches: the target itself, or every faulted port when the whole hub is down. */
function affectedOf(inc, network) {
  if (inc.targetType === 'CHARGING_POINT' && /all/i.test(inc.title)) {
    return network.charging.filter((c) => c.hubId === inc.hubId && !isChargerOnline(c.status)).map((c) => c.code);
  }
  return inc.targetCode ? [inc.targetCode] : [];
}

function Stepper({ step }) {
  return (
    <div className="flex">
      {STEPS.map((name, i) => {
        const done = i < step;
        const current = i === step;
        return (
          <div key={name} className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex items-center">
              <span
                className={`grid size-5 shrink-0 place-items-center rounded-full bg-white ${current ? 'border-2 border-so-text' : done ? 'border-2 border-so-primary bg-so-primary' : 'border-[1.5px] border-so-border-strong'}`}
              >
                {current && <span className="size-2 rounded-so-sm bg-so-text" />}
                {done && <span className="text-[10px] leading-none text-white">✓</span>}
              </span>
              {i < STEPS.length - 1 && <span className={`h-0.5 flex-1 rounded-[1px] ${done ? 'bg-so-primary' : 'bg-so-border'}`} />}
            </div>
            <p className={`text-[13px] leading-5 ${current ? 'font-medium' : 'text-xs leading-4 text-so-text-muted'}`}>{name}</p>
            <p className="text-xs text-so-text-muted">{current ? 'now' : name === 'Isolate' ? 'automatic' : ' '}</p>
          </div>
        );
      })}
    </div>
  );
}

function Section({ title, aside, children }) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center">
        <p className="flex-1 text-[11px] leading-4 font-semibold tracking-[0.6px] text-so-text-secondary uppercase">{title}</p>
        {aside}
      </div>
      {children}
    </div>
  );
}

// --------------------------------------------------------------------------- SO-03C · Dispatch drawer

function DispatchDrawer({ inc, hub, reassign, onClose, onDone }) {
  const [team, setTeam] = useState(inc.type === 'Vehicle fault' ? 'Team B' : inc.type === 'Charging fault' ? 'Team A' : 'Team C');
  const [priority, setPriority] = useState(inc.severity === 'CRITICAL' ? 'now' : 'next');
  const [note, setNote] = useState('');
  // CHANGED: Wire incident dispatch to POST /api/v1/incidents/:id/dispatch (auto-creates MaintenanceTask)
  const send = async () => {
    act({ module: 'Incidents', action: reassign ? 'Reassigned incident' : 'Dispatched to maintenance', target: inc.id, detail: `${team} · ${priority === 'now' ? 'start now' : 'next in queue'}` }, (s) => {
      s.incidents[inc.id] = { ...s.incidents[inc.id], status: 'ASSIGNED', team, priority, note: note.trim() || undefined, dispatchedAt: new Date().toISOString() };
    });
    try {
      await dispatchIncidentApi(inc.id, { team, priority, note: note.trim() || undefined });
      await refreshNetwork();
    } catch {
      // Keep local optimistic update if offline
    }
    onDone(`${inc.id} ${reassign ? 'reassigned' : 'dispatched'} to ${team}`);
  };
  return (
    <Drawer
      title={reassign ? `Reassign ${inc.id}` : `Dispatch ${inc.id}`}
      subtitle={`${inc.title} · ${hub?.code ?? inc.hubId}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={send}>
            {reassign ? 'Reassign team' : 'Send to maintenance'}
          </Button>
        </>
      }
    >
      <Field label="Maintenance team">
        <div className="flex flex-col gap-2">
          {TEAMS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTeam(t.id)}
              disabled={reassign && t.id === inc.team}
              className={`flex items-center gap-3 rounded-so-md border px-3 py-2.5 text-left disabled:opacity-40 ${team === t.id ? 'border-so-text bg-so-subtle' : 'border-so-border'}`}
            >
              <span className={`size-4 rounded-full border-2 ${team === t.id ? 'border-[5px] border-so-text' : 'border-so-border-strong'}`} />
              <span className="flex-1">
                <span className="block text-[13px] font-medium">{t.id}</span>
                <span className="block text-xs text-so-text-secondary">{t.skill}</span>
              </span>
              <span className="text-right text-xs text-so-text-secondary">
                {t.load} open · ETA {t.eta}
              </span>
            </button>
          ))}
        </div>
      </Field>
      <Field label="Priority">
        <Segmented
          value={priority}
          onChange={setPriority}
          options={[
            { id: 'now', label: 'Start now' },
            { id: 'next', label: 'Next in queue' },
          ]}
        />
      </Field>
      <Field label="Note for the team" hint="Optional · shown on the maintenance task">
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={`${inputClass()} h-auto py-2`} />
      </Field>
    </Drawer>
  );
}

// --------------------------------------------------------------------------- detail panel

function IncidentDetail({ inc, network, onToast }) {
  const hub = network.hubs.find((h) => h.id === inc.hubId);
  const affected = affectedOf(inc, network);
  const [type, setType] = useState(inc.type ?? '');
  const [severity, setSeverity] = useState(inc.severity ?? null);
  const [drawer, setDrawer] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const step = stepOf(inc);
  const open = isOpen(inc);

  // CHANGED: Wire incident triage/classify to PATCH /api/v1/incidents/:id
  const classify = async () => {
    act({ module: 'Incidents', action: 'Classified incident', target: inc.id, detail: `${type} · ${SEV[severity].label} · ${affected.length} resources locked` }, (s) => {
      s.incidents[inc.id] = { ...s.incidents[inc.id], type, severity, locked: true };
      // Isolate (automatic): locked charging points leave the scheduler until resolved.
      network.charging
        .filter((c) => affected.includes(c.code))
        .forEach((c) => {
          s.chargingEdits[c.id] = { ...s.chargingEdits[c.id], status: 'FAULTED', lockedBy: inc.id };
        });
    });
    try {
      await updateIncidentApi(inc.id, { type, severity, locked: true });
      await refreshNetwork();
    } catch {
      // Keep local optimistic update if offline
    }
    onToast(`${inc.id} classified · ${affected.length} resource${affected.length === 1 ? '' : 's'} locked`);
  };
  // CHANGED: Wire dismiss/resolve to POST /api/v1/incidents/:id/dismiss & PATCH /api/v1/incidents/:id
  const setStatus = async (status, action, msg) => {
    act({ module: 'Incidents', action, target: inc.id, detail: inc.team ?? '' }, (s) => {
      s.incidents[inc.id] = { ...s.incidents[inc.id], status, closedAt: ['RESOLVED', 'REJECTED'].includes(status) ? new Date().toISOString() : undefined };
      if (status === 'RESOLVED' || status === 'REJECTED') {
        network.charging
          .filter((c) => affected.includes(c.code))
          .forEach((c) => {
            s.chargingEdits[c.id] = { ...s.chargingEdits[c.id], status: 'AVAILABLE', lockedBy: undefined };
          });
      }
    });
    setConfirm(false);
    try {
      if (status === 'REJECTED') {
        await dismissIncidentApi(inc.id, { reason: 'Dismissed as false alarm by System Operator' });
      } else {
        await updateIncidentApi(inc.id, { status });
      }
      await refreshNetwork();
    } catch {
      // Keep local optimistic update if offline
    }
    onToast(msg);
  };

  const sev = inc.severity && SEV[inc.severity];
  const statusTag =
    inc.status === 'REJECTED' ? <Tag tone="neutral" hollow>Dismissed</Tag> : inc.status === 'RESOLVED' ? <Tag tone="available">Resolved</Tag> : sev ? <Tag tone={sev.tone} hollow={sev.tone === 'neutral'}>{sev.label}</Tag> : <Tag tone="neutral" hollow>Unclassified</Tag>;

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-6 pt-[18px] pb-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="text-xs text-so-text-muted">{inc.id}</span>
            {statusTag}
          </div>
          <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">{inc.title}</h3>
          <p className="text-xs text-so-text-secondary">
            {hub ? `${hub.code} ${hub.name}` : inc.hubId} · reported {new Date(inc.reportedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} by {inc.reporter || 'unknown'}
            {affected.length > 1 ? ` · ${affected.length} resources affected` : ''}
          </p>
        </div>
        {open && <Stepper step={step} />}
        {/* CHANGED: responsive detail body so Details card never squeezes or overflows */}
        <div className="flex flex-col gap-5 xl:flex-row xl:gap-6">
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <Section title="What was reported">
              <p className="text-[13px] leading-5">{inc.description || 'No description given.'}</p>
            </Section>
            <Section title="Affected resources" aside={affected.length > 0 && <span className={`text-xs ${inc.locked ? 'text-so-danger' : 'text-so-warning'}`}>{inc.locked ? 'Locked · not bookable' : 'Faulted · still bookable'}</span>}>
              <div className="flex flex-wrap gap-1.5">
                {affected.length === 0 && <span className="text-[13px] text-so-text-muted">None linked.</span>}
                {affected.map((code) => (
                  <span key={code} className="flex items-center gap-1 rounded-so-sm border border-[#efb8b8] bg-white px-2 py-[3px] text-xs text-so-danger">
                    <span className="size-1.5 rounded-[3px] bg-so-danger" />
                    {code}
                  </span>
                ))}
              </div>
            </Section>
          </div>
          <div className="w-full shrink-0 xl:w-[280px]">
            <Section title="Details">
              <div className="overflow-hidden rounded-so-md border border-so-border">
                {[
                  ['Target', inc.targetType ? inc.targetType.replace(/_/g, ' ').toLowerCase() : '—'],
                  ['Type', inc.type ?? 'not classified'],
                  ['Team', inc.team ? `${inc.team} · ${teamState(inc)}` : '—'],
                  ['Open for', sinceLabel(inc.reportedAt)],
                ].map(([k, v], i) => (
                  <div key={k} className={`flex px-3 py-[7px] ${i ? 'border-t border-so-border' : ''}`}>
                    <span className="flex-1 text-xs text-so-text-secondary">{k}</span>
                    <span className="font-display text-[13px] font-semibold capitalize">{v}</span>
                  </div>
                ))}
              </div>
            </Section>
          </div>
        </div>
        {inc.status === 'REPORTED' && !inc.locked && (
          <Section title="Classification">
            {/* CHANGED: stack type & severity on medium screens to prevent horizontal clipping */}
            <div className="flex flex-col gap-4 xl:flex-row">
              <Field label="Incident type">
                <select value={type} onChange={(e) => setType(e.target.value)} className={`${inputClass()} h-9 w-full xl:w-[240px]`}>
                  <option value="" disabled>
                    Select type
                  </option>
                  {TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </Field>
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="text-[13px] leading-5 font-medium">Severity</span>
                <div className="flex overflow-hidden rounded-so-md border border-so-border-strong">
                  {SEVERITY.map((s, i) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSeverity(s.id)}
                      className={`flex min-w-0 flex-1 flex-col px-3 py-2 text-left ${i ? 'border-l border-so-border' : ''} ${severity === s.id ? 'bg-so-inverse text-white' : ''}`}
                    >
                      <span className="text-[13px] leading-5 font-medium">{s.label}</span>
                      <span className={`text-xs ${severity === s.id ? 'text-so-inverse-muted' : 'text-so-text-secondary'}`}>{s.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <p className="text-xs text-so-text-muted">Pick a type and severity. Resources are locked automatically once the incident is classified.</p>
          </Section>
        )}
      </div>
      {open && (
        <div className="flex items-center gap-2 border-t border-so-border px-6 py-3">
          <p className="flex-1 text-xs text-so-text-muted">
            {/* CHANGED: Fallback to "Maintenance team" when team name is not set so it never shows "undefined" */}
            {step < 4 ? `Step ${Math.min(step + 1, 4)} of 4 · ${['review the report', 'classify', 'resources locked', 'dispatch to maintenance'][step]}` : `${inc.team || 'Maintenance team'} · ${inc.workDone ? `fix reported: ${inc.workDone}` : inc.blocked ? `blocked: ${inc.blocked}` : inc.status === 'IN_PROGRESS' ? 'repairing' : 'waiting for the team to accept'}`}
          </p>
          {inc.status === 'REPORTED' && (
            <Button variant="ghost" onClick={() => setConfirm(true)}>
              Dismiss as false alarm
            </Button>
          )}
          {inc.status === 'REPORTED' && !inc.locked && (
            <Button variant="primary" disabled={!type || !severity} onClick={classify}>
              Classify
            </Button>
          )}
          {inc.status === 'REPORTED' && inc.locked && (
            <Button variant="primary" onClick={() => setDrawer('dispatch')}>
              Dispatch to maintenance
            </Button>
          )}
          {inc.status === 'ASSIGNED' && <Button onClick={() => setDrawer('reassign')}>Reassign</Button>}
          {inc.status !== 'REPORTED' && (
            <Button variant="primary" onClick={() => setStatus('RESOLVED', 'Marked incident resolved', `${inc.id} resolved · resources released`)}>
              Mark resolved
            </Button>
          )}
        </div>
      )}
      {drawer && (
        <DispatchDrawer
          inc={inc}
          hub={hub}
          reassign={drawer === 'reassign'}
          onClose={() => setDrawer(null)}
          onDone={(msg) => {
            setDrawer(null);
            onToast(msg);
          }}
        />
      )}
      {confirm && (
        <Confirm title={`Dismiss ${inc.id}?`} confirmLabel="Dismiss incident" danger onCancel={() => setConfirm(false)} onConfirm={() => setStatus('REJECTED', 'Dismissed incident', `${inc.id} dismissed · reporter notified`)}>
          The reporter is told it was checked and no fault was found. Any locked resources are released.
        </Confirm>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- page

export default function UI14IncidentManagementPage() {
  const network = useNetwork();
  const [params] = useSearchParams();
  const [tab, setTab] = useState('open');
  const [selectedId, setSelectedId] = useState(params.get('id'));
  const [toast, setToast] = useState(null);

  const incidents = useMemo(() => network?.incidents ?? [], [network]);
  if (!network) return <p className="text-[13px] text-so-text-muted">Loading incidents…</p>;

  const open = incidents.filter(isOpen);
  const triage = open.filter((i) => i.status === 'REPORTED').sort((a, b) => new Date(a.reportedAt) - new Date(b.reportedAt));
  const maint = open.filter((i) => i.status !== 'REPORTED');
  const done = incidents.filter(resolvedToday);
  const list = tab === 'open' ? [...triage, ...maint] : done;
  const selected = incidents.find((i) => i.id === selectedId) ?? list[0];
  const hubLabel = (id) => {
    const h = network.hubs.find((x) => x.id === id);
    return h ? `${h.code} ${h.name.split(' ').slice(0, 2).join(' ')}` : id;
  };
  const flash = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const Row = (inc) => {
    const sev = inc.severity && SEV[inc.severity];
    return (
      <button
        key={inc.id}
        type="button"
        onClick={() => setSelectedId(inc.id)}
        className={`flex w-full items-start gap-3 border-b border-so-border px-4 py-2.5 text-left ${selected?.id === inc.id ? 'bg-so-subtle' : 'hover:bg-so-base'}`}
      >
        <span className={`h-12 w-[3px] shrink-0 rounded-[2px] ${sev ? BAR[inc.severity] : 'bg-so-border-strong'}`} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex text-xs text-so-text-muted">
            <span className="min-w-0 flex-1 truncate">
              {inc.id} · {hubLabel(inc.hubId)}
            </span>
            {sinceLabel(inc.reportedAt)}
          </span>
          <span className="truncate text-[13px] leading-5 font-medium">{inc.title}</span>
          <span className="flex items-center gap-2">
            {inc.status === 'REJECTED' ? <Tag tone="neutral" hollow>Dismissed</Tag> : inc.status === 'RESOLVED' ? <Tag tone="available">Resolved</Tag> : sev ? <Tag tone={sev.tone} hollow={sev.tone === 'neutral'}>{sev.label}</Tag> : <Tag tone="neutral" hollow>Unclassified</Tag>}
            <span className="truncate text-xs text-so-text-secondary">
              {inc.team ? `${inc.team} · ${['RESOLVED', 'REJECTED'].includes(inc.status) ? 'closed' : teamState(inc)}` : inc.reporter}
            </span>
          </span>
        </span>
      </button>
    );
  };
  const Group = ({ title, items }) =>
    items.length > 0 && (
      <>
        <p className="flex gap-1.5 px-4 pt-3 pb-1.5 text-[11px] leading-4 font-semibold tracking-[0.6px]">
          {title} <span className="text-so-text-muted">{items.length}</span>
        </p>
        {items.map(Row)}
      </>
    );

  return (
    // CHANGED: remove rigid min-h-[680px] & use responsive list width so Incidents fits cleanly in viewport
    <div className="flex h-full min-h-0 flex-col gap-3">
      <PageHeader title="Incidents" meta={`${open.length} open · ${triage.length} need triage · ${done.length} closed today`} />
      <Card className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex w-[280px] shrink-0 flex-col border-r border-so-border lg:w-[330px] xl:w-[380px]">
          <Tabs
            tabs={[
              { id: 'open', label: 'Open', count: open.length },
              { id: 'resolved', label: 'Resolved today', count: done.length },
            ]}
            value={tab}
            onChange={(t) => {
              setTab(t);
              setSelectedId(null);
            }}
          />
          <div className="min-h-0 flex-1 overflow-auto">
            {tab === 'open' ? (
              <>
                <Group title="NEEDS TRIAGE" items={triage} />
                <Group title="WITH MAINTENANCE" items={maint} />
              </>
            ) : (
              done.map(Row)
            )}
            {list.length === 0 && <p className="px-4 py-6 text-center text-[13px] text-so-text-muted">{tab === 'open' ? 'Queue clear — nothing to triage.' : 'Nothing closed today yet.'}</p>}
          </div>
        </div>
        {selected ? <IncidentDetail key={`${selected.id}-${selected.status}-${selected.locked}`} inc={selected} network={network} onToast={flash} /> : <div className="grid flex-1 place-items-center text-[13px] text-so-text-muted">Select an incident.</div>}
      </Card>
      {toast && <Toast>{toast}</Toast>}
    </div>
  );
}
