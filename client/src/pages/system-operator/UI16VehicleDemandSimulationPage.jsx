import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { APP_ROUTES } from '../../app/routes.js';
import NetworkMap from '../../components/operator/NetworkMap.jsx';
import {
  BackLink,
  Button,
  Card,
  Confirm,
  Field,
  KpiStrip,
  MapLegend,
  PageHeader,
  Segmented,
  SummaryStrip,
  Table,
  Tag,
  inputClass,
} from '../../components/operator/NetworkParts.jsx';
import { fetchNetworkSnapshot } from '../../services/networkService.js';
import { act, createSimulationApi, fetchSimulationsApi } from '../../services/soStore.js';
import {
  DEFAULT_POLICY,
  DISPATCH_DEFAULTS,
  EVENT_TYPES,
  FORECAST_HORIZONS,
  LANG_DAI_HOC_BOUNDS,
  MAX_DAYS,
  POLICIES,
  SCENARIO_TYPES,
  compareDispatch,
  formatSeed,
  generateTestCases,
  isInLangDaiHoc,
  newMasterSeed,
  partialTotals,
  profileOf,
  runScenarioSimulation,
  runSimulation,
  stateAt,
  validateConfig,
} from '../../services/simulationEngine.js';

const SESSIONS_KEY = 'emh:so:whatif-sessions';
const TIME_WINDOWS = ['07:00 – 09:00', '11:00 – 13:00', '16:30 – 18:30'];
const SPEEDS = [0.5, 1, 2, 4, 8, 16];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DEFAULT_SPEED = 2;
const MAX_DOTS_PER_TRIP = 4;
const DISPATCH_COLOR = '#2f5fd0';

const STATE_OPTIONS = [
  { id: 0, label: 'Baseline' },
  { id: 1, label: 'Stressed' },
  { id: 2, label: 'After coordination' },
];

const pad = (n) => String(n).padStart(2, '0');
const clock = (t) => `Day ${Math.floor(t / 24) + 1} · ${pad(Math.floor(t % 24))}:${pad(Math.floor((t % 1) * 60))}`;
const shortClock = (t) => `D${Math.floor(t / 24) + 1} ${pad(t % 24)}:00`;

function pickDefaultHubId(hubs, scenarioType) {
  if (!hubs.length) return '';
  if (scenarioType === 'METRO_SURGE') {
    return (hubs.find((h) => /ga đại học quốc gia|ga đhqg|metro|suối tiên/i.test(h.name)) ?? hubs[0]).id;
  }
  return (hubs.find((h) => /bách khoa|campus|core|library|thư viện/i.test(h.name)) ?? hubs[0]).id;
}

function defaultIntensity(hub, scenarioType) {
  const avail = Math.max(10, hub?.vehiclesAvailable ?? 20);
  const cap = Math.max(10, hub?.parkingTotal ?? 20);
  if (scenarioType === 'METRO_SURGE') {
    const raw = Math.round((avail * 1.25) / 5) * 5;
    return Math.max(10, raw);
  }
  const raw = Math.round((cap * 0.2) / 5) * 5;
  return Math.max(8, raw);
}

function intensityRange(hub, scenarioType) {
  const avail = Math.max(20, hub?.vehiclesAvailable ?? 40);
  const cap = Math.max(20, hub?.parkingTotal ?? 40);
  const max =
    scenarioType === 'METRO_SURGE'
      ? Math.max(50, Math.ceil((avail * 2) / 10) * 10)
      : Math.max(30, Math.ceil((cap * 0.6) / 10) * 10);
  const min = Math.max(2, Math.round(max * 0.05));
  const step = max >= 200 ? 5 : 1;
  return { min, max, step, hardMax: Math.max(max * 2, 100) };
}

function loadSessions() {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSIONS_KEY));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function saveSession(session) {
  try {
    const rest = loadSessions().filter((s) => s.id !== session.id);
    localStorage.setItem(SESSIONS_KEY, JSON.stringify([session, ...rest].slice(0, 12)));
  } catch {
    // Best-effort persistence in localStorage; the active run stays in memory.
  }
}

function deleteSession(id) {
  try {
    const next = loadSessions().filter((s) => s.id !== id);
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}

function clearSessions() {
  try {
    localStorage.removeItem(SESSIONS_KEY);
  } catch {
    // ignore
  }
  return [];
}

function mapRemoteSession(r, fallbackHubs) {
  const params = r.parameters ?? {};
  const scenarioType = params.scenarioType ?? 'MULTIDAY';
  if (scenarioType === 'METRO_SURGE' || scenarioType === 'HUB_FULL_PARKING') {
    const fallbackHubId = pickDefaultHubId(fallbackHubs, scenarioType);
    const hub = fallbackHubs.find((h) => h.id === params.targetHubId) ?? fallbackHubs.find((h) => h.id === fallbackHubId);
    return {
      id: r.code || r.id,
      remoteId: r.id,
      name: r.name,
      scenarioType,
      targetHubId: hub?.id ?? params.targetHubId ?? fallbackHubId,
      targetHubName: params.targetHubName ?? hub?.name ?? 'Hub',
      intensity: Number(params.intensity ?? defaultIntensity(hub, scenarioType)),
      timeWindow: params.timeWindow ?? TIME_WINDOWS[0],
      campusOnly: params.campusOnly !== false,
      fleetScale: Number(params.fleetScale ?? 1),
      status: params.uiStatus ?? (r.status === 'COMPLETED' ? 'Completed' : 'Saved'),
      createdAt: new Date(r.createdAt).getTime(),
    };
  }
  const days = Number(params.days ?? 7);
  return {
    id: r.code || r.id,
    remoteId: r.id,
    name: r.name,
    scenarioType: 'MULTIDAY',
    days,
    policyId: params.policyId ?? DEFAULT_POLICY.id,
    dispatch: Boolean(params.dispatch),
    horizon: Number(params.horizon ?? DISPATCH_DEFAULTS.horizon),
    masterSeed: Number(params.masterSeed ?? 1001),
    status: params.uiStatus ?? (r.status === 'COMPLETED' ? 'Completed' : 'Saved'),
    hours: Number(params.hoursCompleted ?? days * 24),
    targetHubName: 'All hubs',
    timeWindow: `${days} d · 24h`,
    createdAt: new Date(r.createdAt).getTime(),
  };
}

function defaultPresets(hubs) {
  const metroId = pickDefaultHubId(hubs, 'METRO_SURGE');
  const campusId = pickDefaultHubId(hubs, 'HUB_FULL_PARKING');
  const metroHub = hubs.find((h) => h.id === metroId);
  const campusHub = hubs.find((h) => h.id === campusId);
  return [
    {
      id: 'SIM-0103',
      name: 'Metro morning surge',
      scenarioType: 'METRO_SURGE',
      targetHubId: metroId,
      targetHubName: metroHub?.name ?? 'Metro Hub',
      intensity: defaultIntensity(metroHub, 'METRO_SURGE'),
      timeWindow: '07:00 – 09:00',
      campusOnly: true,
      fleetScale: 1,
      preset: true,
    },
    {
      id: 'SIM-0102',
      name: 'Campus parking overload',
      scenarioType: 'HUB_FULL_PARKING',
      targetHubId: campusId,
      targetHubName: campusHub?.name ?? 'Campus Hub',
      intensity: defaultIntensity(campusHub, 'HUB_FULL_PARKING'),
      timeWindow: '11:00 – 13:00',
      campusOnly: true,
      fleetScale: 1,
      preset: true,
    },
    {
      id: 'SIM-0101',
      name: 'Exam week stress test',
      scenarioType: 'MULTIDAY',
      days: 7,
      policyId: DEFAULT_POLICY.id,
      masterSeed: 24681357,
      hours: 7 * 24,
      targetHubName: 'All campus hubs',
      timeWindow: '7 days · 24h',
      preset: true,
    },
  ];
}

function EventMark({ type, size = 9 }) {
  const { color, shape } = EVENT_TYPES[type];
  if (shape === 'square') return <span className="inline-block" style={{ width: size, height: size, background: color }} />;
  if (shape === 'diamond') return <span className="inline-block rotate-45" style={{ width: size - 1, height: size - 1, background: color }} />;
  if (shape === 'ring') return <span className="inline-block rounded-full border-2" style={{ width: size, height: size, borderColor: color }} />;
  if (shape === 'bar') return <span className="inline-block" style={{ width: size + 3, height: 3, background: color }} />;
  return <span className="inline-block rounded-full" style={{ width: size, height: size, background: color }} />;
}

// --------------------------------------------------------------------------- SO-06 · Sessions landing

function SessionsStep({ snapshot, sessions, onNew, onOpen, onDelete, onClear }) {
  const activeHubs = useMemo(() => (snapshot.hubs ?? []).filter((h) => h.status !== 'DEACTIVATED'), [snapshot]);
  const rows = [...sessions, ...defaultPresets(activeHubs)];

  const columns = [
    {
      key: 'name',
      label: 'Session',
      render: (r) => (
        <div className="min-w-0">
          <span className="font-medium text-so-text">{r.name}</span>
          <span className="ml-2 text-xs text-so-text-muted">{r.id}</span>
        </div>
      ),
    },
    {
      key: 'scenario',
      label: 'Scenario',
      width: 'w-44',
      render: (r) => {
        if (r.scenarioType === 'MULTIDAY') return <Tag tone="progress">Multi-day ({r.days}d)</Tag>;
        return <Tag tone={r.scenarioType === 'METRO_SURGE' ? 'warning' : 'info'}>{SCENARIO_TYPES[r.scenarioType]?.shortLabel ?? r.scenarioType}</Tag>;
      },
    },
    {
      key: 'target',
      label: 'Scope',
      width: 'w-48',
      render: (r) => <span className="truncate text-so-text-secondary">{r.targetHubName ?? `${r.days ?? 7} days`}</span>,
    },
    {
      key: 'window',
      label: 'Window',
      width: 'w-32',
      render: (r) => <span className="text-so-text-secondary tabular-nums">{r.timeWindow ?? `${r.days} d · 24h`}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      width: 'w-28',
      render: (r) => <Tag tone={r.preset ? 'neutral' : 'available'}>{r.preset ? 'Preset' : r.status ?? 'Completed'}</Tag>,
    },
    {
      key: 'action',
      label: '',
      width: 'w-40',
      align: 'right',
      render: (r) => (
        <div className="flex items-center gap-1.5">
          {!r.preset && (
            <Button
              variant="ghost"
              className="!text-so-danger hover:!bg-so-danger-bg"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(r.id);
              }}
            >
              Delete
            </Button>
          )}
          <Button
            onClick={(e) => {
              e.stopPropagation();
              onOpen(r);
            }}
          >
            {r.preset ? 'Open' : 'Replay'}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Simulation"
        meta="Runs on an isolated copy of the live network · live operations are never changed"
        actions={
          <Button variant="primary" onClick={onNew}>
            + New simulation
          </Button>
        }
      />

      <SummaryStrip
        items={[
          { label: 'Active hubs', value: activeHubs.length, hint: 'Included in sandbox copy' },
          { label: 'Shared fleet', value: snapshot.totals.fleet, hint: `${snapshot.totals.available} currently available` },
          {
            label: 'Parking capacity',
            value: snapshot.totals.parkingTotal,
            hint: `${snapshot.totals.parkingUsed} occupied (${snapshot.totals.parkingTotal ? Math.round((snapshot.totals.parkingUsed / snapshot.totals.parkingTotal) * 100) : 0}%)`,
          },
          { label: 'Saved sessions', value: sessions.length, hint: 'Plus 3 built-in presets' },
        ]}
      />

      <Card>
        <div className="flex items-center justify-between border-b border-so-border px-4 py-3">
          <h3 className="font-display text-[15px] font-semibold">Sessions</h3>
          <div className="flex items-center gap-3">
            <span className="text-xs text-so-text-muted">Targeted scenarios &amp; multi-day network playbacks</span>
            {sessions.length > 0 && (
              <Button variant="ghost" className="!text-so-danger hover:!bg-so-danger-bg" onClick={onClear}>
                Clear history
              </Button>
            )}
          </div>
        </div>
        <Table columns={columns} rows={rows} rowKey={(r) => r.id} onRowClick={onOpen} rowHeight="h-12" />
      </Card>
    </div>
  );
}

// --------------------------------------------------------------------------- SO-06A · New simulation

function ConfigureStep({ snapshot, initial, onCancel, onRunScenario, onReviewMultiDay }) {
  const [campusOnly, setCampusOnly] = useState(initial?.campusOnly ?? true);
  const availableHubs = useMemo(() => {
    const active = (snapshot.hubs ?? []).filter((h) => h.status !== 'DEACTIVATED');
    if (!campusOnly) return active;
    const inCampus = active.filter(isInLangDaiHoc);
    return inCampus.length >= 2 ? inCampus : active;
  }, [snapshot, campusOnly]);

  const initialScenarioType = initial?.scenarioType ?? 'METRO_SURGE';
  const initialTargetId = initial?.targetHubId ?? pickDefaultHubId(availableHubs, initialScenarioType === 'MULTIDAY' ? 'METRO_SURGE' : initialScenarioType);
  const initialTargetHub = availableHubs.find((h) => h.id === initialTargetId) ?? availableHubs[0];

  const [scenarioType, setScenarioType] = useState(initialScenarioType);
  const [name, setName] = useState(initial?.name ?? 'Metro rush-hour surge');
  const [targetHubId, setTargetHubId] = useState(initialTargetId);
  const [intensity, setIntensity] = useState(
    initial?.intensity ?? defaultIntensity(initialTargetHub, initialScenarioType === 'MULTIDAY' ? 'METRO_SURGE' : initialScenarioType),
  );
  const [timeWindow, setTimeWindow] = useState(initial?.timeWindow ?? TIME_WINDOWS[0]);

  // Multi-day playback fields
  const [days, setDays] = useState(String(initial?.days ?? 7));
  const [policyId, setPolicyId] = useState(initial?.policyId ?? DEFAULT_POLICY.id);
  const [dispatch, setDispatch] = useState(Boolean(initial?.dispatch));
  const [horizon, setHorizon] = useState(String(initial?.horizon ?? DISPATCH_DEFAULTS.horizon));
  const [daysError, setDaysError] = useState(null);

  const validTargetId = availableHubs.some((h) => h.id === targetHubId)
    ? targetHubId
    : pickDefaultHubId(availableHubs, scenarioType === 'MULTIDAY' ? 'METRO_SURGE' : scenarioType);
  const targetHub = availableHubs.find((h) => h.id === validTargetId) ?? availableHubs[0];
  const isMetro = scenarioType === 'METRO_SURGE';
  const isMultiDay = scenarioType === 'MULTIDAY';
  const range = intensityRange(targetHub, scenarioType);

  const switchScenario = (next) => {
    setScenarioType(next);
    setDaysError(null);
    if (next === 'MULTIDAY') {
      setName('Exam week surge');
      return;
    }
    const nextHubId = pickDefaultHubId(availableHubs, next);
    const nextHub = availableHubs.find((h) => h.id === nextHubId) ?? availableHubs[0];
    setTargetHubId(nextHubId);
    setIntensity(defaultIntensity(nextHub, next));
    setName(next === 'METRO_SURGE' ? 'Metro rush-hour surge' : 'Campus parking overload');
  };

  const handleHubChange = (nextHubId) => {
    setTargetHubId(nextHubId);
    const nextHub = availableHubs.find((h) => h.id === nextHubId);
    if (nextHub) {
      setIntensity(defaultIntensity(nextHub, scenarioType));
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isMultiDay) {
      const validation = validateConfig({ days, policyId });
      if (validation.error) return setDaysError(validation.error);
      return onReviewMultiDay({
        name: name.trim() || 'Untitled scenario',
        days: validation.days,
        policy: validation.policy,
        dispatch,
        horizon: Number(horizon),
      });
    }
    return onRunScenario({
      id: `SIM-${pad(Math.floor(Math.random() * 9000) + 1000)}`,
      name: name.trim() || SCENARIO_TYPES[scenarioType].label,
      scenarioType,
      targetHubId: validTargetId,
      targetHubName: targetHub?.name ?? 'Hub',
      intensity: Math.max(1, Number(intensity) || 1),
      timeWindow,
      campusOnly,
      fleetScale: initial?.fleetScale ?? 1,
      createdAt: Date.now(),
    });
  };

  const hintText = isMultiDay
    ? 'Runs 1–14 days with 24 hourly intervals, synthetic demand spikes, charging load, and timeline scrubbing.'
    : SCENARIO_TYPES[scenarioType].description;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="New simulation"
        back={<BackLink onClick={onCancel}>Simulation</BackLink>}
        meta="Configure a scenario or multi-day stress test on an isolated network snapshot"
      />

      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_340px]">
        <Card className="flex flex-col gap-5 p-6">
          <Field label="Scenario name">
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass()} placeholder="e.g. Metro rush-hour surge" />
          </Field>

          <Field label="Simulation mode" hint={hintText}>
            <Segmented
              value={scenarioType}
              onChange={switchScenario}
              options={[
                { id: 'METRO_SURGE', label: 'Metro demand surge' },
                { id: 'HUB_FULL_PARKING', label: 'Full parking capacity' },
                { id: 'MULTIDAY', label: 'Multi-day playback' },
              ]}
            />
          </Field>

          {isMultiDay ? (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Duration (days)" error={daysError} hint={daysError ? undefined : `1–${MAX_DAYS} days · 24 hourly intervals per day`}>
                  <input
                    value={days}
                    onChange={(e) => {
                      setDays(e.target.value);
                      setDaysError(null);
                    }}
                    inputMode="numeric"
                    aria-invalid={Boolean(daysError)}
                    className={inputClass(daysError)}
                  />
                </Field>
                <Field label="Smart-charging policy">
                  <select value={policyId} onChange={(e) => setPolicyId(e.target.value)} className={inputClass()}>
                    {POLICIES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <label className="flex items-start gap-2 text-[13px]">
                <input type="checkbox" checked={dispatch} onChange={(e) => setDispatch(e.target.checked)} className="mt-1 accent-so-primary" />
                <span>
                  <span className="block font-medium">Rebalance vehicles between hubs</span>
                  <span className="block text-xs text-so-text-muted">Checks future demand and uncertain returns before moving vehicles. A donor stays above reserve in every forecast hour.</span>
                </span>
              </label>
              {dispatch && (
                <Field label="Protect donor hubs for" hint="Transfers that put a donor below reserve during this window are blocked or reduced.">
                  <select value={horizon} onChange={(e) => setHorizon(e.target.value)} className={`${inputClass()} !w-44`}>
                    {FORECAST_HORIZONS.map((hours) => (
                      <option key={hours} value={hours}>
                        {hours} hours
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Target hub">
                  <select value={validTargetId} onChange={(e) => handleHubChange(e.target.value)} className={inputClass()}>
                    {availableHubs.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({h.code})
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Peak time window">
                  <select value={timeWindow} onChange={(e) => setTimeWindow(e.target.value)} className={inputClass()}>
                    {TIME_WINDOWS.map((tw) => (
                      <option key={tw} value={tw}>
                        {tw}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <Field
                label={isMetro ? 'Extra student demand (+riders)' : 'Incoming arrivals during full capacity (+vehicles)'}
                hint={
                  isMetro
                    ? `Number of riders arriving simultaneously (hub currently has ${targetHub?.vehiclesAvailable ?? 0} available bikes)`
                    : `Returns & private vehicles arriving while ${targetHub?.parkingTotal ?? 0} bays are at 100%`
                }
              >
                <div className="flex items-center gap-4">
                  <input
                    type="range"
                    min={range.min}
                    max={range.max}
                    step={range.step}
                    value={Math.min(range.max, Number(intensity) || range.min)}
                    onChange={(e) => setIntensity(Number(e.target.value))}
                    className="flex-1 accent-so-primary"
                  />
                  <input
                    type="number"
                    min={1}
                    max={range.hardMax}
                    value={intensity}
                    onChange={(e) => setIntensity(e.target.value)}
                    className={`${inputClass()} !w-24 text-center tabular-nums`}
                  />
                </div>
              </Field>

              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-so-text-secondary">
                <input
                  type="checkbox"
                  checked={campusOnly}
                  onChange={(e) => setCampusOnly(e.target.checked)}
                  className="rounded border-so-border accent-so-primary"
                />
                <span>Limit map scope to ĐHQG-HCM Campus (Làng Đại học)</span>
              </label>
            </>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-so-border pt-4">
            <Button variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              {isMultiDay ? 'Generate test cases' : 'Run simulation'}
            </Button>
          </div>
        </Card>

        <Card className="flex h-fit flex-col gap-4 p-5">
          <h3 className="font-display text-[15px] font-semibold">Summary</h3>
          <dl className="space-y-2.5 text-[13px]">
            <div className="flex justify-between gap-2">
              <dt className="text-so-text-secondary">Network scope</dt>
              <dd className="font-medium">{isMultiDay ? snapshot.hubs.length : availableHubs.length} hubs</dd>
            </div>
            {isMultiDay ? (
              <>
                <div className="flex justify-between gap-2">
                  <dt className="text-so-text-secondary">Horizon</dt>
                  <dd className="tabular-nums">
                    {days || 0} days ({(Number(days) || 0) * 24} hours)
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-so-text-secondary">Charging policy</dt>
                  <dd className="font-medium">{POLICIES.find((p) => p.id === policyId)?.label}</dd>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between gap-2">
                  <dt className="text-so-text-secondary">Target hub</dt>
                  <dd className="truncate font-medium">{targetHub?.name ?? '—'}</dd>
                </div>
                {targetHub && (
                  <>
                    <div className="flex justify-between gap-2">
                      <dt className="text-so-text-secondary">Sandbox vehicles</dt>
                      <dd className="tabular-nums">
                        {targetHub.vehiclesAvailable} / {targetHub.fleet} available
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-so-text-secondary">Sandbox parking</dt>
                      <dd className="tabular-nums">
                        {targetHub.parkingUsed} / {targetHub.parkingTotal} occupied
                      </dd>
                    </div>
                  </>
                )}
              </>
            )}
            <div className="flex justify-between gap-2">
              <dt className="text-so-text-secondary">Execution mode</dt>
              <dd className="font-medium text-so-available">In-memory sandbox</dd>
            </div>
          </dl>
          <p className="border-t border-so-border pt-3 text-xs text-so-text-muted">
            Live vehicles, parking reservations, and trips are never modified during simulation.
          </p>
        </Card>
      </form>
    </div>
  );
}

// --------------------------------------------------------------------------- SO-06E · 3-State Scenario Run (Animated)

function ScenarioRunStep({ snapshot, session, onBack, onEdit }) {
  const navigate = useNavigate();
  const [activeState, setActiveState] = useState(1); // 0 Baseline | 1 Stressed | 2 After coordination
  const [selectedId, setSelectedId] = useState(session.targetHubId);
  const [animProgress, setAnimProgress] = useState(1);
  const [animating, setAnimating] = useState(false);

  const result = useMemo(
    () =>
      runScenarioSimulation(snapshot, {
        scenarioType: session.scenarioType,
        targetHubId: session.targetHubId,
        intensity: session.intensity,
        timeWindow: session.timeWindow,
        campusOnly: session.campusOnly ?? true,
        fleetScale: session.fleetScale ?? 1,
      }),
    [snapshot, session],
  );

  const previewCoordination = useCallback(() => {
    setActiveState(2);
    setAnimating(true);
    setAnimProgress(0);
    act({
      module: 'Simulation',
      action: 'Previewed coordination flow',
      target: session.id,
      detail: `${session.name} · ${SCENARIO_TYPES[session.scenarioType].shortLabel} · ${result?.recommendations.length ?? 0} actions`,
    });
  }, [session, result]);

  useEffect(() => {
    if (!animating) return undefined;
    let raf;
    const durationMs = 2200;
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setAnimProgress(eased);
      if (p < 1) {
        raf = requestAnimationFrame(step);
      } else {
        setAnimating(false);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [animating]);

  const isMetro = session.scenarioType === 'METRO_SURGE';
  const sHubs = result?.stressedState.hubs ?? [];
  const cHubs = result?.coordinatedState.hubs ?? [];
  const sMetrics = result?.stressedState.metrics;
  const cMetrics = result?.coordinatedState.metrics;

  const displayedHubs = useMemo(() => {
    if (!result) return [];
    if (activeState === 0) return result.baselineState.hubs;
    if (activeState === 1) return sHubs;

    const p = animProgress;
    return cHubs.map((end, i) => {
      const start = sHubs[i];
      const avail = Math.round(start.vehiclesAvailable + (end.vehiclesAvailable - start.vehiclesAvailable) * p);
      const fleet = Math.round(start.fleet + (end.fleet - start.fleet) * p);
      const park = Math.round(start.parkingUsed + (end.parkingUsed - start.parkingUsed) * p);
      const deltaAvail = end.vehiclesAvailable - start.vehiclesAvailable;
      const deltaPark = end.parkingUsed - start.parkingUsed;
      const done = p >= 0.85;

      let simLabel = end.simLabel;
      if (p < 1 && deltaAvail < 0) {
        simLabel = `Sending ${Math.abs(avail - start.vehiclesAvailable)} (${start.vehiclesAvailable} → ${avail})`;
      } else if (p < 1 && deltaAvail > 0) {
        simLabel = `+${avail - start.vehiclesAvailable} (${start.vehiclesAvailable} → ${avail})`;
      } else if (p < 1 && deltaPark !== 0) {
        const pct = end.parkingTotal ? Math.round((park / end.parkingTotal) * 100) : 0;
        simLabel = `${park}/${end.parkingTotal} (${pct}%)`;
      }

      return {
        ...end,
        fleet,
        vehiclesAvailable: avail,
        parkingUsed: park,
        simTone: done ? end.simTone : start.simTone,
        simLabel,
      };
    });
  }, [result, activeState, animProgress, sHubs, cHubs]);

  const m = useMemo(() => {
    if (!result) return null;
    if (activeState === 0) return result.baselineState.metrics;
    if (activeState === 1) return sMetrics;
    const p = animProgress;
    const lerp = (a, b) => Math.round(a + (b - a) * p);
    return {
      fleet: cMetrics.fleet,
      available: lerp(sMetrics.available, cMetrics.available),
      parkingTotal: cMetrics.parkingTotal,
      parkingUsed: lerp(sMetrics.parkingUsed, cMetrics.parkingUsed),
      parkingPct: lerp(sMetrics.parkingPct, cMetrics.parkingPct),
      stressedCount: p >= 0.85 ? cMetrics.stressedCount : sMetrics.stressedCount,
      unservedStudents: lerp(sMetrics.unservedStudents, cMetrics.unservedStudents),
      blockedArrivals: lerp(sMetrics.blockedArrivals, cMetrics.blockedArrivals),
    };
  }, [result, activeState, animProgress, sMetrics, cMetrics]);

  if (!result || !m) return <p className="text-sm text-so-text-muted">No hubs available for simulation.</p>;

  const issueLabel = isMetro ? 'Unserved riders' : 'Blocked arrivals';
  const issueValue = isMetro ? m.unservedStudents : m.blockedArrivals;
  const issueBefore = isMetro ? sMetrics.unservedStudents : sMetrics.blockedArrivals;
  const issueAfter = isMetro ? cMetrics.unservedStudents : cMetrics.blockedArrivals;

  const flows = activeState === 2 ? result.coordinatedState.flows : [];
  const movers =
    activeState === 2
      ? flows.flatMap((flow, idx) =>
          Array.from({ length: Math.min(5, Math.max(2, flow.quantity)) }, (_, j) => ({
            id: `mover-${idx}-${j}`,
            from: flow.from,
            to: flow.to,
            kind: flow.kind,
            progress: animating ? Math.min(1, Math.max(0, animProgress * 1.25 - j * 0.08)) : (0.2 + j * 0.2) % 1,
            color: flow.kind === 'redirect' ? '#2f5fd0' : '#057a0e',
          })),
        )
      : [];

  const selectedHub = displayedHubs.find((h) => h.id === selectedId);
  const stateTag =
    activeState === 0
      ? ['neutral', 'Baseline']
      : activeState === 1
        ? ['danger', 'Simulated stress']
        : animating
          ? ['progress', `Coordinating · ${Math.round(animProgress * 100)}%`]
          : ['available', 'After coordination'];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={session.name}
        back={<BackLink onClick={onBack}>Simulation</BackLink>}
        meta={`${session.id} · ${result.targetHubName} · ${session.timeWindow} · isolated copy`}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={onEdit}>
              Edit parameters
            </Button>
            <Button variant="primary" onClick={previewCoordination}>
              {activeState === 2 ? 'Replay animation' : 'Preview coordination'}
            </Button>
          </div>
        }
      >
        <Tag tone={stateTag[0]}>{stateTag[1]}</Tag>
      </PageHeader>

      <KpiStrip
        items={[
          {
            value: m.stressedCount,
            of: `of ${displayedHubs.length}`,
            label: 'Hubs at risk',
            hint: m.stressedCount ? 'Requires rebalancing' : 'All hubs balanced',
            tone: m.stressedCount ? 'alert' : 'ok',
          },
          {
            value: m.available,
            of: `/ ${m.fleet}`,
            label: 'Vehicles available',
            hint: m.fleet ? `${Math.round((m.available / m.fleet) * 100)}% of fleet` : '—',
          },
          {
            value: `${m.parkingPct}%`,
            label: 'Parking occupancy',
            hint: `${m.parkingUsed} of ${m.parkingTotal} bays used`,
            tone: m.parkingPct >= 85 ? 'warn' : undefined,
          },
          {
            value: issueValue,
            label: issueLabel,
            hint: activeState === 2 && issueBefore > issueAfter ? `Reduced from ${issueBefore} → ${issueAfter}` : session.timeWindow,
            tone: issueValue > 0 ? 'alert' : 'ok',
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_340px]">
        <Card className="relative min-h-[540px] overflow-hidden">
          <NetworkMap
            hubs={displayedHubs}
            flows={flows}
            movers={movers}
            selectedId={selectedId}
            onSelect={setSelectedId}
            maxBounds={session.campusOnly ? LANG_DAI_HOC_BOUNDS : undefined}
            minZoom={session.campusOnly ? 13 : undefined}
          />

          <div className="absolute top-4 left-4 z-[500]">
            <Segmented
              options={STATE_OPTIONS}
              value={activeState}
              onChange={(next) => {
                if (next === 2) {
                  previewCoordination();
                } else {
                  setActiveState(next);
                  setAnimating(false);
                }
              }}
            />
          </div>

          {selectedHub && (
            <div className="absolute right-4 bottom-4 z-[500] w-[260px] rounded-xl border border-so-border bg-white px-4 py-3 text-[13px] shadow-hub-card">
              <p className="font-medium">
                {selectedHub.name} <span className="text-so-text-muted">{selectedHub.code}</span>
              </p>
              <p className="mt-1 text-xs text-so-text-muted tabular-nums">
                {selectedHub.vehiclesAvailable}/{selectedHub.fleet} vehicles · {selectedHub.parkingUsed}/{selectedHub.parkingTotal} bays
              </p>
              <Link
                to={APP_ROUTES.HUB_DETAIL.replace(':id', encodeURIComponent(selectedHub.id))}
                className="mt-1.5 inline-block text-xs font-medium text-so-primary hover:underline"
              >
                Open hub detail →
              </Link>
            </div>
          )}
        </Card>

        <div className="flex flex-col gap-3">
          <Card className="flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold tracking-[0.6px] text-so-text-secondary uppercase">Suggested coordination</p>
              <span className="text-xs text-so-text-muted">{result.recommendations.length} steps</span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[13px]">
              <div className="rounded-lg bg-so-danger-bg/60 px-3 py-2">
                <p className="text-[11px] text-so-danger">Stressed</p>
                <p className="font-display text-lg font-bold text-so-danger tabular-nums">{issueBefore}</p>
                <p className="text-[11px] text-so-text-muted">{issueLabel}</p>
              </div>
              <div className="rounded-lg bg-so-available-bg/70 px-3 py-2">
                <p className="text-[11px] text-so-available">Coordinated</p>
                <p className="font-display text-lg font-bold text-so-available tabular-nums">{issueAfter}</p>
                <p className="text-[11px] text-so-text-muted">{cMetrics.stressedCount} hubs at risk</p>
              </div>
            </div>

            {result.recommendations.length === 0 ? (
              <p className="text-[13px] text-so-text-muted">Current network absorbed this scenario without transfers.</p>
            ) : (
              <ul className="max-h-[300px] space-y-2 overflow-auto text-[13px]">
                {result.recommendations.map((rec) => (
                  <li key={rec.id} className="rounded-lg border border-so-border bg-so-base/50 px-3 py-2.5">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <Tag tone={rec.type === 'REDIRECT_USERS' ? 'info' : 'available'}>
                        {rec.type === 'REDIRECT_USERS' ? 'Redirect' : 'Rebalance'}
                      </Tag>
                      <span className="text-xs text-so-text-muted tabular-nums">
                        {rec.quantity} {rec.type === 'REDIRECT_USERS' ? 'riders' : 'e-bikes'}
                      </span>
                    </div>
                    <p className="leading-snug text-so-text">{rec.message}</p>
                    {rec.type === 'REDISTRIBUTE_VEHICLES' && (
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            `${APP_ROUTES.DISPATCH}?from=${encodeURIComponent(rec.fromHubId)}&to=${encodeURIComponent(rec.toHubId)}&count=${rec.quantity}`,
                          )
                        }
                        className="mt-1.5 inline-block text-xs font-medium text-so-primary hover:underline"
                      >
                        Create order from this →
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <Button variant="primary" className="w-full" onClick={previewCoordination}>
              {activeState === 2 ? 'Replay coordination on map' : 'Preview coordination on map'}
            </Button>
          </Card>

          <MapLegend
            lines={[
              ['7 6', 'Rebalance vehicle flow'],
              ['6 5', 'Redirect incoming arrivals'],
            ]}
          />
        </div>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- SO-06C/D · Multi-day review & playback

function MultiDayReviewStep({ config, dataset, onRegenerate, onStart, onBack }) {
  const counts = Object.keys(EVENT_TYPES)
    .map((type) => [type, dataset.cases.filter((c) => c.type === type).length])
    .filter(([, n]) => n);
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={config.name}
        back={<BackLink onClick={onBack}>New simulation</BackLink>}
        meta={`${config.days} days · ${config.days * 24} hourly intervals · ${config.policy.label}${config.dispatch ? ` · rebalancing on · donor protection ${config.horizon} h` : ''} · master seed ${formatSeed(dataset.masterSeed)}`}
        actions={
          <div className="flex gap-2">
            <Button onClick={onRegenerate}>Regenerate cases</Button>
            <Button variant="primary" onClick={onStart}>
              Start playback
            </Button>
          </div>
        }
      />

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap gap-5 text-[13px]">
          {counts.map(([type, n]) => (
            <span key={type} className="flex items-center gap-2">
              <EventMark type={type} /> {EVENT_TYPES[type].label} <b>{n}</b>
            </span>
          ))}
          <span className="text-so-text-muted">Shortages and full hubs are detected during playback.</span>
        </div>
        <div className="max-h-[460px] overflow-auto rounded-lg border border-so-border">
          <table className="w-full text-left text-[13px]">
            <thead className="sticky top-0 bg-so-base text-xs text-so-text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Case</th>
                <th className="px-3 py-2 font-medium">Starts</th>
                <th className="px-3 py-2 font-medium">Type</th>
                <th className="px-3 py-2 font-medium">Hub</th>
                <th className="px-3 py-2 font-medium">Duration</th>
                <th className="px-3 py-2 font-medium">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-so-border">
              {dataset.cases.map((c) => (
                <tr key={c.id}>
                  <td className="px-3 py-1.5 text-so-text-muted">{c.id}</td>
                  <td className="px-3 py-1.5 tabular-nums">{shortClock(c.start)}</td>
                  <td className="px-3 py-1.5">
                    <span className="flex items-center gap-2">
                      <EventMark type={c.type} /> {EVENT_TYPES[c.type].label}
                    </span>
                  </td>
                  <td className="px-3 py-1.5">{dataset.hubName[c.hubId]}</td>
                  <td className="px-3 py-1.5">{c.duration} h</td>
                  <td className="px-3 py-1.5 text-so-text-muted">{profileOf(c.start % 24)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function TimeAxis({ run, days, time, limit, onSeek }) {
  const now = Math.floor(time);
  return (
    <div>
      <div className="ml-12 grid grid-cols-24 gap-[3px] text-[11px] text-so-text-muted">
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h}>{h % 3 === 0 ? pad(h) : ''}</span>
        ))}
      </div>
      {Array.from({ length: days }, (_, d) => (
        <div key={d} className="mt-[3px] flex items-center">
          <span className="w-12 shrink-0 text-xs text-so-text-muted">Day {d + 1}</span>
          <div className="grid flex-1 grid-cols-24 gap-[3px]">
            {Array.from({ length: 24 }, (_, h) => {
              const t = d * 24 + h;
              const done = t < now;
              const reachable = t < limit;
              const frame = run.frames[t];
              const marks = done ? [...new Set(frame.events.map((e) => e.type))].slice(0, 2) : [];
              return (
                <button
                  key={h}
                  type="button"
                  disabled={!reachable}
                  onClick={() => onSeek(t)}
                  title={`${shortClock(t)}${marks.length ? ' · ' + marks.map((m) => EVENT_TYPES[m].label).join(', ') : ''}`}
                  className={`flex h-[16px] items-center justify-center gap-0.5 rounded-[3px] ${
                    t === now ? 'bg-white ring-[1.5px] ring-so-text' : done ? 'bg-so-cell hover:brightness-95' : 'bg-so-cell-empty'
                  } ${reachable ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  {marks.map((m) => (
                    <EventMark key={m} type={m} size={7} />
                  ))}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function sumBy(list, key, id) {
  return list.filter((x) => x[key] === id).reduce((a, x) => a + x.count, 0);
}

function TrendTable({ run, hubs, limit }) {
  const fullHours = (id) => run.frames.slice(0, limit).filter((f) => f.events.some((e) => e.type === 'fullHub' && e.hubId === id)).length;
  const [hubId, setHubId] = useState(() => [...hubs].sort((a, b) => fullHours(b.id) - fullHours(a.id))[0].id);
  const index = run.initial.findIndex((h) => h.id === hubId);
  const rows = run.frames.slice(0, limit).map((f, t) => {
    const prev = t > 0 ? run.frames[t - 1] : null;
    const state = f.hubs[index];
    const forecast = f.forecast?.[hubId];
    const forecastEnd = forecast?.path.at(-1)?.at;
    const status = f.events.filter((e) => e.hubId === hubId && (e.type === 'fullHub' || e.type === 'shortage')).map((e) => (e.type === 'fullHub' ? 'Full' : 'Short'));
    return {
      t,
      booked: sumBy(f.trips, 'from', hubId),
      returned: prev ? sumBy(prev.trips, 'to', hubId) : 0,
      movedOut: sumBy(f.moves ?? [], 'from', hubId),
      movedIn: prev ? sumBy(prev.moves ?? [], 'to', hubId) : 0,
      available: state.available,
      parking: `${state.parkingUsed}/${state.parkingTotal}`,
      turnedAway: state.turnedAway,
      forecast: forecast ? `${forecast.floor}/${forecast.reserve}` : '—',
      protection: forecast ? (forecast.floor >= forecast.reserve ? `Safe through ${shortClock(forecastEnd)}` : `At risk ${shortClock(forecast.at)}`) : '—',
      status: [...new Set(status)].join(' · '),
    };
  });
  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center gap-3">
        <p className="text-[11px] font-semibold tracking-wider text-so-text-muted uppercase">Hourly trend</p>
        <select value={hubId} onChange={(e) => setHubId(e.target.value)} className="rounded-lg border border-so-border bg-white px-2 py-1 text-[13px]">
          {hubs.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name} · {fullHours(h.id)} h full
            </option>
          ))}
        </select>
      </div>
      <div className="max-h-[300px] overflow-auto rounded-lg border border-so-border">
        <table className="w-full text-left text-[13px] tabular-nums">
          <thead className="sticky top-0 bg-so-base text-xs text-so-text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Hour</th>
              <th className="px-3 py-2 font-medium">Booked</th>
              <th className="px-3 py-2 font-medium">Returned</th>
              <th className="px-3 py-2 font-medium">Moved out</th>
              <th className="px-3 py-2 font-medium">Moved in</th>
              <th className="px-3 py-2 font-medium">Vehicles left</th>
              <th className="px-3 py-2 font-medium">Forecast floor / reserve</th>
              <th className="px-3 py-2 font-medium">Donor protection</th>
              <th className="px-3 py-2 font-medium">Parking</th>
              <th className="px-3 py-2 font-medium">Turned away</th>
              <th className="px-3 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-so-border">
            {rows.map((r) => (
              <tr key={r.t}>
                <td className="px-3 py-1.5 text-so-text-muted">{shortClock(r.t)}</td>
                <td className="px-3 py-1.5">{r.booked}</td>
                <td className="px-3 py-1.5">{r.returned}</td>
                <td className="px-3 py-1.5">{r.movedOut || ''}</td>
                <td className="px-3 py-1.5">{r.movedIn || ''}</td>
                <td className="px-3 py-1.5">{r.available}</td>
                <td className="px-3 py-1.5">{r.forecast}</td>
                <td className={`px-3 py-1.5 ${r.protection.startsWith('At risk') ? 'text-so-danger' : 'text-so-text-muted'}`}>{r.protection}</td>
                <td className="px-3 py-1.5">{r.parking}</td>
                <td className="px-3 py-1.5">{r.turnedAway || ''}</td>
                <td className="px-3 py-1.5 text-so-text-muted">{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-so-text-muted">Forecast floor / reserve = lowest conservative projected vehicles after demand during the selected horizon.</p>
    </div>
  );
}

function DispatchSummary({ compare, run, limit, complete, hubName }) {
  const byPair = {};
  run.frames.slice(0, limit).forEach((f) =>
    (f.moves ?? []).forEach((m) => {
      const key = `${m.from}|${m.to}`;
      byPair[key] = (byPair[key] ?? 0) + m.count;
    }),
  );
  const pairs = Object.entries(byPair).sort((a, b) => b[1] - a[1]);
  const blocked = compare.blocked ?? [];
  const rows = [
    ['Unmet rentals', compare.base.totals.unmet, compare.run.totals.unmet],
    ['Returns turned away', compare.base.totals.turnedAway, compare.run.totals.turnedAway],
    ['Shortage hours', compare.base.totals.shortageHours, compare.run.totals.shortageHours],
    ['Trips served', compare.base.totals.trips, compare.run.totals.trips],
  ];
  return (
    <div className="mt-4">
      <p className="mb-2 text-[11px] font-semibold tracking-wider text-so-text-muted uppercase">Vehicle rebalancing</p>
      {!compare.accepted ? (
        <div className="rounded-lg border border-so-border px-3 py-2 text-[13px] text-so-text-muted">
          <p>Not applied. {compare.reason}</p>
        </div>
      ) : (
        <>
          {complete && (
            <div className="grid grid-cols-2 gap-4 text-[13px] lg:grid-cols-4">
              {rows.map(([label, before, after]) => (
                <div key={label} className="rounded-lg bg-so-base px-3 py-2.5">
                  <p className="text-so-text-muted">{label} · without → with</p>
                  <p className="font-display text-xl font-semibold tabular-nums">
                    {before} → {after}
                  </p>
                </div>
              ))}
            </div>
          )}
          <p className="mt-2 text-xs text-so-text-muted">
            {run.dispatch.moves.filter((m) => m.t < limit).reduce((a, m) => a + m.count, 0)} vehicles moved
            {complete ? ` · donor hubs had ${compare.donorHarm} extra unmet rentals` : ''}
          </p>
          {blocked.length > 0 && (
            <div className="mt-2 rounded-lg border border-so-border px-3 py-2 text-[13px]">
              <p className="font-medium">Moves reduced or blocked by future reserve</p>
              <ul className="mt-1 space-y-1 text-so-text-muted">
                {blocked.slice(0, 5).map((move, i) => (
                  <li key={`${move.from}-${move.to}-${i}`}>
                    {hubName[move.from]} → {hubName[move.to]} · {move.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <ul className="mt-2 space-y-1 text-[13px]">
            {pairs.slice(0, 6).map(([key, count]) => {
              const [from, to] = key.split('|');
              return (
                <li key={key} className="flex items-center gap-2">
                  <span className="w-8 text-right tabular-nums">{count}</span>
                  <span className="truncate">
                    {hubName[from]} → {hubName[to]}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function MultiDayRunStep({ config, dataset, snapshot, replayOf, onExit }) {
  const { run, compare } = useMemo(() => {
    const options = { masterSeed: dataset.masterSeed, days: config.days, policy: config.policy, cases: dataset.cases };
    if (!config.dispatch) return { run: runSimulation(snapshot, options), compare: null };
    const result = compareDispatch(snapshot, { ...options, dispatch: { horizon: config.horizon ?? DISPATCH_DEFAULTS.horizon } });
    return { run: result.run, compare: result };
  }, [snapshot, dataset, config]);
  const total = config.days * 24;
  const [time, setTime] = useState(0);
  const [speed, setSpeed] = useState(DEFAULT_SPEED);
  const [status, setStatus] = useState(replayOf ? 'replay' : 'running');
  const [confirmStop, setConfirmStop] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [limit, setLimit] = useState(replayOf?.hours ?? total);
  const timeRef = useRef(0);
  const sessionId = useRef(replayOf?.id ?? `SIM-${pad(Math.floor(Math.random() * 9000) + 1000)}`);
  const persistedRef = useRef(false);

  const playing = status === 'running' || status === 'replay';

  useEffect(() => {
    if (!playing) return undefined;
    let raf;
    let last = performance.now();
    const step = (now) => {
      const next = Math.min(limit, Math.max(0, timeRef.current + ((now - last) / 1000) * speed));
      last = now;
      timeRef.current = next;
      setTime(next);
      if (next >= limit) {
        setStatus((s) => (s === 'running' ? 'completed' : 'paused'));
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, limit]);

  const finished = status === 'completed' || status === 'stopped';
  useEffect(() => {
    if (!finished || replayOf || persistedRef.current) return;
    persistedRef.current = true;
    const result = partialTotals(run, limit);
    const uiStatus = status === 'completed' ? 'Completed' : 'Stopped';
    saveSession({
      id: sessionId.current,
      name: config.name,
      scenarioType: 'MULTIDAY',
      days: config.days,
      policyId: config.policy.id,
      dispatch: Boolean(config.dispatch),
      horizon: config.horizon ?? DISPATCH_DEFAULTS.horizon,
      masterSeed: dataset.masterSeed,
      status: uiStatus,
      hours: limit,
      targetHubName: 'All hubs',
      timeWindow: `${config.days} d · 24h`,
      snapshot,
      createdAt: Date.now(),
    });
    createSimulationApi({
      name: config.name,
      status: 'COMPLETED',
      parameters: {
        scenarioType: 'MULTIDAY',
        days: config.days,
        policyId: config.policy.id,
        dispatch: Boolean(config.dispatch),
        horizon: config.horizon ?? DISPATCH_DEFAULTS.horizon,
        masterSeed: String(dataset.masterSeed),
        hoursCompleted: limit,
        uiStatus,
      },
      results: {
        trips: result.trips,
        shortageHours: result.shortageHours,
        incidents: result.incidents,
        peakUtil: result.peakUtil,
      },
    }).catch(() => {});
    act({
      module: 'Simulation',
      action: status === 'completed' ? 'Completed multi-day simulation' : 'Stopped simulation early',
      target: sessionId.current,
      detail: `${config.name} · ${limit} of ${config.days * 24} h · seed ${formatSeed(dataset.masterSeed)}`,
    });
  }, [finished, status, replayOf, config, dataset, snapshot, limit, run]);

  const seek = useCallback((t) => {
    timeRef.current = t;
    setTime(t);
    setStatus((s) => (s === 'completed' || s === 'stopped' ? 'replay' : s === 'running' ? 'running' : 'paused'));
  }, []);

  const shown = Math.min(time, total - 1e-6);
  const index = Math.floor(shown);
  const frac = shown - index;
  const states = stateAt(run, shown);
  const hubs = snapshot.hubs.map((hub, i) => ({
    ...hub,
    code: hub.code ?? `HUB-${pad(i + 1)}`,
    vehiclesAvailable: Math.max(0, states[i].available),
    parkingUsed: states[i].parkingUsed,
    portsOnline: states[i].portsOnline,
    openIncidents: states[i].incidents,
    open: states[i].open,
  }));
  const hubName = Object.fromEntries(hubs.map((h) => [h.id, h.name]));
  const hubCode = Object.fromEntries(hubs.map((h) => [h.id, h.code]));

  const trips = run.frames[index].trips;
  const movers = trips.flatMap((trip, k) =>
    Array.from({ length: Math.min(trip.count, MAX_DOTS_PER_TRIP) }, (_, j) => ({
      id: `${index}-${k}-${j}`,
      from: trip.from,
      to: trip.to,
      progress: Math.min(1, Math.max(0, frac * 1.25 - j * 0.08)),
    })),
  );
  const moves = run.frames[index].moves ?? [];
  const moveMovers = moves.flatMap((mv, k) =>
    Array.from({ length: Math.min(mv.count, MAX_DOTS_PER_TRIP) }, (_, j) => ({
      id: `${index}-m${k}-${j}`,
      from: mv.from,
      to: mv.to,
      progress: Math.min(1, Math.max(0, frac * 1.25 - j * 0.08)),
      color: DISPATCH_COLOR,
    })),
  );
  const flows = [
    ...trips.map((trip) => ({ from: trip.from, to: trip.to, kind: 'trip' })),
    ...moves.map((mv) => ({ from: mv.from, to: mv.to, kind: 'accepted' })),
  ];

  const sofar = partialTotals(run, Math.min(total, Math.ceil(shown)));
  const fleet = hubs.reduce((a, h) => a + h.fleet, 0);
  const available = hubs.reduce((a, h) => a + h.vehiclesAvailable, 0);
  const inTransit = trips.reduce((a, t) => a + t.count, 0);
  const rebalanced = run.frames.slice(0, Math.min(total, Math.ceil(shown))).reduce((a, f) => a + (f.moves ?? []).reduce((b, m) => b + m.count, 0), 0);
  const recent = run.events.filter((e) => e.t <= index).slice(-9).reverse();
  const pct = Math.round((Math.min(time, limit) / total) * 100);

  const pillTone = {
    running: ['progress', `Running · ${clock(shown)}`],
    replay: ['info', `Replay · ${clock(shown)}`],
    paused: ['warning', `Paused · ${clock(shown)}`],
    stopped: ['danger', `Stopped · ${shortClock(Math.max(0, limit - 1))}`],
    completed: ['available', 'Completed'],
  }[status];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={config.name}
        back={<BackLink onClick={onExit}>Simulation</BackLink>}
        meta={`${sessionId.current} · seed ${formatSeed(dataset.masterSeed)} · ${config.policy.label}`}
        actions={
          <div className="flex items-center gap-2">
            {status === 'running' && (
              <Button variant="ghost" onClick={() => setConfirmStop(true)}>
                Stop
              </Button>
            )}
            {playing && <Button onClick={() => setStatus('paused')}>Pause</Button>}
            {status === 'paused' && (
              <Button variant="primary" onClick={() => setStatus(replayOf || time >= limit || limit < total ? 'replay' : 'running')}>
                Resume
              </Button>
            )}
            {finished && <Button onClick={() => seek(0)}>Replay session</Button>}
          </div>
        }
      >
        <Tag tone={pillTone[0]}>{pillTone[1]}</Tag>
      </PageHeader>

      <KpiStrip
        items={[
          { value: sofar.shortageHours, label: 'Shortage hours', hint: `so far · ${sofar.hours} of ${total} h`, tone: sofar.shortageHours ? 'warn' : undefined },
          { value: `${Math.round(sofar.peakUtil.value * 100)}%`, label: 'Peak utilisation', hint: sofar.hours ? shortClock(sofar.peakUtil.at) : '—' },
          { value: sofar.incidents, label: 'Incidents detected', hint: `in ${sofar.hours} simulated hours`, tone: sofar.incidents ? 'alert' : undefined },
          {
            value: sofar.trips,
            label: 'Vehicles moved',
            hint: config.dispatch ? `${rebalanced} rebalanced · ${available}/${fleet} at hubs` : `${inTransit} on the road now · ${available}/${fleet} at hubs`,
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px] xl:grid-cols-[1fr_340px]">
        <Card className="relative h-[480px] overflow-hidden xl:h-[560px]">
          <NetworkMap hubs={hubs} flows={flows} movers={[...movers, ...moveMovers]} selectedId={selectedId} onSelect={setSelectedId} />
          <div className="absolute top-4 left-4 z-[500] flex flex-col gap-2.5 rounded-xl border border-so-border bg-white px-3.5 py-3 shadow-hub-card">
            <div className="flex items-center gap-2.5">
              <span className={`size-2 rounded-full ${playing ? 'bg-so-primary' : 'bg-so-text-muted'}`} />
              <p className="font-display text-[22px] leading-none font-semibold tabular-nums">{clock(shown)}</p>
              <span className="text-xs text-so-text-muted">{WEEKDAYS[Math.floor(index / 24) % 7]} · simulated</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-so-text-muted">Speed</span>
              <div className="flex gap-0.5 rounded-lg bg-so-subtle p-0.5">
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    className={`rounded-md px-2 py-1 text-xs ${s === speed ? 'bg-so-inverse font-semibold text-white' : 'font-medium text-so-text'}`}
                  >
                    {s}×
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[11px] text-so-text-muted">
              1 s real time = {speed} simulated {speed === 1 ? 'hour' : 'hours'}
            </p>
          </div>
          <div className="absolute right-4 bottom-4 z-[500] flex items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs">
            <span className="size-2.5 rounded-full border-2 border-white bg-so-primary ring-1 ring-so-primary/30" /> Vehicle moving
            <span className="h-0.5 w-[18px] bg-so-inverse" /> Simulated trip
            {config.dispatch && (
              <>
                <span className="size-2.5 rounded-full border-2 border-white ring-1" style={{ background: DISPATCH_COLOR, '--tw-ring-color': DISPATCH_COLOR }} /> Rebalancing
              </>
            )}
          </div>
        </Card>

        <Card className="flex h-[480px] flex-col overflow-auto px-4 py-3.5 xl:h-[560px]">
          <p className="mb-2 text-[11px] font-semibold tracking-wider text-so-text-muted uppercase">Latest simulated events</p>
          {recent.length === 0 ? (
            <p className="text-[13px] text-so-text-muted">Nothing abnormal yet.</p>
          ) : (
            <ul className="space-y-2 text-[13px]">
              {recent.map((e) => (
                <li key={`${e.t}-${e.type}-${e.hubId}`} className="flex items-center gap-3">
                  <span className="w-16 shrink-0 text-xs text-so-text-muted tabular-nums">{shortClock(e.t)}</span>
                  <span className="grid w-3 place-items-center">
                    <EventMark type={e.type} size={8} />
                  </span>
                  <span className="truncate" title={hubName[e.hubId]}>
                    {EVENT_TYPES[e.type].label} · {hubCode[e.hubId]}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-auto pt-3 text-xs text-so-text-muted">Isolated copy · live network unchanged</p>
        </Card>
      </div>

      <Card className="px-5 py-4">
        <div className="mb-3 flex items-baseline gap-3">
          <h3 className="font-display text-[17px] font-semibold">Progress</h3>
          <span className="text-[13px] text-so-text-muted">
            {Math.floor(Math.min(time, limit))} of {total} hours · {pct}% · click an hour to replay from it
          </span>
        </div>
        <div className="mb-3 h-1.5 rounded-full bg-so-cell-empty">
          <div className="h-full rounded-full bg-so-inverse" style={{ width: `${pct}%` }} />
        </div>
        <TimeAxis run={run} days={config.days} time={time} limit={limit} onSeek={seek} />
      </Card>

      {finished && (
        <Card className="px-5 py-4">
          <h3 className="font-display text-[17px] font-semibold">
            {status === 'completed' ? 'Results' : `Partial results · through ${shortClock(Math.max(0, limit - 1))}`}
          </h3>
          <div className="mt-3 grid grid-cols-2 gap-4 text-[13px] lg:grid-cols-4">
            {(() => {
              const res = partialTotals(run, limit);
              return [
                ['Trips served', res.trips],
                ['Shortage hours', res.shortageHours],
                ['Incidents', res.incidents],
                ['Peak parking', `${Math.round(res.peakUtil.value * 100)}% · ${shortClock(res.peakUtil.at)}`],
              ];
            })().map(([label, value]) => (
              <div key={label} className="rounded-lg bg-so-base px-3 py-2.5">
                <p className="text-so-text-muted">{label}</p>
                <p className="font-display text-xl font-semibold tabular-nums">{value}</p>
              </div>
            ))}
          </div>
          {config.dispatch && compare && <DispatchSummary compare={compare} run={run} limit={limit} complete={status === 'completed'} hubName={hubName} />}
          <TrendTable run={run} hubs={snapshot.hubs} limit={limit} />
          <p className="mt-3 mb-2 text-[11px] font-semibold tracking-wider text-so-text-muted uppercase">Recommendations</p>
          <ul className="space-y-2 text-[13px]">
            {run.recommendations.map((r) => (
              <li key={r.title} className="rounded-lg border border-so-border px-3 py-2">
                <p className="font-medium">{r.title}</p>
                <p className="text-so-text-muted">{r.detail}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {confirmStop && (
        <Confirm
          title="Stop simulation?"
          confirmLabel="Stop"
          danger
          onCancel={() => setConfirmStop(false)}
          onConfirm={() => {
            const reached = Math.max(1, Math.floor(timeRef.current));
            setLimit(reached);
            timeRef.current = reached;
            setTime(reached);
            setStatus('stopped');
            setConfirmStop(false);
          }}
        >
          Results will be kept through the latest completed hour ({shortClock(Math.max(0, Math.floor(time) - 1))}).
        </Confirm>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- page

export default function UI16VehicleDemandSimulationPage() {
  const [liveSnapshot, setLiveSnapshot] = useState(null);
  const [sessions, setSessions] = useState(loadSessions);
  const [step, setStep] = useState('list'); // list | configure | review_multiday | run_scenario | run_multiday
  const [activeSession, setActiveSession] = useState(null);
  const [multiConfig, setMultiConfig] = useState(null);
  const [multiDataset, setMultiDataset] = useState(null);

  useEffect(() => {
    fetchNetworkSnapshot().then((snap) => {
      setLiveSnapshot(snap);
      fetchSimulationsApi()
        .then((remote) => {
          if (!Array.isArray(remote) || !remote.length) return;
          const activeHubs = (snap.hubs ?? []).filter((h) => h.status !== 'DEACTIVATED');
          setSessions((local) => {
            const localKeys = new Set(local.flatMap((x) => [x.id, x.remoteId].filter(Boolean)));
            const mapped = remote
              .filter((r) => !localKeys.has(r.id) && !localKeys.has(r.code))
              .map((r) => ({ ...mapRemoteSession(r, activeHubs), snapshot: snap }));
            return [...local, ...mapped].slice(0, 12);
          });
        })
        .catch(() => {});
    });
  }, []);

  const generateMultiDay = (cfg, base, seed = newMasterSeed()) => {
    const frozen = structuredClone(base);
    const { cases } = generateTestCases(frozen, seed, cfg.days);
    setMultiDataset({
      masterSeed: seed,
      cases,
      snapshot: frozen,
      hubName: Object.fromEntries(frozen.hubs.map((h) => [h.id, h.name])),
    });
  };

  if (!liveSnapshot) return <p className="text-sm text-so-text-muted">Loading network…</p>;

  if (step === 'configure') {
    return (
      <ConfigureStep
        snapshot={liveSnapshot}
        initial={activeSession}
        onCancel={() => setStep(activeSession ? 'run_scenario' : 'list')}
        onRunScenario={(session) => {
          const preview = runScenarioSimulation(liveSnapshot, session);
          saveSession(session);
          setSessions(loadSessions());
          setActiveSession(session);
          createSimulationApi({
            code: session.id,
            name: session.name,
            status: 'COMPLETED',
            parameters: {
              scenarioType: session.scenarioType,
              targetHubId: session.targetHubId,
              targetHubName: session.targetHubName,
              intensity: session.intensity,
              timeWindow: session.timeWindow,
              campusOnly: session.campusOnly,
              fleetScale: session.fleetScale,
              uiStatus: 'Completed',
            },
            results: preview
              ? {
                  stressed: preview.stressedState.metrics,
                  coordinated: preview.coordinatedState.metrics,
                  recommendations: preview.recommendations.length,
                }
              : null,
          }).catch(() => {});
          act({
            module: 'Simulation',
            action: 'Ran what-if scenario',
            target: session.id,
            detail: `${session.name} · ${SCENARIO_TYPES[session.scenarioType].shortLabel} (+${session.intensity})`,
          });
          setStep('run_scenario');
        }}
        onReviewMultiDay={(cfg) => {
          setMultiConfig(cfg);
          setActiveSession(null);
          generateMultiDay(cfg, liveSnapshot);
          setStep('review_multiday');
        }}
      />
    );
  }

  if (step === 'review_multiday' && multiConfig && multiDataset) {
    return (
      <MultiDayReviewStep
        config={multiConfig}
        dataset={multiDataset}
        onBack={() => setStep('configure')}
        onRegenerate={() => generateMultiDay(multiConfig, liveSnapshot)}
        onStart={() => setStep('run_multiday')}
      />
    );
  }

  if (step === 'run_multiday' && multiConfig && multiDataset) {
    return (
      <MultiDayRunStep
        key={`${multiDataset.masterSeed}-${activeSession?.id ?? 'new'}`}
        config={multiConfig}
        dataset={multiDataset}
        snapshot={activeSession?.snapshot ?? multiDataset.snapshot ?? liveSnapshot}
        replayOf={activeSession}
        onExit={() => {
          setSessions(loadSessions());
          setActiveSession(null);
          setStep('list');
        }}
      />
    );
  }

  if (step === 'run_scenario' && activeSession) {
    return (
      <ScenarioRunStep
        snapshot={liveSnapshot}
        session={activeSession}
        onBack={() => {
          setActiveSession(null);
          setStep('list');
        }}
        onEdit={() => setStep('configure')}
      />
    );
  }

  return (
    <SessionsStep
      snapshot={liveSnapshot}
      sessions={sessions}
      onNew={() => {
        setActiveSession(null);
        setStep('configure');
      }}
      onDelete={(id) => setSessions(deleteSession(id))}
      onClear={() => setSessions(clearSessions())}
      onOpen={(session) => {
        if (session.scenarioType === 'MULTIDAY') {
          const snap = session.snapshot ?? liveSnapshot;
          const cfg = {
            name: session.name,
            days: session.days ?? 7,
            policy: POLICIES.find((p) => p.id === session.policyId) ?? DEFAULT_POLICY,
            dispatch: Boolean(session.dispatch),
            horizon: session.horizon ?? DISPATCH_DEFAULTS.horizon,
          };
          const { cases } = generateTestCases(snap, session.masterSeed ?? 24681357, cfg.days);
          setMultiConfig(cfg);
          setActiveSession(session);
          setMultiDataset({
            masterSeed: session.masterSeed ?? 24681357,
            cases,
            snapshot: snap,
            hubName: Object.fromEntries(snap.hubs.map((h) => [h.id, h.name])),
          });
          setStep('run_multiday');
          return;
        }
        setActiveSession(session);
        setStep('run_scenario');
      }}
    />
  );
}
