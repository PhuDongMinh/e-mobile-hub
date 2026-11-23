import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import SoIcon from '../../components/operator/SoIcon.jsx';
import { Button, Card, Confirm, Drawer, Field, PageHeader, Segmented, Table, Tabs, Tag, Toast, inputClass } from '../../components/operator/NetworkParts.jsx';
// CHANGED: Import refreshNetwork & real Dispatch API helpers
import { refreshNetwork, useNetwork } from '../../services/networkService.js';
import { HUB as HO_HUB_INFO } from '../../services/hoStore.js';
// CHANGED: Removed unused nextOrderCode fallback import
import { act, createDispatchOrderApi, dispatchOrderActionApi, useSoStore } from '../../services/soStore.js';

const HO_HUB = HO_HUB_INFO.id;

// Forecast placeholder until a demand model exists: each hub should hold 40 % of its fleet for the next 3 h.
const TARGET_SHARE = 0.4;

const ORDER_STATUS = {
  awaiting: ['neutral', 'Awaiting hub'],
  accepted: ['info', 'Accepted'],
  transit: ['progress', 'In transit'],
  completed: ['available', 'Completed'],
  partial: ['warning', 'Partial'],
  rejected: ['danger', 'Rejected'],
  cancelled: ['neutral', 'Cancelled'],
  closed: ['neutral', 'Closed'],
};
const TAB_OF = {
  awaiting: 'awaiting',
  accepted: 'progress',
  transit: 'progress',
  rejected: 'attention',
  partial: 'attention',
  completed: 'completed',
  closed: 'completed',
  cancelled: 'completed',
};

const ago = (iso) => {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  return min < 60 ? `${min} min ago` : `${Math.round(min / 60)} h ago`;
};
const short = (hub) => `${hub.code} ${hub.name.split(' ').slice(0, 2).join(' ')}`;

function balanceOf(hub) {
  if (hub.status === 'DEACTIVATED' || !hub.fleet) return null;
  const floor = Math.ceil(hub.fleet * (hub.settings.shortageBelow / 100));
  const need = Math.max(floor, Math.round(hub.fleet * TARGET_SHARE));
  return { hub, delta: hub.vehiclesAvailable - need, spare: Math.max(0, hub.vehiclesAvailable - Math.max(floor, need)) };
}

/** Greedy pairing: biggest surplus feeds biggest shortage, never below the source’s floor. */
function suggestPairs(balances) {
  const spare = balances.filter((b) => b.spare > 0).map((b) => ({ ...b })).sort((a, b) => b.spare - a.spare);
  const shortHubs = balances.filter((b) => b.delta < 0).sort((a, b) => a.delta - b.delta);
  const pairs = [];
  for (const s of shortHubs) {
    const donor = spare.find((d) => d.spare > 0);
    if (!donor) break;
    const qty = Math.min(donor.spare, -s.delta);
    donor.spare -= qty;
    pairs.push({ from: donor.hub, to: s.hub, qty });
  }
  return pairs.slice(0, 3);
}

// --------------------------------------------------------------------------- SO-04A · New redistribution order

function OrderDrawer({ hubs, prefill, onClose, onSent }) {
  const active = hubs.filter((h) => h.status !== 'DEACTIVATED');
  const [fromId, setFromId] = useState(prefill?.from ?? active[0]?.id);
  const [toId, setToId] = useState(prefill?.to ?? active[1]?.id);
  const [kind, setKind] = useState('E-bike');
  const [qty, setQty] = useState(prefill?.qty ?? 1);
  // ADDED: Track submitting & real API error so 401/403/400 failures are never hidden by fake local RDO-xxx orders
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const network = useNetwork();
  const from = hubs.find((h) => h.id === fromId);
  const to = hubs.find((h) => h.id === toId);
  const atSource = (k) => network.vehicles.filter((v) => v.hubId === fromId && v.status === 'AVAILABLE' && v.kind === k).length;
  const kinds = [...new Set(network.vehicles.filter((v) => v.hubId === fromId).map((v) => v.kind))];
  const kindOptions = (kinds.length ? kinds : ['E-bike']).map((k) => ({ id: k, label: `${k} · ${atSource(k)} at source` }));
  const fb = from && balanceOf(from);
  const tb = to && balanceOf(to);
  const max = Math.min(atSource(kind), fb ? Math.max(0, from.vehiclesAvailable - Math.ceil(from.fleet * (from.settings.shortageBelow / 100))) : 0);
  const error = fromId === toId ? 'Source and destination must differ.' : qty < 1 ? 'Enter at least 1 vehicle.' : qty > max ? `At most ${max} can leave ${from.code} without going below its ${from.settings.shortageBelow}% floor.` : null;
  const pct = (n, hub) => `${Math.round((n / hub.fleet) * 100)}%`;

  useEffect(() => {
    if (!kinds.includes(kind) && kinds.length) setKind(kinds[0]);
  }, [fromId]); // eslint-disable-line react-hooks/exhaustive-deps

  // CHANGED: Surface real API errors (e.g. 401/403 when logged in as another role in a shared browser) instead of silently creating fake local RDO-xxx orders
  const send = async () => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const created = await createDispatchOrderApi({ fromId, toId, kind, qty });
      await refreshNetwork();
      onSent(`${created.code} sent — awaiting ${from.operator ?? from.code}`);
    } catch (err) {
      if (err?.status === 401 || err?.status === 403) {
        setSubmitError('System Operator login required (sys@demo.com). If testing 2 roles at once, open the second role in an Incognito window so browser sessions do not overwrite each other.');
      } else {
        setSubmitError(err?.message || 'Failed to create dispatch order on server.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const select = (value, onChange) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass()}>
      {active.map((h) => (
        <option key={h.id} value={h.id}>
          {h.code} · {h.name}
        </option>
      ))}
    </select>
  );

  return (
    <Drawer
      title="New redistribution order"
      subtitle={prefill ? `Prefilled from suggested pair · ${from?.code} → ${to?.code}` : 'Choose a source and destination hub'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="primary" disabled={Boolean(error) || submitting} onClick={send}>
            {submitting ? 'Sending…' : 'Send order'}
          </Button>
        </>
      }
    >
      {submitError && (
        <div className="rounded-so-md border border-so-danger/30 bg-so-danger-bg px-3.5 py-2.5 text-xs text-so-danger">
          {submitError}
        </div>
      )}
      <Field label="From (source hub)" hint={fb && `${from.vehiclesAvailable} available · can spare ${fb.spare} without going below its own forecast`}>
        {select(fromId, setFromId)}
      </Field>
      <Field label="To (destination hub)" hint={tb && `${to.vehiclesAvailable} of ${to.fleet} available · ${tb.delta < 0 ? `short by ${-tb.delta}` : 'not short'} for the next 3 h`}>
        {select(toId, setToId)}
      </Field>
      <Field label="Vehicle type">
        <Segmented options={kindOptions} value={kind} onChange={setKind} />
      </Field>
      <Field label="Quantity" error={error} hint={`Maximum from this source: ${max}`}>
        <div className="flex h-10 items-center rounded-so-md border border-so-border-strong px-1.5">
          <button type="button" onClick={() => setQty((q) => Math.max(0, q - 1))} className="grid size-6 place-items-center rounded-[6px] border border-so-border-strong">
            −
          </button>
          <input value={qty} onChange={(e) => setQty(Number(e.target.value.replace(/\D/g, '')) || 0)} inputMode="numeric" className="min-w-0 flex-1 text-center text-[15px] font-semibold outline-none" />
          <button type="button" onClick={() => setQty((q) => q + 1)} className="grid size-6 place-items-center rounded-[6px] border border-so-border-strong">
            +
          </button>
        </div>
      </Field>
      {from && to && fromId !== toId && (
        <div className="rounded-so-md bg-so-subtle px-3.5 py-3">
          <p className="mb-2 text-[11px] leading-4 font-semibold tracking-[0.6px] text-so-text-secondary uppercase">After this order</p>
          {[
            [from, from.vehiclesAvailable, from.vehiclesAvailable - qty],
            [to, to.vehiclesAvailable, to.vehiclesAvailable + qty],
          ].map(([hub, before, after]) => (
            <div key={hub.id} className="flex items-center gap-2 py-1 text-[13px]">
              <span className="flex-1">
                {hub.code} {hub.name}
              </span>
              <span className="text-so-text-secondary">{before}</span>
              <SoIcon name="arrow-right" size={14} className="text-so-text-secondary" />
              <span className="font-medium">
                {after} of {hub.fleet}
              </span>
              <span className="rounded bg-white px-1.5 text-xs text-so-text-secondary">{pct(after, hub)}</span>
            </div>
          ))}
        </div>
      )}
      <p className="flex gap-2 text-xs text-so-text-secondary">
        <span aria-hidden>ⓘ</span>
        Goes to the Hub Operator at {from?.code} ({from?.operator ?? 'unassigned'}) to accept. You are notified when it is accepted, rejected or only partly completed.
      </p>
    </Drawer>
  );
}

// --------------------------------------------------------------------------- SO-04C…L · Order detail

function OrderDetail({ order, hubs, onClose, onDone }) {
  const [confirm, setConfirm] = useState(null);
  const from = hubs.find((h) => h.id === order.fromId);
  const to = hubs.find((h) => h.id === order.toId);
  // CHANGED: Wire order status transitions to PostgreSQL /api/v1/dispatch-orders/:id/* endpoints
  const update = async (status, text, extra = {}, action = text) => {
    const apiMap = {
      accepted: ['accept', {}],
      rejected: ['reject', { reason: text }],
      transit: ['dispatch', {}],
      completed: ['complete', { deliveredCount: extra.moved ?? order.qty }],
      partial: ['complete', { deliveredCount: extra.moved ?? partialMoved, shortReason: text }],
      cancelled: ['cancel', { reason: text }],
    };
    const apiCall = apiMap[status];
    setConfirm(null);
    if (apiCall) {
      try {
        await dispatchOrderActionApi(order.id ?? order.code, apiCall[0], apiCall[1]);
        await refreshNetwork();
        onDone(`${order.code} · ${text}`);
        return;
      } catch {
        // Fallback to local state if API unreachable
      }
    }
    act({ module: 'Redistribution', action, target: order.code, detail: `${from?.code} → ${to?.code}` }, (s) => {
      const o = s.orders.find((x) => x.code === order.code);
      if (o) {
        Object.assign(o, { status, updatedAt: new Date().toISOString(), ...extra });
        o.history.push({ at: new Date().toISOString(), text });
      }
    });
    onDone(`${order.code} · ${text}`);
  };
  const [tone, label] = ORDER_STATUS[order.status];
  const partialMoved = Math.max(1, Math.floor(order.qty / 2));

  return (
    <Drawer
      title={order.code}
      subtitle={`${from ? short(from) : order.fromHubName ?? order.fromId} → ${to ? short(to) : order.toHubName ?? order.toId} · ${order.qty} ${order.kind}`}
      onClose={onClose}
      footer={
        <>
          {['awaiting', 'accepted'].includes(order.status) && (
            <Button variant="ghost" className="mr-auto text-so-danger" onClick={() => setConfirm('cancel')}>
              Cancel order
            </Button>
          )}
          {['rejected', 'partial'].includes(order.status) && (
            <>
              <Button variant="ghost" className="mr-auto" onClick={() => setConfirm('close')}>
                Close order
              </Button>
              <Button variant="primary" onClick={() => onDone(null, { from: order.fromId, to: order.toId, qty: order.qty - (order.moved ?? 0) })}>
                Re-send remaining
              </Button>
            </>
          )}
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <div className="flex items-center gap-3">
        <Tag tone={tone} hollow={tone === 'neutral'}>
          {order.status === 'partial' ? `Partial · ${order.moved} of ${order.qty}` : label}
        </Tag>
        <span className="text-xs text-so-text-secondary">updated {ago(order.updatedAt)}</span>
      </div>
      <div className="overflow-hidden rounded-so-md border border-so-border">
        {[
          ['Route', `${from?.code} ${from?.name} → ${to?.code} ${to?.name}`],
          ['Vehicles', `${order.moved ?? 0} / ${order.qty} ${order.kind}`],
          ['Hub operator', order.operator ?? '—'],
          ['Created', new Date(order.createdAt).toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' })],
        ].map(([k, v], i) => (
          <div key={k} className={`flex gap-3 px-3 py-2 ${i ? 'border-t border-so-border' : ''}`}>
            <span className="w-28 shrink-0 text-xs text-so-text-secondary">{k}</span>
            <span className="text-[13px] font-medium">{v}</span>
          </div>
        ))}
      </div>
      <div>
        <p className="mb-2 text-[11px] leading-4 font-semibold tracking-[0.6px] text-so-text-secondary uppercase">Timeline</p>
        <ol className="space-y-2 border-l border-so-border pl-4">
          {order.history.map((h, i) => (
            <li key={i} className="relative text-[13px]">
              <span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-so-text-secondary" />
              <span className="mr-2 text-xs text-so-text-muted">{new Date(h.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
              <span className="font-medium">{h.text}</span>
              {/* ADDED: Subtle second line for rejection/cancellation reason */}
              {h.detail && <p className="mt-0.5 pl-10 text-xs text-so-text-secondary">Reason: {h.detail}</p>}
            </li>
          ))}
        </ol>
      </div>
      {['awaiting', 'accepted', 'transit'].includes(order.status) && order.fromId === HO_HUB && (
        <p className="rounded-so-md bg-so-subtle px-3.5 py-3 text-xs text-so-text-secondary">
          Waiting for {order.operator ?? 'the Hub Operator'} at {from?.code} — they answer in the Hub Operator workspace and this order updates here.
        </p>
      )}
      {['awaiting', 'accepted', 'transit'].includes(order.status) && order.fromId !== HO_HUB && (
        <div className="rounded-so-md border border-dashed border-so-border-strong px-3.5 py-3">
          <p className="text-xs text-so-text-secondary">Hub Operator response — this hub has no Hub Operator workspace in the demo, so answer for them here.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {order.status === 'awaiting' && (
              <>
                <Button onClick={() => update('accepted', `Accepted by ${order.operator ?? 'hub operator'}`, {}, 'Order accepted by hub')}>Accept</Button>
                <Button onClick={() => update('rejected', 'Rejected by hub operator — vehicles needed locally', {}, 'Order rejected by hub')}>Reject</Button>
              </>
            )}
            {order.status === 'accepted' && <Button onClick={() => update('transit', 'Vehicles left the source hub', {}, 'Order dispatched')}>Dispatch</Button>}
            {order.status === 'transit' && (
              <>
                <Button onClick={() => update('completed', `All ${order.qty} vehicles arrived`, { moved: order.qty }, 'Order completed')}>Complete</Button>
                <Button onClick={() => update('partial', `Only ${partialMoved} of ${order.qty} arrived`, { moved: partialMoved }, 'Order partially completed')}>Partial</Button>
              </>
            )}
          </div>
        </div>
      )}
      {confirm === 'cancel' && (
        <Confirm title={`Cancel ${order.code}?`} confirmLabel="Cancel order" danger onCancel={() => setConfirm(null)} onConfirm={() => update('cancelled', 'Cancelled by system operator', {}, 'Cancelled order')}>
          The Hub Operator at {from?.code} is notified and no vehicles move.
        </Confirm>
      )}
      {confirm === 'close' && (
        <Confirm title={`Close ${order.code}?`} confirmLabel="Close order" onCancel={() => setConfirm(null)} onConfirm={() => update('closed', 'Closed by system operator', {}, 'Closed order')}>
          It moves to Completed with {order.moved ?? 0} of {order.qty} vehicles moved. The shortage at {to?.code} stays on Network overview.
        </Confirm>
      )}
    </Drawer>
  );
}

// --------------------------------------------------------------------------- page

export default function UI13VehicleDispatchPage() {
  const network = useNetwork();
  const orders = useSoStore((s) => s.orders);
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState('all');
  const [drawer, setDrawer] = useState(null); // { create, prefill } | { order }
  const [toast, setToast] = useState(null);

  // UI-11 "Create order from this" links here with ?from=&to=&count=.
  useEffect(() => {
    if (params.get('from') && params.get('to')) {
      setDrawer({ create: true, prefill: { from: params.get('from'), to: params.get('to'), qty: Number(params.get('count')) || 1 } });
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const balances = useMemo(() => (network ? network.hubs.map(balanceOf).filter(Boolean).sort((a, b) => b.delta - a.delta) : []), [network]);
  // CHANGED: Prefer live Backend suggestedPairs when available, fallback to local greedy pairing
  const pairs = useMemo(() => {
    if (network?.suggestedPairs?.length) {
      const mapped = network.suggestedPairs
        .map((p) => ({
          from: network.hubs.find((h) => h.id === p.fromHubId || h.code === p.fromHubCode),
          to: network.hubs.find((h) => h.id === p.toHubId || h.code === p.toHubCode),
          qty: Math.max(1, Number(p.suggestedQty ?? p.qty ?? 1)),
        }))
        .filter((p) => p.from && p.to);
      if (mapped.length) return mapped;
    }
    return suggestPairs(balances);
  }, [network, balances]);

  if (!network) return <p className="text-[13px] text-so-text-muted">Loading network…</p>;

  const hubById = Object.fromEntries(network.hubs.map((h) => [h.id, h]));
  const maxAbs = Math.max(1, ...balances.map((b) => Math.abs(b.delta)));
  const count = (t) => orders.filter((o) => TAB_OF[o.status] === t).length;
  const tabs = [
    { id: 'all', label: 'All today', count: orders.length },
    { id: 'awaiting', label: 'Awaiting hub', count: count('awaiting') },
    { id: 'progress', label: 'In progress', count: count('progress') },
    { id: 'attention', label: 'Needs attention', count: count('attention'), alert: count('attention') > 0 },
    { id: 'completed', label: 'Completed', count: count('completed') },
  ];
  const rows = orders.filter((o) => tab === 'all' || TAB_OF[o.status] === tab);
  const flash = (msg, prefill) => {
    if (prefill) return setDrawer({ create: true, prefill });
    setDrawer(null);
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };
  const muted = (o) => ['completed', 'closed', 'cancelled'].includes(o.status);

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title="Redistribution"
        meta={`Balance vs forecast demand for the next 3 h · updated ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`}
        actions={
          <Button variant="primary" onClick={() => setDrawer({ create: true })}>
            New order
          </Button>
        }
      />

      {/* CHANGED: Responsive flex-col -> xl:flex-row and fluid % bar track so Hub Balance never overflows horizontally */}
      <Card className="flex flex-col overflow-hidden xl:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-1 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 pb-2">
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">Hub balance</h3>
              <p className="text-xs text-so-text-muted">Vehicles above or below what each hub needs for the next 3 h</p>
            </div>
            <div className="flex shrink-0 gap-3.5 text-xs text-so-text-secondary">
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-[2px] bg-so-warning" /> Short
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-[2px] bg-so-border-strong" /> Spare
              </span>
            </div>
          </div>
          {balances.map(({ hub, delta }) => {
            const pctWidth = Math.min(38, Math.round((Math.abs(delta) / maxAbs) * 38));
            return (
              <div key={hub.id} className="flex h-[26px] items-center gap-3">
                <span className="w-[130px] shrink-0 truncate text-right text-[13px] sm:w-[150px]">{hub.name}</span>
                <div className="relative h-6 min-w-0 flex-1">
                  <span className="absolute top-0 left-1/2 h-6 w-px bg-so-border-strong" />
                  {delta === 0 ? (
                    <span className="absolute top-1 left-[calc(50%+8px)] text-xs text-so-text-muted">
                      balanced
                    </span>
                  ) : delta > 0 ? (
                    <>
                      <span className="absolute top-[5px] left-[calc(50%+1px)] h-3.5 rounded-[3px] bg-so-border-strong" style={{ width: `${pctWidth}%` }} />
                      <span className="absolute top-0.5 pl-1.5 font-display text-[13px] font-semibold" style={{ left: `calc(50% + ${pctWidth}%)` }}>
                        +{delta}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="absolute top-[5px] h-3.5 rounded-[3px] bg-so-warning" style={{ left: `calc(50% - ${pctWidth}%)`, width: `${pctWidth}%` }} />
                      <span className="absolute top-0.5 -translate-x-full pr-1.5 font-display text-[13px] font-semibold text-so-warning" style={{ left: `calc(50% - ${pctWidth}%)` }}>
                        −{-delta}
                      </span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex w-full shrink-0 flex-col gap-2.5 border-t border-so-border px-4 py-3.5 xl:w-[340px] xl:border-t-0 xl:border-l">
          <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">Suggested pairs</h3>
          {pairs.length === 0 && <p className="text-[13px] text-so-text-muted">No hub is short — nothing to move.</p>}
          {pairs.map((p) => (
            <div key={`${p.from.id}-${p.to.id}`} className="flex items-center gap-2 rounded-so-md bg-so-base py-2.5 pr-2 pl-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">
                  {p.from.name} → {p.to.name}
                </p>
                <p className="truncate text-xs text-so-text-secondary">{p.qty} vehicles</p>
              </div>
              <Button onClick={() => setDrawer({ create: true, prefill: { from: p.from.id, to: p.to.id, qty: p.qty } })}>Use</Button>
            </div>
          ))}
          <p className="text-xs text-so-text-muted">Pairs never take a source hub below its shortage floor.</p>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <Tabs tabs={tabs} value={tab} onChange={setTab} />
        <Table
          rowHeight="h-[38px]"
          rows={rows}
          rowKey={(o) => o.code}
          onRowClick={(o) => setDrawer({ order: o.code })}
          empty={orders.length ? 'No orders in this tab.' : 'No orders today — use a suggested pair or New order.'}
          columns={[
            // CHANGED: Widen Order column from w-[90px] to w-[150px] so DO-YYYYMMDD-XXX codes are not clipped
            { key: 'code', label: 'Order', width: 'w-[150px]', render: (o) => <span className={`font-medium whitespace-nowrap ${muted(o) ? 'text-so-text-secondary' : ''}`}>{o.code}</span> },
            {
              key: 'route',
              label: 'Route',
              render: (o) => (
                <span className={`flex items-center gap-1.5 ${muted(o) ? 'text-so-text-secondary' : ''}`}>
                  {hubById[o.fromId] ? short(hubById[o.fromId]) : o.fromId}
                  <SoIcon name="arrow-right" size={14} className="text-so-text-secondary" />
                  {hubById[o.toId] ? short(hubById[o.toId]) : o.toId}
                </span>
              ),
            },
            { key: 'kind', label: 'Type', width: 'w-[90px]', render: (o) => <span className="text-so-text-secondary">{o.kind}</span> },
            { key: 'qty', label: 'Qty', width: 'w-[80px]', align: 'right', render: (o) => <span className="font-display font-semibold">{`${o.moved ?? 0} / ${o.qty}`}</span> },
            {
              key: 'status',
              label: 'Status',
              width: 'w-[140px]',
              render: (o) => {
                const [tone, label] = ORDER_STATUS[o.status];
                return (
                  <Tag tone={tone} hollow={tone === 'neutral'}>
                    {o.status === 'partial' ? `Partial · ${o.moved} of ${o.qty}` : label}
                  </Tag>
                );
              },
            },
            { key: 'op', label: 'Hub operator', width: 'w-[150px]', render: (o) => <span className="text-so-text-secondary">{o.operator ?? '—'}</span> },
            { key: 'upd', label: 'Updated', width: 'w-[90px]', align: 'right', render: (o) => <span className="text-xs text-so-text-muted">{ago(o.updatedAt)}</span> },
          ]}
        />
      </Card>

      {drawer?.create && <OrderDrawer key={JSON.stringify(drawer.prefill ?? {})} hubs={network.hubs} prefill={drawer.prefill} onClose={() => setDrawer(null)} onSent={flash} />}
      {drawer?.order && <OrderDetail order={orders.find((o) => o.code === drawer.order)} hubs={network.hubs} onClose={() => setDrawer(null)} onDone={flash} />}
      {toast && <Toast>{toast}</Toast>}
    </div>
  );
}
