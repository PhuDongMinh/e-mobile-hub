import { Link, useNavigate } from 'react-router-dom';
import { APP_ROUTES } from '../../app/routes.js';
import { Button, Tag } from '../../components/operator/NetworkParts.jsx';
import { HUB, useHo } from '../../services/hoStore.js';

// HO-01 · My hub (UI-12 for the Hub Operator): what the hub holds now and the order that needs a decision.
export const ORDER_TAG = {
  awaiting: ['warning', 'Awaiting you'],
  accepted: ['info', 'Accepted'],
  transit: ['progress', 'In transit'],
  completed: ['available', 'Completed'],
  partial: ['warning', 'Partial'],
  rejected: ['neutral', 'Rejected'],
  cancelled: ['neutral', 'Cancelled'],
  closed: ['neutral', 'Closed'],
};

export const orderPath = (code) => `${APP_ROUTES.HO_ORDERS}?id=${code}`;
export const orderRoute = (o) => (o.direction === 'out' ? `Out → ${o.peer} ${o.peerName}` : `In ← ${o.peer} ${o.peerName}`);

// CHANGED: Accept dynamic hubCode & demandNeed instead of hardcoded NEED_UNTIL_1730 / HUB.id
function NeedsYou({ orders, hubCode, demandNeed }) {
  const navigate = useNavigate();
  const pending = orders.find((o) => o.status === 'awaiting');
  const latest = orders
    .filter((o) => o.direction === 'out' && ['completed', 'partial', 'rejected'].includes(o.status))
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))[0];

  let card;
  if (pending) {
    card = {
      bar: 'bg-so-primary',
      caps: 'NEEDS YOU',
      tag: ['info', `New order · ${pending.requestedAt}`],
      title: `Send ${pending.qty} vehicles to ${pending.peer} ${pending.peerFull ?? pending.peerName}`,
      text: `${pending.code} · requested by ${pending.requestedBy} · ${pending.peer} runs short by ${pending.due} · target reserve ${demandNeed} vehicles at ${hubCode}`,
      action: ['Review order', 'primary', pending.code],
    };
  } else if (latest?.status === 'rejected') {
    card = {
      bar: 'bg-so-text-muted',
      caps: 'ORDER REJECTED',
      tag: ['neutral', `Rejected · ${latest.rejectedAt}`],
      title: `You rejected ${latest.code} · ${latest.rejectReason}`,
      text: `${latest.requestedBy} was notified and will supply ${latest.peer} from another hub · your vehicles stay at ${hubCode}`,
      action: [`View ${latest.code}`, 'secondary', latest.code],
    };
  } else if (latest && ['completed', 'partial'].includes(latest.status)) {
    const partial = latest.status === 'partial';
    card = {
      bar: partial ? 'bg-so-warning' : 'bg-so-available',
      caps: 'ALL CAUGHT UP',
      tag: [partial ? 'warning' : 'available', `${latest.code} ${partial ? 'partial' : 'done'} · ${latest.deliveredAt}`],
      title: 'Nothing needs you right now',
      text: partial
        ? `${latest.code} delivered ${latest.delivered} of ${latest.qty} · ${latest.qty - latest.delivered} failed on the way and came back for repair · System Operator notified`
        : `${latest.code} delivered ${latest.delivered} of ${latest.qty} to ${latest.peer} at ${latest.deliveredAt}`,
      action: [`View ${latest.code}`, 'secondary', latest.code],
    };
  }
  if (!card) return null;

  return (
    <div className="flex items-center gap-4 overflow-hidden rounded-so-lg border border-so-border bg-white pr-4">
      <span className={`w-1 self-stretch ${card.bar}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-1 py-3.5">
        <div className="flex items-center gap-2">
          <p className="text-[11px] leading-4 font-semibold tracking-[0.6px]">{card.caps}</p>
          <Tag tone={card.tag[0]} hollow={card.tag[0] === 'info'}>
            {card.tag[1]}
          </Tag>
        </div>
        <p className="font-display text-base leading-6 font-bold tracking-[-0.1px]">{card.title}</p>
        <p className="truncate text-xs leading-4 text-so-text-secondary">{card.text}</p>
      </div>
      <Button variant={card.action[1]} onClick={() => navigate(orderPath(card.action[2]))}>
        {card.action[0]}
      </Button>
    </div>
  );
}

function Kpi({ label, value, of, hint, hintClass = 'text-so-text-muted' }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 px-[18px] py-2.5">
      <p className="truncate text-xs leading-4 text-so-text-secondary">{label}</p>
      <p className="flex items-baseline gap-1">
        <span className="font-display text-[28px] leading-8 font-bold tracking-[-0.4px] tabular-nums">{value}</span>
        <span className="text-xs text-so-text-secondary">{of}</span>
      </p>
      <p className={`truncate text-xs leading-4 ${hintClass}`}>{hint}</p>
    </div>
  );
}

function Donut({ parts, total }) {
  const r = 66;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <svg width="150" height="150" viewBox="0 0 150 150" className="-rotate-90">
      <circle cx="75" cy="75" r={r} fill="none" stroke="var(--color-so-subtle)" strokeWidth="18" />
      {parts.map(([value, color]) => {
        const len = (value / total) * c;
        const el = <circle key={color} cx="75" cy="75" r={r} fill="none" stroke={color} strokeWidth="18" strokeDasharray={`${Math.max(0, len - 2)} ${c}`} strokeDashoffset={-offset} />;
        offset += len;
        return el;
      })}
    </svg>
  );
}

export default function UI12HubResourceDetailPage() {
  const navigate = useNavigate();
  const s = useHo();
  // CHANGED: Use live activeHub stats & code/name from PostgreSQL instead of hardcoded HUB constant
  const hubCode = s.activeHub?.code || s.activeHub?.id || HUB.code;
  const hubFleet = s.activeHub?.fleet ?? HUB.fleet;
  const hubParkingTotal = s.activeHub?.parkingTotal ?? HUB.parkingTotal;
  const hubPortsTotal = s.activeHub?.portsTotal ?? HUB.portsTotal;
  // CHANGED: Use live demandNeed & spare derived from PostgreSQL hub stock instead of hardcoded 17
  const demandNeed = s.demandNeed ?? Math.ceil(hubFleet * 0.4);
  const spare = s.spare ?? Math.max(0, s.available - demandNeed);
  const legend = [
    ['Available', 'ready to ride or send', s.available, 'var(--color-so-text)'],
    ['Reserved', 'held for student pickup', s.reserved, 'var(--color-so-border-strong)'],
    ['Charging', 'currently charging at hub', s.charging, 'var(--color-so-warning)'],
    ...(s.repair ? [['Maintenance', 'unavailable for checks', s.repair, 'var(--color-so-danger)']] : []),
  ];

  return (
    // CHANGED: remove rigid min-h-[780px] & use responsive KPI grid and split panels
    <div className="flex min-h-full flex-col gap-3 px-6 py-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-display text-2xl leading-8 font-bold tracking-[-0.3px]">My hub</h2>
        <p className="text-xs text-so-text-secondary">
          {new Date().toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · you see and act on {hubCode} ({s.activeHub?.name ?? HUB.name}) only
        </p>
      </div>

      <NeedsYou orders={s.orders} hubCode={hubCode} demandNeed={demandNeed} />

      <div className="grid grid-cols-2 divide-x divide-y divide-so-border overflow-hidden rounded-so-lg border border-so-border bg-white lg:grid-cols-4 lg:divide-y-0">
        <Kpi label="Shared vehicles" value={s.available} of={`/ ${hubFleet}`} hint="available now" />
        <Kpi label="Spare capacity" value={spare} of="vehicles" hint={`reserve target ${demandNeed} (40% fleet)`} />
        <Kpi label="Parking spaces" value={s.parkingUsed} of={`/ ${hubParkingTotal}`} hint={`${hubParkingTotal ? Math.round((s.parkingUsed / hubParkingTotal) * 100) : 0}% in use`} />
        <Kpi
          label="Charging points"
          value={s.portsOnline}
          of={`/ ${hubPortsTotal}`}
          hint={s.portsOnline === hubPortsTotal ? 'all online' : `${hubPortsTotal - s.portsOnline} offline`}
          hintClass={s.portsOnline === hubPortsTotal ? 'text-so-available' : 'text-so-danger'}
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
        <section className="flex min-w-0 flex-1 flex-col gap-4 rounded-so-lg border border-so-border bg-white px-5 py-4">
          <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">Vehicles at {hubCode} now</h3>
          <div className="flex flex-wrap items-center gap-7">
            <div className="relative size-[150px] shrink-0">
              <Donut parts={legend.map(([, , n, color]) => [n, color])} total={Math.max(1, hubFleet)} />
              <div className="absolute inset-0 grid place-content-center text-center">
                <p className="font-display text-[34px] leading-8 font-bold tracking-[-0.4px]">{s.available}</p>
                <p className="mt-1.5 text-xs text-so-text-secondary">of {hubFleet} available</p>
              </div>
            </div>
            <div className="flex flex-1 flex-col gap-2.5">
              {legend.map(([label, hint, n, color]) => (
                <div key={label} className="flex items-center gap-2.5">
                  <span className="size-2.5 rounded-[2px]" style={{ background: color }} />
                  <div className="flex-1">
                    <p className="text-[13px] leading-5 font-medium">{label}</p>
                    <p className="text-xs leading-4 text-so-text-muted">{hint}</p>
                  </div>
                  <p className="font-display text-[15px] leading-5 font-semibold">{n}</p>
                </div>
              ))}
            </div>
          </div>
          {/* CHANGED: Live hub reserve breakdown instead of hardcoded 14:00-17:30 forecast rows */}
          <div className="flex flex-col gap-2 rounded-so-md bg-so-subtle px-4 py-3">
            <p className="text-[11px] leading-4 font-semibold tracking-[0.6px] text-so-text-secondary">LIVE HUB BALANCE</p>
            <div className="flex text-[13px] leading-5">
              <span className="flex-1 text-so-text-secondary">Total fleet at {hubCode}</span>
              <span>{hubFleet} vehicles</span>
            </div>
            <div className="flex text-[13px] leading-5">
              <span className="flex-1 text-so-text-secondary">Target reserve (40% floor)</span>
              <span>{demandNeed} vehicles</span>
            </div>
            <p className="border-t border-so-border pt-1.5 text-[13px] leading-5 font-medium">
              Target reserve {demandNeed} → {spare} of your {s.available} available vehicles are spare
            </p>
          </div>
        </section>

        {/* CHANGED: responsive orders panel width & live hubCode */}
        <section className="flex w-full shrink-0 flex-col overflow-hidden rounded-so-lg border border-so-border bg-white lg:w-[360px] xl:w-[400px]">
          <div className="flex items-center pt-3 pr-2 pb-2 pl-4">
            <h3 className="flex-1 font-display text-base leading-6 font-bold tracking-[-0.1px]">Orders for {hubCode}</h3>
            <Button variant="ghost" onClick={() => navigate(APP_ROUTES.HO_ORDERS)}>
              All orders →
            </Button>
          </div>
          {s.orders.map((o) => {
            const [tone, label] = ORDER_TAG[o.status];
            return (
              <Link key={o.code} to={orderPath(o.code)} className={`flex items-center gap-2.5 border-t border-so-border px-4 py-2.5 ${o.status === 'awaiting' ? 'bg-so-warning-bg' : 'hover:bg-so-base'}`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] leading-5 font-medium">{orderRoute(o)}</span>
                  <span className="block text-xs leading-4 text-so-text-secondary">
                    {o.code} · {o.qty} e-bikes · {o.status === 'awaiting' ? `by ${o.due}` : o.status === 'transit' ? `ETA ${o.eta}` : o.deliveredAt ?? o.rejectedAt ?? o.requestedAt}
                  </span>
                </span>
                <Tag tone={tone}>{label}</Tag>
              </Link>
            );
          })}
          <p className="border-t border-so-border px-4 py-3 text-xs leading-4 text-so-text-muted">
            You carry out orders; you can’t create them. Moves between hubs are decided by the System Operator.
          </p>
        </section>
      </div>
    </div>
  );
}
