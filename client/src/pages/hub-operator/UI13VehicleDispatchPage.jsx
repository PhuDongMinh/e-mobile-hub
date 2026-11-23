import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { APP_ROUTES } from '../../app/routes.js';
import { Button, Tag, Toast } from '../../components/operator/NetworkParts.jsx';
import SoIcon from '../../components/operator/SoIcon.jsx';
import { acceptOrder, confirmDelivery, dispatchOrder, HUB, MIN_BATTERY, REJECT_REASONS, rejectOrder, useHo } from '../../services/hoStore.js';
import { ORDER_TAG } from './UI12HubResourceDetailPage.jsx';

// HO-02 · Orders (UI-13 for the Hub Operator): receive → accept / reject (A2) → pick & dispatch → confirm delivery, partial (A3).
const GROUPS = [
  ['NEEDS YOU', ['awaiting']],
  ['ACTIVE', ['accepted', 'transit']],
  ['DONE TODAY', ['completed', 'partial', 'rejected', 'cancelled', 'closed']],
];
const SHORT_REASONS = ['Vehicles failed on the way (battery / brake)', 'Vehicles damaged at pickup', 'Wrong count at dispatch', 'Other'];

const label = (o) => (o.direction === 'out' ? `${o.code} → ${o.peer} ${o.peerName}` : `${o.code} ← ${o.peer} ${o.peerName}`);
const title = (o) => (o.direction === 'out' ? `Send ${o.qty} e-bikes to ${o.peer} ${o.peerFull ?? o.peerName}` : `Receive ${o.qty} e-bikes from ${o.peer} ${o.peerName}`);
const tagFor = (o) => {
  if (o.status === 'completed' && o.delivered != null && o.direction === 'out') return ['available', `Completed · ${o.delivered} of ${o.qty}`];
  return ORDER_TAG[o.status];
};

function Caps({ children, className = 'text-so-text-secondary' }) {
  return <p className={`text-[11px] leading-4 font-semibold tracking-[0.6px] ${className}`}>{children}</p>;
}

function Rows({ rows }) {
  return (
    <div className="overflow-hidden rounded-so-md border border-so-border">
      {rows.map(([k, v]) => (
        <div key={k} className="flex border-t border-so-border px-3 py-2 first:border-0">
          <span className="flex-1 text-xs leading-4 text-so-text-secondary">{k}</span>
          <span className="text-[13px] leading-5 font-medium">{v}</span>
        </div>
      ))}
    </div>
  );
}

/** Four-step progress; `steps` is [label, time, state] with state done | current | todo | rejected. */
function Stepper({ steps }) {
  return (
    <div className="flex">
      {steps.map(([name, time, state], i) => (
        <div key={name} className="flex flex-1 flex-col gap-1">
          <div className="flex items-center">
            {state === 'done' ? (
              <span className="grid size-5 place-items-center rounded-full bg-so-text text-white">
                <SoIcon name="check" size={12} />
              </span>
            ) : state === 'current' ? (
              <span className="grid size-5 place-items-center rounded-full border-2 border-so-text bg-white">
                <span className="size-2 rounded-so-sm bg-so-text" />
              </span>
            ) : state === 'rejected' ? (
              <span className="grid size-5 place-items-center rounded-full bg-so-text-muted text-xs font-bold text-white">×</span>
            ) : (
              <span className="size-5 rounded-full border-[1.5px] border-so-border-strong bg-white" />
            )}
            {i < steps.length - 1 && <span className={`h-0.5 flex-1 rounded-[1px] ${state === 'done' ? 'bg-so-text' : 'bg-so-border'}`} />}
          </div>
          <p className={state === 'todo' ? 'text-xs leading-4 text-so-text-muted' : 'text-[13px] leading-5 font-medium'}>{name}</p>
          <p className="text-xs leading-4 text-so-text-muted">{time || ' '}</p>
        </div>
      ))}
    </div>
  );
}

function stepsFor(o, picking) {
  const out = o.direction === 'out';
  if (o.status === 'rejected') return [['Received', o.requestedAt, 'done'], ['Rejected', o.rejectedAt, 'rejected'], ['Dispatched', '', 'todo'], ['Delivered', '', 'todo']];
  const done = { awaiting: 0, accepted: 2, transit: 3, completed: 4, partial: 4 }[o.status] ?? 1;
  const times = [o.requestedAt, o.acceptedAt, o.dispatchedAt, o.deliveredAt ? `${o.deliveredAt}${o.status === 'partial' ? ` · ${o.delivered} of ${o.qty}` : ''}` : o.status === 'transit' ? (picking === 'reporting' ? 'reporting' : `ETA ${o.eta}`) : ''];
  if (o.status === 'accepted') times[2] = 'now';
  const names = ['Received', 'Accepted', 'Dispatched', out ? 'Delivered' : 'Arrived'];
  return names.map((n, i) => [n, times[i], i < done ? 'done' : i === done ? 'current' : 'todo']);
}

function Header({ o }) {
  const [tone, text] = tagFor(o);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <span className="text-xs text-so-text-muted">{o.code}</span>
        <Tag tone={tone} hollow={tone === 'info'}>
          {text}
        </Tag>
      </div>
      <p className="font-display text-base leading-6 font-bold tracking-[-0.1px]">{title(o)}</p>
      <p className="text-xs leading-4 text-so-text-secondary">
        {/* CHANGED: Avoid repeating "System Operator · System Operator" when requestedBy is already "System Operator" */}
        Requested {o.requestedAt} by {o.requestedBy}{o.requestedBy === 'System Operator' ? '' : ' · System Operator'} · {o.direction === 'out' ? `deliver by ${o.due}` : `${o.peer} sends, you check them in`}
      </p>
    </div>
  );
}

function ActionBar({ note, children }) {
  return (
    <div className="flex items-center gap-2 border-t border-so-border px-6 py-3">
      <p className="flex-1 text-xs leading-4 text-so-text-muted">{note}</p>
      {children}
    </div>
  );
}

// CHANGED: Use live hubCode, hubFleet, eligibleCount & demandNeed instead of hardcoded HUB.id / 36 / 17 / van 59-X1
function RequestView({ o, available, hubCode, hubFleet, eligibleCount, demandNeed }) {
  const rejected = o.status === 'rejected';
  return (
    <>
      {/* CHANGED: stack request & effect panels on narrower viewports */}
      <div className="flex flex-col gap-5 xl:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Caps>THE REQUEST</Caps>
            <Rows rows={[['Vehicle type', o.kind || 'E-bike'], ['Quantity', o.qty], ['To', `${o.peer} ${o.peerFull ?? o.peerName}`], ['Transport', o.travel], ['Deliver by', o.due]]} />
          </div>
          {o.note && (
            <div className="flex flex-col gap-2">
              {/* CHANGED: Show REJECTION REASON when rejected instead of mislabeling it NOTE FROM SYSTEM OPERATOR */}
              <Caps>{rejected ? 'REJECTION REASON' : 'NOTE FROM SYSTEM OPERATOR'}</Caps>
              <p className="rounded-so-md bg-so-subtle px-3 py-2.5 text-[13px] leading-5">“{o.note}”</p>
            </div>
          )}
        </div>
        <div className="flex w-full shrink-0 flex-col gap-4 xl:w-[300px]">
          <div className="flex flex-col gap-2">
            <Caps>EFFECT ON {hubCode}</Caps>
            <div className={`flex flex-col gap-1 rounded-so-md px-3 py-2.5 ${rejected ? 'bg-so-subtle' : 'bg-so-available-bg'}`}>
              <p className={`text-[13px] leading-5 font-medium ${rejected ? '' : 'text-so-available'}`}>
                {rejected ? `Stays ${available} of ${hubFleet} available` : `${available} → ${Math.max(0, available - o.qty)} of ${hubFleet} available`}
              </p>
              <p className="text-xs leading-4">{rejected ? `No vehicles leave ${hubCode} for this order.` : `Target reserve at ${hubCode} is ${demandNeed} vehicles.`}</p>
            </div>
          </div>
          {/* CHANGED: Consistent Transport truck wording */}
          <Rows rows={[[`Eligible vehicles (≥ ${MIN_BATTERY}%)`, eligibleCount], ['Transport', 'Hub transport truck']]} />
        </div>
      </div>
    </>
  );
}

function PickView({ o, vehicles, picked, setPicked }) {
  const eligible = vehicles.filter((v) => v.battery >= MIN_BATTERY);
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < o.qty ? [...p, id] : p));
  return (
    <>
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2.5">
          <Caps className="flex-1 text-so-text-secondary">PICK {o.qty} E-BIKES</Caps>
          <Tag tone={picked.length === o.qty ? 'available' : 'warning'}>
            {picked.length} / {o.qty} selected
          </Tag>
          <span className="text-xs text-so-text-muted">Auto-picked by highest battery</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {vehicles.map((v) => {
            const ok = eligible.includes(v);
            const on = picked.includes(v.id);
            return (
              <button
                key={v.id}
                type="button"
                disabled={!ok}
                onClick={() => toggle(v.id)}
                className={`flex w-[150px] items-center gap-2 rounded-so-md px-2.5 py-2 text-left ${on ? 'border-[1.5px] border-so-text bg-so-subtle' : 'border border-so-border bg-white'} ${ok ? '' : 'opacity-45'}`}
              >
                {on ? (
                  <span className="grid size-4 place-items-center rounded-so-sm bg-so-text text-white">
                    <SoIcon name="check" size={12} />
                  </span>
                ) : (
                  <span className="size-4 rounded-so-sm border-[1.5px] border-so-border-strong bg-white" />
                )}
                <span>
                  <span className="block text-[13px] leading-5 font-medium">{v.id}</span>
                  <span className={`block text-xs leading-4 ${ok ? 'text-so-text-secondary' : 'text-so-danger'}`}>{ok ? `${v.battery}% battery` : `${v.battery}% · too low`}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Caps>TRANSPORT</Caps>
        <div className="flex flex-wrap gap-4">
          {[
            ['Transport', 'Assigned hub transport truck'],
            ['Dispatch', 'On confirmation · vehicles switch to In transit'],
          ].map(([k, v]) => (
            <div key={k} className="min-w-[180px] flex-1 rounded-so-md border border-so-border-strong bg-white px-3 py-1.5">
              <p className="text-xs leading-4 text-so-text-secondary">{k}</p>
              <p className="text-[13px] leading-5 font-medium">{v}</p>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function DeliveryView({ o, count, setCount, reason, setReason, note, setNote }) {
  const short = o.qty - count;
  return (
    <>
      <div className="flex items-center gap-3 rounded-so-md bg-so-subtle px-4 py-3">
        <SoIcon name="truck" size={20} />
        <div>
          <p className="text-[13px] leading-5 font-medium">{o.van}</p>
          <p className="text-xs leading-4 text-so-text-secondary">
            Left {o.dispatchedAt} with {o.qty} e-bikes ({o.vehicles}) · ETA {o.eta} at {o.peer}
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        <Caps>CONFIRM DELIVERY</Caps>
        <div className={`flex items-center gap-3 ${o.locked ? 'opacity-50' : ''}`}>
          <span className="text-[13px] leading-5 font-medium">Delivered to {o.peer}</span>
          <div className="flex items-center overflow-hidden rounded-so-md border border-so-border-strong bg-white">
            <button type="button" disabled={o.locked || count <= 0} onClick={() => setCount(count - 1)} className="h-8 w-8 text-base hover:bg-so-base">
              −
            </button>
            <span className="w-10 text-center font-display text-base font-bold">{count}</span>
            <button type="button" disabled={o.locked || count >= o.qty} onClick={() => setCount(count + 1)} className="h-8 w-8 text-base hover:bg-so-base">
              +
            </button>
          </div>
          <span className="text-xs text-so-text-muted">of {o.qty} requested</span>
        </div>
        {short > 0 ? (
          <div className="flex flex-col gap-2 rounded-so-md border border-so-warning/40 bg-so-warning-bg p-3">
            <p className="flex items-center gap-2 text-[13px] leading-5 font-medium text-so-warning">
              <SoIcon name="circle-alert" />
              {short} short — a reason is required
            </p>
            <label className="relative">
              <select value={reason} onChange={(e) => setReason(e.target.value)} className="h-8 w-full appearance-none rounded-so-md border border-so-border-strong bg-white px-3 text-[13px]">
                {SHORT_REASONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
              <span className="pointer-events-none absolute top-2 right-2.5 text-so-text-secondary">
                <SoIcon name="chevron-down" />
              </span>
            </label>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Which e-bikes, and what happened?" className="rounded-so-md border border-so-border-strong bg-white px-3 py-2 text-[13px] outline-none" />
            <p className="text-xs leading-4 text-so-text-secondary">
              The System Operator sees {count} of {o.qty} and your reason, and can send a follow-up order.
            </p>
          </div>
        ) : (
          <p className="text-xs leading-4 text-so-text-muted">
            {o.locked
              ? `Unlocks when the van checks in at ${o.peer} (ETA ${o.eta}). Count the e-bikes there before confirming.`
              : `Count the e-bikes at ${o.peer} before confirming. If fewer arrived, lower the number — you’ll be asked why.`}
          </p>
        )}
      </div>
    </>
  );
}

function DoneView({ o, hubCode }) {
  return (
    <>
      <div className="flex items-center gap-2 rounded-so-md bg-so-available-bg px-3 py-2.5 text-[13px] leading-5 font-medium text-so-available">
        <SoIcon name="circle-check-big" size={18} />
        {o.summary}
      </div>
      <div className="flex overflow-hidden rounded-so-md border border-so-border">
        {[
          [`${hubCode} ${o.direction === 'in' ? 'after' : 'now'}`, o.after ?? 'Updated'],
          ['Took', o.took],
          ['System Operator', `notified · ${o.code} closed`],
        ].map(([k, v]) => (
          <div key={k} className="flex-1 border-l border-so-border px-3 py-2 first:border-0">
            <p className="text-xs leading-4 text-so-text-secondary">{k}</p>
            <p className="text-[13px] leading-5 font-medium">{v}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <Caps>ACTIVITY</Caps>
        {o.log.map((l) => (
          <div key={l.at + l.text} className="flex gap-3 text-[13px] leading-5">
            <span className="w-12 text-xs leading-5 text-so-text-muted">{l.at}</span>
            <span className="flex-1 font-medium">{l.text}</span>
            <span className="text-xs leading-5 text-so-text-secondary">{l.who}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function RejectModal({ o, onCancel, onConfirm }) {
  const [reason, setReason] = useState(REJECT_REASONS[0]);
  const [detail, setDetail] = useState('');
  const isOther = reason === 'Other';
  const trimmedDetail = detail.trim();
  return (
    <div className="fixed inset-0 z-[1100] grid place-items-center bg-so-inverse/40 px-4" role="dialog" aria-modal="true">
      {/* CHANGED: Only show note textarea when "Other" is selected, and require text before rejecting */}
      <div className="flex w-full max-w-[440px] flex-col gap-4 rounded-so-lg bg-white p-5 shadow-2xl">
        <div>
          <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">Reject {o.code}?</h3>
          <p className="mt-1 text-[13px] leading-5 text-so-text-secondary">Pick a reason. The System Operator sees it and can send the order to another hub.</p>
        </div>
        <div className="flex flex-col gap-1.5">
          {REJECT_REASONS.map((r) => (
            <label key={r} className={`flex cursor-pointer items-center gap-2.5 rounded-so-md border px-3 py-2 text-[13px] ${reason === r ? 'border-so-text bg-so-subtle font-medium' : 'border-so-border'}`}>
              <input type="radio" name="reject" checked={reason === r} onChange={() => setReason(r)} className="accent-so-text" />
              {r}
            </label>
          ))}
        </div>
        {isOther && (
          <textarea
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            rows={2}
            autoFocus
            placeholder="Enter the reason for rejecting this order…"
            className="rounded-so-md border border-so-border-strong px-3 py-2 text-[13px] outline-none focus:border-so-text"
          />
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="danger" disabled={isOther && !trimmedDetail} onClick={() => onConfirm(reason, isOther ? trimmedDetail : '')}>
            Reject order
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function UI13VehicleDispatchPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const s = useHo();
  const selected = s.orders.find((o) => o.code === params.get('id')) ?? s.orders.find((o) => o.status === 'awaiting') ?? s.orders[0];
  const [rejecting, setRejecting] = useState(false);
  const [toast, setToast] = useState(null);

  const autoPick = useMemo(
    () =>
      s.vehicles
        .filter((v) => v.battery >= MIN_BATTERY)
        .slice(0, selected?.qty ?? 0)
        .map((v) => v.id),
    [s.vehicles, selected?.qty],
  );
  const [picked, setPicked] = useState(autoPick);
  const [count, setCount] = useState(selected?.qty ?? 0);
  const [reason, setReason] = useState(SHORT_REASONS[0]);
  const [note, setNote] = useState('');
  const [prev, setPrev] = useState(selected?.code + selected?.status);
  if (prev !== selected?.code + selected?.status) {
    setPrev(selected?.code + selected?.status);
    setPicked(autoPick);
    setCount(selected?.qty ?? 0);
    setNote('');
  }

  const select = (code) => setParams({ id: code });
  const flash = (text) => {
    setToast(text);
    setTimeout(() => setToast(null), 3500);
  };

  if (!selected) return null;
  const o = selected;
  const short = o.qty - count;
  const hubCode = s.activeHub?.code || s.activeHub?.id || HUB.code;
  const hubFleet = s.activeHub?.fleet ?? HUB.fleet;
  const eligibleCount = s.vehicles.filter((v) => v.battery >= MIN_BATTERY).length;
  const demandNeed = s.demandNeed ?? Math.ceil(hubFleet * 0.4);
  const toHub = () => navigate(APP_ROUTES.HO_MY_HUB);

  let body;
  let bar;
  if (o.direction === 'in' && !['completed', 'partial'].includes(o.status)) {
    body = <p className="rounded-so-md bg-so-subtle px-3 py-2.5 text-[13px] leading-5">{o.peer} {o.peerFull} sends these {o.qty} vehicles; you check them in when the van arrives.</p>;
    bar = (
      <ActionBar note={`Waiting for ${o.peer}`}>
        <Button onClick={toHub}>Back to My hub</Button>
      </ActionBar>
    );
  } else if (o.status === 'cancelled' || o.status === 'closed') {
    body = <p className="rounded-so-md bg-so-subtle px-3 py-2.5 text-[13px] leading-5">The System Operator {o.status} this order. No vehicles need to move.</p>;
    bar = (
      <ActionBar note="Closed · nothing to do">
        <Button onClick={toHub}>Back to My hub</Button>
      </ActionBar>
    );
  } else if (o.status === 'awaiting' || o.status === 'rejected') {
    body = <RequestView o={o} available={s.available} hubCode={hubCode} hubFleet={hubFleet} eligibleCount={eligibleCount} demandNeed={demandNeed} />;
    bar =
      o.status === 'awaiting' ? (
        <ActionBar note="Accepting commits you to dispatch within 15 minutes">
          <Button variant="ghost" onClick={() => setRejecting(true)}>
            Reject…
          </Button>
          <Button variant="primary" onClick={() => acceptOrder(o.code)}>
            Accept order
          </Button>
        </ActionBar>
      ) : (
        <ActionBar note={`Rejected ${o.rejectedAt} · ${o.rejectReason} · System Operator notified`}>
          <Button onClick={toHub}>Back to My hub</Button>
        </ActionBar>
      );
  } else if (o.status === 'accepted') {
    body = <PickView o={o} vehicles={s.vehicles} picked={picked} setPicked={setPicked} />;
    bar = (
      <ActionBar note={`Selected vehicles switch to “In transit” and leave ${hubCode} counts`}>
        <Button variant="ghost" onClick={() => setPicked(autoPick)}>
          Reset pick
        </Button>
        <Button variant="primary" disabled={picked.length !== o.qty} onClick={() => dispatchOrder(o.code, picked)}>
          Dispatch {picked.length} vehicles
        </Button>
      </ActionBar>
    );
  } else if (o.status === 'transit') {
    body = <DeliveryView o={o} count={count} setCount={setCount} reason={reason} setReason={setReason} note={note} setNote={setNote} />;
    bar = o.locked ? (
      <ActionBar note={`Nothing to do until the van reaches ${o.peer}`}>
        <Button variant="primary" disabled>
          Confirm {o.qty} of {o.qty} delivered
        </Button>
      </ActionBar>
    ) : short > 0 ? (
      <ActionBar note={`The ${short} vehicles return to ${hubCode} as “Unavailable” for checks`}>
        <Button variant="ghost" onClick={() => setCount(o.qty)}>
          Back to {o.qty} of {o.qty}
        </Button>
        <Button
          variant="primary"
          disabled={!note.trim()}
          onClick={() => {
            confirmDelivery(o.code, count, reason, note);
            flash(`${o.code} completed as partial · System Operator notified`);
          }}
        >
          Complete as partial · {count} of {o.qty}
        </Button>
      </ActionBar>
    ) : (
      <ActionBar note={`${o.peer} and ${hubCode} counts update as soon as you confirm`}>
        <Button variant="ghost" onClick={() => setCount(o.qty - 1)}>
          Report fewer delivered
        </Button>
        <Button
          variant="primary"
          onClick={() => {
            confirmDelivery(o.code, o.qty);
            flash(`${o.code} completed · System Operator notified`);
          }}
        >
          Confirm {o.qty} of {o.qty} delivered
        </Button>
      </ActionBar>
    );
  } else {
    body = <DoneView o={o} hubCode={hubCode} />;
    const awaiting = s.orders.some((x) => x.status === 'awaiting');
    bar = (
      <ActionBar note={o.direction === 'in' ? 'Closed · nothing to do' : o.status === 'partial' ? `${o.qty - o.delivered} vehicles are back at ${hubCode} for repair` : awaiting ? 'Another order needs you' : 'Nothing else needs you right now'}>
        <Button onClick={toHub}>Back to My hub</Button>
      </ActionBar>
    );
  }

  return (
    // CHANGED: remove rigid min-h-[780px] & use responsive list width
    <div className="flex h-full min-h-0 flex-col gap-3 px-6 py-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-display text-2xl leading-8 font-bold tracking-[-0.3px]">Orders</h2>
        <p className="text-xs text-so-text-secondary">Redistribution orders sent to {hubCode} by the System Operator</p>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden rounded-so-lg border border-so-border bg-white">
        <div className="flex w-[280px] shrink-0 flex-col overflow-auto border-r border-so-border lg:w-[320px] xl:w-[360px]">
          {GROUPS.map(([group, statuses]) => {
            const rows = s.orders.filter((x) => statuses.includes(x.status));
            return (
              <div key={group}>
                <p className="flex gap-1.5 px-4 pt-3 pb-1.5 text-[11px] leading-4 font-semibold tracking-[0.6px]">
                  {group} <span className="text-so-text-muted">{rows.length}</span>
                </p>
                {rows.map((x) => {
                  const [tone, text] = ORDER_TAG[x.status];
                  const active = x.code === o.code;
                  return (
                    <button key={x.code} type="button" onClick={() => select(x.code)} className={`flex w-full items-center gap-2.5 border-t border-so-border px-4 py-2.5 text-left ${active ? 'bg-so-subtle' : 'hover:bg-so-base'}`}>
                      {active && <span className="h-10 w-[3px] rounded-[2px] bg-so-text" />}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] leading-5 font-medium">{label(x)}</span>
                        <span className="block text-xs leading-4 text-so-text-secondary">
                          {/* CHANGED: Show cancelledAt/requestedAt fallback so cancelled orders don't leave a trailing dot */}
                          {x.qty} e-bikes · {x.status === 'awaiting' ? `by ${x.due}` : x.status === 'transit' ? `ETA ${x.eta}` : x.deliveredAt ?? x.rejectedAt ?? x.cancelledAt ?? x.acceptedAt ?? x.requestedAt}
                        </span>
                      </span>
                      <Tag tone={tone}>{text}</Tag>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-6 pt-[18px] pb-4">
            <Header o={o} />
            <Stepper steps={stepsFor(o, short > 0 && o.status === 'transit' ? 'reporting' : null)} />
            {body}
          </div>
          {bar}
        </div>
      </div>

      {rejecting && (
        <RejectModal
          o={o}
          onCancel={() => setRejecting(false)}
          onConfirm={(r, d) => {
            rejectOrder(o.code, r, d);
            setRejecting(false);
          }}
        />
      )}
      {toast && (
        <Toast>
          <span className="flex items-center gap-2">
            <span className="text-so-accent">
              <SoIcon name="circle-check-big" size={18} />
            </span>
            {toast}
          </span>
        </Toast>
      )}
    </div>
  );
}
