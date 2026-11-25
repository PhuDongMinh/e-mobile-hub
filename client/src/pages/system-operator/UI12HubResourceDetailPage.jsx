import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { APP_ROUTES } from '../../app/routes.js';
import SoIcon from '../../components/operator/SoIcon.jsx';
import {
  BackLink,
  Button,
  Card,
  Confirm,
  Drawer,
  Field,
  PageHeader,
  Segmented,
  SummaryStrip,
  Table,
  Tabs,
  Tag,
  Toast,
  inputClass,
} from '../../components/operator/NetworkParts.jsx';
// CHANGED: Import refreshNetwork & real Hub/Charging API helpers
import { DEFAULT_SETTINGS, isChargingLow, isParkingTight, isShort, refreshNetwork, useNetwork } from '../../services/networkService.js';
import { act, createChargingPointApi, createHubApi, updateChargingPointApi, updateHubApi, useSoStore } from '../../services/soStore.js';

const hubPath = (id) => APP_ROUTES.HUB_DETAIL.replace(':id', encodeURIComponent(id));
const HEALTH = {
  normal: ['available', 'Normal'],
  limited: ['warning', 'Limited'],
  deactivated: ['neutral', 'Deactivated'],
};

const VEHICLE_STATE = {
  AVAILABLE: ['available', 'Available'],
  RESERVED: ['info', 'Reserved'],
  IN_USE: ['info', 'In use'],
  CHARGING: ['warning', 'Charging'],
  MAINTENANCE: ['danger', 'Maintenance'],
  RELOCATING: ['info', 'Relocating'],
  INACTIVE: ['neutral', 'Inactive'],
};
const PARKING_STATE = { AVAILABLE: ['available', 'Free'], OCCUPIED: ['warning', 'Occupied'], RESERVED: ['info', 'Reserved'], MAINTENANCE: ['neutral', 'Maintenance'] };
// CHANGED: Map Prisma ChargingPointStatus values (AVAILABLE, OCCUPIED, RESERVED) in addition to OPERATIONAL
const CHARGING_STATE = {
  OPERATIONAL: ['available', 'Available'],
  AVAILABLE: ['available', 'Available'],
  OCCUPIED: ['warning', 'Charging'],
  RESERVED: ['info', 'Reserved'],
  FAULTED: ['danger', 'Faulted'],
  OFFLINE: ['neutral', 'Unavailable'],
  MAINTENANCE: ['neutral', 'Unavailable'],
};
const chargingTag = (c) =>
  ((c.status === 'OPERATIONAL' || c.status === 'AVAILABLE') && c.busy ? ['warning', 'Charging'] : CHARGING_STATE[c.status] ?? ['neutral', c.status]);
const StateTag = ({ map, value, pair }) => {
  const [tone, label] = pair ?? map[value] ?? ['neutral', value];
  return <Tag tone={tone} hollow={tone === 'neutral'}>{label}</Tag>;
};

const ratio = (a, b) => `${a} / ${b}`;
const num = (text, tone) => <span className={`font-display font-semibold ${tone === 'warn' ? 'text-so-warning' : tone === 'alert' ? 'text-so-danger' : ''}`}>{text}</span>;

// --------------------------------------------------------------------------- SO-02 · Hubs & resources

function HubList({ network, onOpen, onAdd }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const counts = { all: network.hubs.length, normal: 0, limited: 0, deactivated: 0 };
  network.hubs.forEach((h) => (counts[h.health] += 1));
  const q = query.trim().toLowerCase();
  const rows = network.hubs.filter(
    (h) => (filter === 'all' || h.health === filter) && (!q || `${h.name} ${h.code} ${h.address}`.toLowerCase().includes(q)),
  );
  const { totals } = network;

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        title="Hubs & resources"
        meta={`${totals.hubs} hubs · ${totals.fleet} shared vehicles · ${totals.parkingTotal} parking spaces · ${totals.portsTotal} charging points`}
        actions={
          <Button variant="primary" onClick={onAdd}>
            Add hub
          </Button>
        }
      />
      {/* CHANGED: flex-wrap prevents filter pills from overflowing on narrower viewports */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-8 w-full max-w-[280px] items-center gap-2 rounded-so-md border border-so-border-strong bg-white px-2.5">
          <SoIcon name="search" className="text-so-text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search hub name, ID or address" className="min-w-0 flex-1 text-[13px] outline-none placeholder:text-so-text-muted" />
        </label>
        {['all', 'normal', 'limited', 'deactivated'].map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            className={`flex items-start gap-1.5 rounded-full px-3 py-[5px] whitespace-nowrap ${filter === id ? 'bg-so-inverse text-white' : 'border border-so-border-strong bg-white'}`}
          >
            <span className="text-[13px] leading-5 font-medium capitalize">{id}</span>
            <span className={`text-xs ${filter === id ? '' : 'text-so-text-muted'}`}>{counts[id]}</span>
          </button>
        ))}
      </div>
      <Card className="overflow-hidden">
        <Table
          rowHeight="h-12"
          rows={rows}
          rowKey={(h) => h.id}
          onRowClick={(h) => onOpen(h.id)}
          empty="No hub matches this search."
          columns={[
            {
              key: 'hub',
              label: 'Hub',
              width: 'w-[260px]',
              render: (h) => (
                <div className="flex flex-col">
                  <span className="font-medium">{h.name}</span>
                  <span className="text-xs text-so-text-muted">
                    {h.code}
                    {h.address ? ` · ${h.address}` : ''}
                  </span>
                </div>
              ),
            },
            { key: 'status', label: 'Status', width: 'w-[120px]', render: (h) => <StateTag pair={HEALTH[h.health]} /> },
            { key: 'veh', label: 'Vehicles avail.', width: 'w-[120px]', align: 'right', render: (h) => num(ratio(h.vehiclesAvailable, h.fleet), isShort(h) && 'warn') },
            { key: 'park', label: 'Parking used', width: 'w-[120px]', align: 'right', render: (h) => num(ratio(h.parkingUsed, h.parkingTotal), isParkingTight(h) && 'warn') },
            {
              key: 'chg',
              label: 'Charging online',
              width: 'w-[130px]',
              align: 'right',
              render: (h) => num(ratio(h.portsOnline, h.portsTotal), h.portsTotal && h.portsOnline === 0 ? 'alert' : isChargingLow(h) && 'warn'),
            },
            { key: 'inc', label: 'Open incid.', width: 'w-[100px]', align: 'right', render: (h) => num(h.openIncidents, h.openIncidents >= 3 && 'alert') },
            { key: 'op', label: 'Hub operator', render: (h) => <span className="text-so-text-secondary">{h.operator ?? '—'}</span> },
          ]}
        />
        <p className="border-t border-so-border px-4 py-2.5 text-xs text-so-text-muted">Amber and red values crossed a threshold · click a hub to manage its resources</p>
      </Card>
    </div>
  );
}

// --------------------------------------------------------------------------- SO-02E / SO-02G · Add or edit hub

function HubDrawer({ hub, onClose, onSaved }) {
  const editing = Boolean(hub);
  const [form, setForm] = useState(() => ({
    name: hub?.name ?? '',
    code: hub?.code ?? '',
    address: hub?.address ?? '',
    operator: hub?.operator ?? '',
    openingHours: hub?.settings.openingHours ?? DEFAULT_SETTINGS.openingHours,
    capacityAlert: hub?.settings.capacityAlert ?? DEFAULT_SETTINGS.capacityAlert,
    shortageBelow: hub?.settings.shortageBelow ?? DEFAULT_SETTINGS.shortageBelow,
  }));
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // CHANGED: Wire Hub create/edit to PostgreSQL POST/PATCH /api/v1/hubs with optimistic fallback
  const save = async () => {
    const errs = {};
    if (!form.name.trim()) errs.name = 'Enter a hub name.';
    if (!editing && !/^HUB-\d{2,}$/.test(form.code.trim())) errs.code = 'Use the format HUB-09.';
    const cap = Number(form.capacityAlert);
    const short = Number(form.shortageBelow);
    if (!(cap > 0 && cap <= 100)) errs.capacityAlert = '1–100 %';
    if (!(short >= 0 && short < 100)) errs.shortageBelow = '0–99 %';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const settings = { openingHours: form.openingHours, capacityAlert: cap, shortageBelow: short };
    if (editing) {
      act({ module: 'Hubs', action: 'Edited hub', target: hub.code, detail: `${form.name} · alerts ${cap}% parking / ${short}% vehicles` }, (s) => {
        s.hubEdits[hub.id] = { ...s.hubEdits[hub.id], name: form.name.trim(), address: form.address.trim(), operator: form.operator.trim() || null, settings };
      });
      try {
        await updateHubApi(hub.id, { name: form.name.trim(), address: form.address.trim() });
        await refreshNetwork();
      } catch {
        // Keep optimistic local update if offline
      }
      onSaved(`${hub.code} updated`);
    } else {
      const code = form.code.trim();
      try {
        await createHubApi({
          code,
          name: form.name.trim(),
          address: form.address.trim(),
          lat: 10.87,
          lng: 106.8,
          status: 'DEACTIVATED',
        });
        await refreshNetwork();
        act({ module: 'Hubs', action: 'Created hub (draft)', target: code, detail: form.name.trim() });
      } catch {
        act({ module: 'Hubs', action: 'Created hub (draft)', target: code, detail: form.name.trim() }, (s) => {
          s.addedHubs.push({ id: code, code, name: form.name.trim(), address: form.address.trim(), operator: form.operator.trim() || null, lat: 10.87, lng: 106.8, status: 'DEACTIVATED', createdAt: new Date().toISOString(), settings });
        });
      }
      onSaved(`${code} created as draft — activate it once resources are added`);
    }
  };

  return (
    <Drawer
      title={editing ? `Edit hub — ${hub.code}` : 'Add hub'}
      subtitle={editing ? hub.name : 'New hubs start as a draft and stay hidden from students until activated.'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            {editing ? 'Save changes' : 'Create hub'}
          </Button>
        </>
      }
    >
      <Field label="Hub name" error={errors.name}>
        <input value={form.name} onChange={set('name')} className={inputClass(errors.name)} />
      </Field>
      {!editing && (
        <Field label="Hub ID" error={errors.code} hint="Shown to operators and in orders, e.g. HUB-09">
          <input value={form.code} onChange={set('code')} className={inputClass(errors.code)} />
        </Field>
      )}
      <Field label="Address">
        <input value={form.address} onChange={set('address')} className={inputClass()} />
      </Field>
      <Field label="Hub operator" hint="Accepts redistribution orders and handles on-site work">
        <input value={form.operator} onChange={set('operator')} className={inputClass()} />
      </Field>
      <Field label="Opening hours">
        <input value={form.openingHours} onChange={set('openingHours')} className={inputClass()} />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Capacity alert (% parking)" error={errors.capacityAlert}>
          <input value={form.capacityAlert} onChange={set('capacityAlert')} inputMode="numeric" className={inputClass(errors.capacityAlert)} />
        </Field>
        <Field label="Shortage alert (% vehicles)" error={errors.shortageBelow}>
          <input value={form.shortageBelow} onChange={set('shortageBelow')} inputMode="numeric" className={inputClass(errors.shortageBelow)} />
        </Field>
      </div>
    </Drawer>
  );
}

// --------------------------------------------------------------------------- SO-02C · Add charging point

function AddChargingDrawer({ hub, existing, onClose, onSaved }) {
  const nextCode = `CP-${hub.code.replace('HUB-', '')}-${String(existing + 1).padStart(2, '0')}`;
  const [power, setPower] = useState('22');
  const [connector, setConnector] = useState('Type 2');
  const [state, setState] = useState('OPERATIONAL');

  // CHANGED: Wire AddChargingDrawer to POST /api/v1/hubs/:hubId/resources/charging-points
  const save = async () => {
    try {
      await createChargingPointApi(hub.id, {
        code: nextCode,
        powerKw: Number(power),
        connectorType: connector,
        status: state,
      });
      await refreshNetwork();
      act({ module: 'Hubs', action: 'Added charging point', target: nextCode, detail: `${hub.code} · ${power} kW · ${connector}` });
    } catch {
      act({ module: 'Hubs', action: 'Added charging point', target: nextCode, detail: `${hub.code} · ${power} kW · ${connector}` }, (s) => {
        s.addedCharging.push({ id: `${hub.id}-${nextCode}`, code: nextCode, hubId: hub.id, power: Number(power), connector, status: state, busy: false });
      });
    }
    onSaved(`${nextCode} added to ${hub.code}`);
  };

  return (
    <Drawer
      title="Add charging point"
      subtitle={`${hub.name} · ${hub.code}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            Add charging point
          </Button>
        </>
      }
    >
      <div className="rounded-so-md bg-so-subtle px-3 py-2.5 text-[13px]">
        <p className="text-xs text-so-text-secondary">Charging point ID</p>
        <p className="font-medium">{nextCode}</p>
      </div>
      <Field label="Power · connector">
        <div className="flex gap-2">
          <select value={power} onChange={(e) => setPower(e.target.value)} className={inputClass()}>
            {['7', '11', '22', '50'].map((p) => (
              <option key={p} value={p}>
                {p} kW
              </option>
            ))}
          </select>
          <select value={connector} onChange={(e) => setConnector(e.target.value)} className={inputClass()}>
            {['Type 2', 'AC standard plug', 'DC fast'].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
      </Field>
      <Field label="Initial state" hint="Unavailable keeps it out of the charging scheduler until commissioned.">
        <Segmented
          value={state}
          onChange={setState}
          options={[
            { id: 'OPERATIONAL', label: 'Available' },
            { id: 'MAINTENANCE', label: 'Unavailable' },
          ]}
        />
      </Field>
    </Drawer>
  );
}

// --------------------------------------------------------------------------- SO-02B · Resource detail (charging point)

function ChargingDrawer({ point, hub, incident, onClose, onSaved, onOpenIncident }) {
  const [confirm, setConfirm] = useState(false);
  const [tone, label] = chargingTag(point);
  const deactivated = point.status === 'OFFLINE';
  // CHANGED: Wire ChargingDrawer status toggle to PATCH /api/v1/hubs/:hubId/resources/charging-points/:pointId
  const setStatus = async (status, action) => {
    act({ module: 'Hubs', action, target: point.code, detail: hub.code }, (s) => {
      s.chargingEdits[point.id] = { ...s.chargingEdits[point.id], status };
    });
    try {
      await updateChargingPointApi(hub.id, point.id, { status });
      await refreshNetwork();
    } catch {
      // Keep local update if offline
    }
    onSaved(`${point.code} ${status === 'OFFLINE' ? 'deactivated' : 'reactivated'}`);
  };

  return (
    <Drawer
      title={point.code}
      subtitle={`Charging point · ${hub.name}`}
      onClose={onClose}
      footer={
        deactivated ? (
          <Button variant="primary" onClick={() => setStatus('OPERATIONAL', 'Reactivated charging point')}>
            Reactivate
          </Button>
        ) : (
          <Button variant="ghost" className="mr-auto text-so-danger" onClick={() => setConfirm(true)}>
            Deactivate
          </Button>
        )
      }
    >
      {incident && (
        <div className="rounded-so-md border border-so-danger/30 bg-so-danger-bg px-4 py-3">
          <p className="text-[11px] leading-4 font-semibold tracking-[0.6px] text-so-danger uppercase">Linked incident</p>
          <p className="mt-1 text-[13px] font-medium">
            {incident.id} · {incident.title}
          </p>
          <p className="text-xs text-so-text-secondary">{incident.description}</p>
          <Button className="mt-2" onClick={onOpenIncident}>
            Open in Incidents
          </Button>
        </div>
      )}
      <div className="overflow-hidden rounded-so-md border border-so-border">
        {[
          ['State', <Tag key="t" tone={tone} hollow={tone === 'neutral'}>{label}</Tag>],
          ['Power', point.power ? `${point.power} kW` : '—'],
          ['Connector', point.connector || '—'],
          ['Hub', `${hub.code} · ${hub.name}`],
          ['Scheduler', point.status === 'OPERATIONAL' ? 'Receiving sessions' : 'Excluded until available'],
        ].map(([k, v], i) => (
          <div key={k} className={`flex items-center px-3 py-2 ${i ? 'border-t border-so-border' : ''}`}>
            <span className="flex-1 text-xs text-so-text-secondary">{k}</span>
            <span className="text-[13px] font-medium">{v}</span>
          </div>
        ))}
      </div>
      {confirm && (
        <Confirm
          title={`Deactivate ${point.code}?`}
          confirmLabel="Deactivate"
          danger
          onCancel={() => setConfirm(false)}
          onConfirm={() => setStatus('OFFLINE', 'Deactivated charging point')}
        >
          Waiting charging requests at {hub.code} are re-queued to the remaining points. Students can’t start sessions here until it is reactivated.
        </Confirm>
      )}
    </Drawer>
  );
}

// --------------------------------------------------------------------------- SO-02A · Hub detail

const PAGE_SIZE_OPTIONS = [25, 50, 100, 200];
const FILTER_SUGGESTIONS = {
  vehicles: ['Available', 'In use', 'Charging', 'Maintenance', 'E-bike', 'E-motorcycle', 'E-moped'],
  parking: ['Available', 'Occupied', 'Reserved', 'E-bike', 'E-motorcycle'],
  charging: ['Available', 'Occupied', 'Maintenance', 'Offline'],
};

function HubDetail({ network, hub, onBack }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState('charging');
  // CHANGED: Add quick filter suggestions & configurable pageSize (25/50/100/200)
  const [filter, setFilter] = useState('');
  const [filterFocused, setFilterFocused] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [drawer, setDrawer] = useState(null); // edit | addCharging | { point }
  const [confirm, setConfirm] = useState(false);
  const [toast, setToast] = useState(null);
  const vehicles = network.vehicles.filter((v) => v.hubId === hub.id);
  const parking = network.parking.filter((p) => p.hubId === hub.id);
  const charging = network.charging.filter((c) => c.hubId === hub.id);

  const q = filter.trim().toLowerCase();
  const matchesQuery = (text) => text.toLowerCase().replace(/_/g, ' ').includes(q.replace(/_/g, ' '));
  const filteredVehicles = q
    ? vehicles.filter((v) => matchesQuery(`${v.code} ${v.kind} ${v.status}`))
    : vehicles;
  const filteredParking = q
    ? parking.filter((p) => matchesQuery(`${p.code} ${p.allowed} ${p.status}`))
    : parking;
  const filteredCharging = q
    ? charging.filter((c) => matchesQuery(`${c.code} ${c.connector ?? ''} ${c.status} ${c.status === 'OPERATIONAL' ? 'available' : ''}`))
    : charging;

  const activeTotal = tab === 'vehicles' ? filteredVehicles.length : tab === 'parking' ? filteredParking.length : filteredCharging.length;
  const totalPages = Math.max(1, Math.ceil(activeTotal / pageSize));
  const safePage = Math.min(page, totalPages);
  const slicePage = (list) => list.slice((safePage - 1) * pageSize, safePage * pageSize);
  const changeTab = (nextTab) => {
    setTab(nextTab);
    setFilter('');
    setPage(1);
  };
  const incidents = network.incidents.filter((i) => i.hubId === hub.id && ['REPORTED', 'ASSIGNED', 'IN_PROGRESS'].includes(i.status));
  const policy = useSoStore((s) => {
    const active = s.policies.filter((p) => p.status === 'active');
    return active.find((p) => !p.isDefault && p.hubs.includes(hub.code)) ?? active.find((p) => p.isDefault);
  });
  const deactivated = hub.status === 'DEACTIVATED';

  const flash = (msg) => {
    setDrawer(null);
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };
  // CHANGED: Wire hub activate/deactivate to PATCH /api/v1/hubs/:id
  const toggleActive = async () => {
    const next = deactivated ? 'ACTIVE' : 'DEACTIVATED';
    act({ module: 'Hubs', action: deactivated ? 'Activated hub' : 'Deactivated hub', target: hub.code, detail: hub.name }, (s) => {
      s.hubEdits[hub.id] = { ...s.hubEdits[hub.id], status: next };
    });
    setConfirm(false);
    try {
      await updateHubApi(hub.id, { status: next });
      await refreshNetwork();
    } catch {
      // Keep local update if offline
    }
    flash(`${hub.code} ${deactivated ? 'activated' : 'deactivated'}`);
  };

  const parkPct = hub.parkingTotal ? Math.round((hub.parkingUsed / hub.parkingTotal) * 100) : 0;
  const unavailablePorts = charging.filter((c) => c.status !== 'OPERATIONAL').length;
  const tabs = [
    { id: 'vehicles', label: 'Vehicles', count: vehicles.length },
    { id: 'parking', label: 'Parking spaces', count: parking.length },
    { id: 'charging', label: 'Charging points', count: charging.length },
  ];
  const incidentFor = (code) => incidents.find((i) => i.targetCode === code);

  return (
    <div className="flex h-full flex-col gap-3">
      <PageHeader
        back={<BackLink onClick={onBack}>All hubs</BackLink>}
        title={hub.name}
        meta={`${hub.code}${hub.address ? ` · ${hub.address}` : ''}${hub.operator ? ` · operator ${hub.operator}` : ''}`}
        actions={
          <>
            <Button variant="ghost" onClick={() => (deactivated ? toggleActive() : setConfirm(true))}>
              {deactivated ? 'Activate hub' : 'Deactivate hub'}
            </Button>
            <Button onClick={() => setDrawer('edit')}>Edit hub</Button>
          </>
        }
      >
        <StateTag pair={HEALTH[hub.health]} />
      </PageHeader>

      <SummaryStrip
        items={[
          { label: 'Shared vehicles', value: ratio(hub.vehiclesAvailable, hub.fleet), hint: 'available', tone: isShort(hub) && 'warn' },
          { label: 'Parking spaces', value: ratio(hub.parkingUsed, hub.parkingTotal), hint: `in use · ${parkPct}%`, tone: isParkingTight(hub) && 'warn' },
          { label: 'Charging points', value: ratio(hub.portsOnline, hub.portsTotal), hint: unavailablePorts ? `online · ${unavailablePorts} unavailable` : 'online', tone: isChargingLow(hub) && 'warn' },
          { label: 'Open incidents', value: hub.openIncidents, hint: incidents[0] ? `${incidents[0].id} · needs triage` : 'none open', tone: hub.openIncidents >= 3 && 'alert' },
        ]}
      />

      {/* CHANGED: Enable vertical scrolling inside resource table Card while keeping Tabs pinned */}
      <div className="flex min-h-0 flex-1 flex-col items-start gap-3 lg:flex-row">
        <Card className="flex min-h-[360px] w-full min-w-0 flex-1 flex-col self-stretch overflow-hidden lg:min-h-0">
          <Tabs tabs={tabs} value={tab} onChange={changeTab}>
            {tab === 'charging' && <Button onClick={() => setDrawer('addCharging')}>Add charging point</Button>}
          </Tabs>
          {/* ADDED: Dedicated filter bar outside Tabs (avoids overflow-x-auto clipping the Quick filters popover) */}
          <div className="relative z-20 flex flex-wrap items-center gap-2 border-b border-so-border bg-white px-4 py-2">
            <div className="relative">
              <div className="flex h-8 w-[200px] items-center rounded-so-md border border-so-border bg-so-base px-2.5 focus-within:border-so-text sm:w-[240px]">
                <input
                  value={filter}
                  onFocus={() => setFilterFocused(true)}
                  onBlur={() => setTimeout(() => setFilterFocused(false), 150)}
                  onChange={(e) => {
                    setFilter(e.target.value);
                    setPage(1);
                  }}
                  placeholder={`Filter ${tab}…`}
                  className="min-w-0 flex-1 bg-transparent text-xs text-so-text outline-none placeholder:text-so-text-muted"
                />
                {filter && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setFilter('');
                      setPage(1);
                    }}
                    className="ml-1 text-xs text-so-text-muted hover:text-so-text"
                    aria-label="Clear filter"
                  >
                    ×
                  </button>
                )}
              </div>
              {filterFocused && (
                <div className="absolute top-9 left-0 z-[500] w-[260px] rounded-so-md border border-so-border bg-white p-2.5 shadow-xl">
                  <p className="mb-1.5 text-[10px] font-semibold tracking-wide text-so-text-muted uppercase">Quick filters</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(FILTER_SUGGESTIONS[tab] ?? []).map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setFilter(suggestion);
                          setPage(1);
                          setFilterFocused(false);
                        }}
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          filter.toLowerCase() === suggestion.toLowerCase()
                            ? 'border-so-text bg-so-inverse text-white'
                            : 'border-so-border bg-so-base text-so-text-secondary hover:border-so-text hover:text-so-text'
                        }`}
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(FILTER_SUGGESTIONS[tab] ?? []).slice(0, 4).map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => {
                    setFilter((cur) => (cur.toLowerCase() === suggestion.toLowerCase() ? '' : suggestion));
                    setPage(1);
                  }}
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    filter.toLowerCase() === suggestion.toLowerCase()
                      ? 'border-so-text bg-so-inverse text-white'
                      : 'border-so-border bg-so-base text-so-text-secondary hover:border-so-text hover:text-so-text'
                  }`}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
          <div className="hub-scroll min-h-0 flex-1 overflow-y-auto">
            {tab === 'charging' && (
              <Table
                rows={slicePage(filteredCharging)}
                rowKey={(c) => c.id}
                onRowClick={(c) => setDrawer({ point: c })}
                empty="No charging points match."
                columns={[
                  { key: 'id', label: 'ID', width: 'w-[100px]', render: (c) => <span className="font-medium">{c.code}</span> },
                  { key: 'pw', label: 'Power · connector', width: 'w-[150px]', render: (c) => <span className="text-so-text-secondary">{[c.power && `${c.power} kW`, c.connector].filter(Boolean).join(' · ') || '—'}</span> },
                  { key: 'st', label: 'State', width: 'w-[200px]', render: (c) => <StateTag pair={chargingTag(c)} /> },
                  {
                    key: 'now',
                    label: 'Now',
                    render: (c) => {
                      const inc = incidentFor(c.code);
                      if (inc) return <span className="truncate text-so-danger">{`${inc.title} · ${inc.id}`}</span>;
                      return <span className="truncate text-so-text-secondary">{c.status === 'OPERATIONAL' || c.status === 'AVAILABLE' ? (c.busy ? 'Session in progress' : 'Ready for next request') : c.status === 'OCCUPIED' ? 'Session in progress' : c.status === 'OFFLINE' ? 'Deactivated by operator' : c.status === 'FAULTED' ? 'Fault reported' : 'Planned works'}</span>;
                    },
                  },
                ]}
              />
            )}
            {tab === 'vehicles' && (
              <Table
                rows={slicePage(filteredVehicles)}
                rowKey={(v) => v.id}
                empty="No vehicles match."
                columns={[
                  { key: 'id', label: 'ID', width: 'w-[100px]', render: (v) => <span className="font-medium">{v.code}</span> },
                  { key: 'kind', label: 'Type', width: 'w-[150px]', render: (v) => <span className="text-so-text-secondary">{v.kind}</span> },
                  { key: 'st', label: 'State', width: 'w-[200px]', render: (v) => <StateTag map={VEHICLE_STATE} value={v.status} /> },
                  { key: 'bat', label: 'Battery', render: (v) => <span className={v.battery != null && v.battery < 20 ? 'text-so-danger' : 'text-so-text-secondary'}>{v.battery != null ? `${v.battery}%` : '—'}</span> },
                ]}
              />
            )}
            {tab === 'parking' && (
              <Table
                rows={slicePage(filteredParking)}
                rowKey={(p) => p.id}
                empty="No parking spaces match."
                columns={[
                  { key: 'id', label: 'Space', width: 'w-[100px]', render: (p) => <span className="font-medium">{p.code}</span> },
                  { key: 'allowed', label: 'Allowed vehicle', width: 'w-[150px]', render: (p) => <span className="text-so-text-secondary">{String(p.allowed).replace(/_/g, '-') || '—'}</span> },
                  { key: 'st', label: 'State', render: (p) => <StateTag map={PARKING_STATE} value={p.status} /> },
                ]}
              />
            )}
          </div>
          {activeTotal > 0 && (
            // CHANGED: Always show footer with selectable rows-per-page (25 / 50 / 100 / 200) & Prev/Next
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-so-border px-4 py-2 text-xs text-so-text-secondary">
              <div className="flex items-center gap-3">
                <span>
                  Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, activeTotal)} of {activeTotal}
                </span>
                <label className="flex items-center gap-1.5">
                  <span>Per page</span>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setPage(1);
                    }}
                    className="h-7 rounded-so-sm border border-so-border bg-white px-1.5 text-xs font-medium text-so-text outline-none focus:border-so-text"
                  >
                    {PAGE_SIZE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <Button variant="ghost" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                    Prev
                  </Button>
                  <span className="px-1 font-medium text-so-text">
                    {safePage} / {totalPages}
                  </span>
                  <Button variant="ghost" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                    Next
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>

        {/* CHANGED: responsive width on settings panel */}
        <Card className="flex w-full shrink-0 flex-col gap-3 px-[18px] py-3.5 lg:w-[320px]">
          <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">Hub settings</h3>
          <div className="overflow-hidden rounded-so-md border border-so-border">
            {[
              ['Opening hours', hub.settings.openingHours],
              ['Capacity alert', `at ${hub.settings.capacityAlert}% parking`],
              ['Redirect demand', `at ${hub.settings.redirectAt}% parking`],
              ['Shortage alert', `below ${hub.settings.shortageBelow}% vehicles`],
              ['Charging policy', policy ? `${policy.name} v${policy.version}${policy.isDefault ? '' : ` · ${policy.start}–${policy.end}`}` : '—'],
              ['Hub operator', hub.operator ?? '—'],
              ['Created', hub.createdAt ? new Date(hub.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'],
            ].map(([k, v], i) => (
              <div key={k} className={`flex items-start gap-2 px-3 py-2 ${i ? 'border-t border-so-border' : ''}`}>
                <span className="flex-1 text-xs text-so-text-secondary">{k}</span>
                <span className="text-right text-[13px] leading-5 font-medium">{v}</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-so-text-muted">Thresholds here drive the alerts on Network overview and the shortage forecast in Redistribution.</p>
        </Card>
      </div>

      {drawer === 'edit' && <HubDrawer hub={hub} onClose={() => setDrawer(null)} onSaved={flash} />}
      {drawer === 'addCharging' && <AddChargingDrawer hub={hub} existing={charging.length} onClose={() => setDrawer(null)} onSaved={flash} />}
      {drawer?.point && (
        <ChargingDrawer
          point={charging.find((c) => c.id === drawer.point.id) ?? drawer.point}
          hub={hub}
          incident={incidentFor(drawer.point.code)}
          onClose={() => setDrawer(null)}
          onSaved={flash}
          onOpenIncident={() => {
            const linked = incidentFor(drawer.point.code);
            if (linked?.id) navigate(`${APP_ROUTES.INCIDENT_MANAGEMENT}?id=${encodeURIComponent(linked.id)}`);
          }}
        />
      )}
      {confirm && (
        <Confirm title={`Deactivate ${hub.code} ${hub.name}?`} confirmLabel="Deactivate hub" danger onCancel={() => setConfirm(false)} onConfirm={toggleActive}>
          Students won’t see this hub in search, new reservations are blocked and open orders to it must be re-routed. Vehicles already here stay assigned.
        </Confirm>
      )}
      {toast && <Toast>{toast}</Toast>}
    </div>
  );
}

// --------------------------------------------------------------------------- page

export default function UI12HubResourceDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const network = useNetwork();
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState(null);
  const hub = useMemo(() => network?.hubs.find((h) => h.id === id), [network, id]);

  if (!network) return <p className="text-[13px] text-so-text-muted">Loading hubs…</p>;

  if (id && hub) return <HubDetail key={hub.id} network={network} hub={hub} onBack={() => navigate(APP_ROUTES.HUBS)} />;

  return (
    <>
      {id && <p className="mb-3 text-[13px] text-so-danger">Hub “{id}” was not found.</p>}
      <HubList network={network} onOpen={(hubId) => navigate(hubPath(hubId))} onAdd={() => setAdding(true)} />
      {adding && (
        <HubDrawer
          onClose={() => setAdding(false)}
          onSaved={(msg) => {
            setAdding(false);
            setToast(msg);
            setTimeout(() => setToast(null), 2600);
          }}
        />
      )}
      {toast && <Toast>{toast}</Toast>}
    </>
  );
}
