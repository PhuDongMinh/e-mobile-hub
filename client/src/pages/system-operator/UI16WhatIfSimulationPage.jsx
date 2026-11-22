import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import NetworkMap from '../../components/operator/NetworkMap.jsx';
import { Button, Card, KpiStrip } from '../../components/operator/NetworkParts.jsx';
import { fetchNetworkSnapshot } from '../../services/networkService.js';
// CHANGED: Import simulation persistence API helpers
import { act, createSimulationApi, fetchSimulationsApi } from '../../services/soStore.js';
import {
  DEFAULT_POLICY,
  DISPATCH_DEFAULTS,
  EVENT_TYPES,
  FORECAST_HORIZONS,
  MAX_DAYS,
  POLICIES,
  compareDispatch,
  formatSeed,
  generateTestCases,
  newMasterSeed,
  partialTotals,
  profileOf,
  runSimulation,
  stateAt,
  validateConfig,
} from '../../services/simulationEngine.js';

// Simulated hours per real second. 2 h/s plays a 7-day run in under a minute and a half.
const SPEEDS = [0.5, 1, 2, 4, 8, 16];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DEFAULT_SPEED = 2;
const MAX_DOTS_PER_TRIP = 4;
const SESSIONS_KEY = 'emh:so:simulation-sessions';
const DISPATCH_COLOR = '#2f5fd0';

const pad = (n) => String(n).padStart(2, '0');
const clock = (t) => `Day ${Math.floor(t / 24) + 1} · ${pad(Math.floor(t % 24))}:${pad(Math.floor((t % 1) * 60))}`;
const shortClock = (t) => `D${Math.floor(t / 24) + 1} ${pad(t % 24)}:00`;

function loadSessions() {
  try {
    return JSON.parse(localStorage.getItem(SESSIONS_KEY)) ?? [];
  } catch {
    return [];
  }
}
function saveSession(session) {
  try {
    const rest = loadSessions().filter((s) => s.id !== session.id);
    localStorage.setItem(SESSIONS_KEY, JSON.stringify([session, ...rest].slice(0, 12)));
  } catch {
    // E6: saving is best-effort here; the run itself stays on screen.
  }
}

function EventMark({ type, size = 9 }) {
  const { color, shape } = EVENT_TYPES[type];
  if (shape === 'square') return <span className="inline-block" style={{ width: size, height: size, background: color }} />;
  if (shape === 'diamond') return <span className="inline-block rotate-45" style={{ width: size - 1, height: size - 1, background: color }} />;
  if (shape === 'ring') return <span className="inline-block rounded-full border-2" style={{ width: size, height: size, borderColor: color }} />;
  if (shape === 'bar') return <span className="inline-block" style={{ width: size + 3, height: 3, background: color }} />;
  return <span className="inline-block rounded-full" style={{ width: size, height: size, background: color }} />;
}

// --------------------------------------------------------------------------- configure (SO-06 / SO-06A / SO-06B)

function ConfigureStep({ snapshot, sessions, onReview, onReplay }) {
  const [name, setName] = useState('Exam week surge');
  const [days, setDays] = useState('7');
  const [policyId, setPolicyId] = useState(DEFAULT_POLICY.id);
  const [dispatch, setDispatch] = useState(false);
  const [horizon, setHorizon] = useState(String(DISPATCH_DEFAULTS.horizon));
  const [error, setError] = useState(null);

  const submit = (e) => {
    e.preventDefault();
    const result = validateConfig({ days, policyId });
    if (result.error) return setError(result.error);
    onReview({ name: name.trim() || 'Untitled scenario', days: result.days, policy: result.policy, dispatch, horizon: Number(horizon) });
  };

  return (
    // CHANGED: responsive grid so saved sessions stack cleanly on narrower screens
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_340px]">
      <Card className="p-6">
        <h2 className="font-display text-[22px] font-semibold">New simulation</h2>
        <p className="mt-1 text-[13px] text-so-text-muted">
          Runs on an isolated copy of the current network ({snapshot.totals.hubs} hubs, {snapshot.totals.fleet} vehicles). Live operations are not changed.
        </p>
        <form onSubmit={submit} className="mt-6 max-w-[480px] space-y-4 text-[13px]">
          <label className="block">
            <span className="mb-1 block font-medium">Scenario name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-so-border px-3 py-2" />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Duration (days)</span>
            <input
              value={days}
              onChange={(e) => {
                setDays(e.target.value);
                setError(null);
              }}
              inputMode="numeric"
              aria-invalid={Boolean(error)}
              className={`w-32 rounded-lg border px-3 py-2 ${error ? 'border-so-danger bg-so-danger-bg' : 'border-so-border'}`}
            />
            <span className={`mt-1 block text-xs ${error ? 'text-so-danger' : 'text-so-text-muted'}`}>{error ?? `1–${MAX_DAYS} days · each day runs 24 hourly intervals`}</span>
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Smart-charging policy</span>
            <select value={policyId} onChange={(e) => setPolicyId(e.target.value)} className="w-full rounded-lg border border-so-border bg-white px-3 py-2">
              {POLICIES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={dispatch} onChange={(e) => setDispatch(e.target.checked)} className="mt-0.5" />
            <span>
              <span className="block font-medium">Rebalance vehicles between hubs</span>
              <span className="block text-xs text-so-text-muted">Checks future demand and uncertain returns before moving vehicles. A donor must stay above reserve in every forecast hour.</span>
            </span>
          </label>
          {dispatch && (
            <label className="block pl-6">
              <span className="mb-1 block font-medium">Protect donor hubs for</span>
              <select value={horizon} onChange={(e) => setHorizon(e.target.value)} className="rounded-lg border border-so-border bg-white px-3 py-2">
                {FORECAST_HORIZONS.map((hours) => (
                  <option key={hours} value={hours}>{hours} hours</option>
                ))}
              </select>
              <span className="mt-1 block text-xs text-so-text-muted">Transfers that put a donor below reserve during this window are blocked or reduced.</span>
            </label>
          )}
          <Button variant="primary" type="submit">
            Generate test cases
          </Button>
        </form>
      </Card>

      <Card className="p-5">
        <h3 className="font-display text-[17px] font-semibold">Saved sessions</h3>
        {sessions.length === 0 ? (
          <p className="mt-2 text-[13px] text-so-text-muted">No sessions yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-so-border text-[13px]">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{s.name}</p>
                  <p className="text-xs text-so-text-muted">
                    {s.id} · {s.days} d · seed {formatSeed(s.masterSeed)} · {s.status}
                  </p>
                </div>
                <Button onClick={() => onReplay(s)}>Replay</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

// --------------------------------------------------------------------------- review (SO-06C / SO-06D)

function ReviewStep({ config, dataset, onRegenerate, onStart, onBack }) {
  const counts = Object.keys(EVENT_TYPES)
    .map((type) => [type, dataset.cases.filter((c) => c.type === type).length])
    .filter(([, n]) => n);
  return (
    <Card className="p-6">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="font-display text-[22px] font-semibold">{config.name}</h2>
          <p className="mt-1 text-[13px] text-so-text-muted">
            {config.days} days · {config.days * 24} hourly intervals · {config.policy.label}{config.dispatch ? ` · rebalancing on · donor protection ${config.horizon} h` : ''} · master seed {formatSeed(dataset.masterSeed)} · seeds and test cases locked
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onBack}>
            Back
          </Button>
          <Button onClick={onRegenerate}>Reject &amp; regenerate</Button>
          <Button variant="primary" onClick={onStart}>
            Start simulation
          </Button>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap gap-5 text-[13px]">
        {counts.map(([type, n]) => (
          <span key={type} className="flex items-center gap-2">
            <EventMark type={type} /> {EVENT_TYPES[type].label} <b>{n}</b>
          </span>
        ))}
        <span className="text-so-text-muted">Shortages and full hubs are detected during the run.</span>
      </div>
      <div className="mt-4 max-h-[460px] overflow-auto rounded-lg border border-so-border">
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
  );
}

// --------------------------------------------------------------------------- time axis (SO-06E progress grid)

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

// --------------------------------------------------------------------------- run / results (SO-06E … SO-06K)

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
      movedOut: sumBy(f.moves, 'from', hubId),
      movedIn: prev ? sumBy(prev.moves, 'to', hubId) : 0,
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
      <p className="mt-2 text-xs text-so-text-muted">Forecast floor / reserve = lowest conservative projected vehicles after demand during the selected horizon. Returns are discounted for uncertainty. Turned away = returns that found no free bay.</p>
    </div>
  );
}

function DispatchSummary({ compare, run, limit, complete, hubName }) {
  const byPair = {};
  run.frames.slice(0, limit).forEach((f) =>
    f.moves.forEach((m) => {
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
          {blocked.length > 0 && (
            <ul className="mt-2 space-y-1">
              {blocked.slice(0, 5).map((move, i) => (
                <li key={`${move.from}-${move.to}-${i}`}>{hubName[move.from]} → {hubName[move.to]} · {move.reason}</li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <>
          {complete && (
            <div className="grid grid-cols-4 gap-4 text-[13px]">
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
            {run.dispatch.moves.filter((m) => m.t < limit).reduce((a, m) => a + m.count, 0)} vehicles moved ({run.dispatch.moves.filter((m) => m.t < limit && m.kind === 'parking').reduce((a, m) => a + m.count, 0)} to relieve full hubs){complete ? ` · donor hubs had ${compare.donorHarm} extra unmet rentals · same seed and demand draws` : ''}
          </p>
          {blocked.length > 0 && (
            <div className="mt-2 rounded-lg border border-so-border px-3 py-2 text-[13px]">
              <p className="font-medium">Moves reduced or blocked by future reserve</p>
              <ul className="mt-1 space-y-1 text-so-text-muted">
                {blocked.slice(0, 5).map((move, i) => (
                  <li key={`${move.from}-${move.to}-${i}`}>{hubName[move.from]} → {hubName[move.to]} · {move.reason}</li>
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

function RunStep({ config, dataset, snapshot, replayOf, onExit }) {
  const { run, compare } = useMemo(() => {
    const options = { masterSeed: dataset.masterSeed, days: config.days, policy: config.policy, cases: dataset.cases };
    if (!config.dispatch) return { run: runSimulation(snapshot, options), compare: null };
    const result = compareDispatch(snapshot, { ...options, dispatch: { horizon: config.horizon } });
    return { run: result.run, compare: result };
  }, [snapshot, dataset, config]);
  const total = config.days * 24;
  const [time, setTime] = useState(0);
  const [speed, setSpeed] = useState(DEFAULT_SPEED);
  const [status, setStatus] = useState(replayOf ? 'replay' : 'running'); // running | paused | stopped | completed | replay
  const [confirmStop, setConfirmStop] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  // A4 freezes results at the hour reached; playback can still scrub inside that window.
  const [limit, setLimit] = useState(replayOf?.hours ?? total);
  const timeRef = useRef(0);
  const sessionId = useRef(replayOf?.id ?? `SIM-${pad(Math.floor(Math.random() * 9000) + 1000)}`);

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
    if (!finished || replayOf) return;
    const result = partialTotals(run, limit);
    saveSession({
      id: sessionId.current,
      name: config.name,
      days: config.days,
      policyId: config.policy.id,
      dispatch: Boolean(config.dispatch),
      horizon: config.horizon ?? DISPATCH_DEFAULTS.horizon,
      masterSeed: dataset.masterSeed,
      status: status === 'completed' ? 'Completed' : 'Stopped',
      hours: limit,
      snapshot,
      createdAt: Date.now(),
    });
    // ADDED: Persist completed/stopped simulation scenario to PostgreSQL via POST /api/v1/simulations
    createSimulationApi({
      name: config.name,
      days: config.days,
      policyId: config.policy.id,
      masterSeed: String(dataset.masterSeed),
      status: status === 'completed' ? 'COMPLETED' : 'STOPPED',
      hoursCompleted: limit,
      summary: {
        trips: result.trips,
        shortageHours: result.shortageHours,
        incidents: result.incidents,
        peakUtil: result.peakUtil,
      },
    }).catch(() => {});
    act({ module: 'Simulation', action: status === 'completed' ? 'Completed simulation' : 'Stopped simulation early', target: sessionId.current, detail: `${config.name} · ${limit} of ${config.days * 24} h · seed ${formatSeed(dataset.masterSeed)}` });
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
    code: `HUB-${pad(i + 1)}`,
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
    Array.from({ length: Math.min(trip.count, MAX_DOTS_PER_TRIP) }, (_, j) => {
      // Stagger the dots of one trip so a group reads as several vehicles, not one.
      const p = Math.min(1, Math.max(0, frac * 1.25 - j * 0.08));
      return { id: `${index}-${k}-${j}`, from: trip.from, to: trip.to, progress: p };
    }),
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
  const flows = [...trips.map((trip) => ({ from: trip.from, to: trip.to, kind: 'trip' })), ...moves.map((mv) => ({ from: mv.from, to: mv.to, kind: 'accepted' }))];

  const sofar = partialTotals(run, Math.min(total, Math.ceil(shown)));
  const fleet = hubs.reduce((a, h) => a + h.fleet, 0);
  const available = hubs.reduce((a, h) => a + h.vehiclesAvailable, 0);
  const inTransit = trips.reduce((a, t) => a + t.count, 0);
  const rebalanced = run.frames.slice(0, Math.min(total, Math.ceil(shown))).reduce((a, f) => a + f.moves.reduce((b, m) => b + m.count, 0), 0);
  const recent = run.events.filter((e) => e.t <= index).slice(-9).reverse();
  const pct = Math.round((Math.min(time, limit) / total) * 100);

  const pill = {
    running: ['bg-hub-queued/10 text-hub-queued', `Running · ${clock(shown)}`],
    replay: ['bg-hub-charging/10 text-hub-charging', `Replay · ${clock(shown)}`],
    paused: ['bg-so-warning/10 text-so-warning', `Paused · ${clock(shown)}`],
    stopped: ['bg-so-danger-bg text-so-danger', `Stopped · through ${shortClock(Math.max(0, limit - 1))}`],
    completed: ['bg-so-available/10 text-so-available', 'Completed'],
  }[status];

  return (
    <div className="flex flex-col gap-4">
      {/* CHANGED: allow header wrap so actions never overflow */}
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-[26px] font-semibold">{config.name}</h2>
        <span className={`rounded-md px-2 py-0.5 text-[13px] font-medium tabular-nums ${pill[0]}`}>● {pill[1]}</span>
        <span className="text-[13px] text-so-text-muted">
          {sessionId.current} · seed {formatSeed(dataset.masterSeed)} · {config.policy.label}
        </span>
        <div className="ml-auto flex items-center gap-2">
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
          <Button variant="ghost" onClick={onExit}>
            {finished || replayOf ? 'Close' : 'Back'}
          </Button>
        </div>
      </div>

      <KpiStrip
        items={[
          { value: sofar.shortageHours, label: 'Shortage hours', hint: `so far · ${sofar.hours} of ${total} h`, tone: sofar.shortageHours ? 'warn' : undefined },
          { value: `${Math.round(sofar.peakUtil.value * 100)}%`, label: 'Peak utilisation', hint: sofar.hours ? shortClock(sofar.peakUtil.at) : '—' },
          { value: sofar.incidents, label: 'Incidents detected', hint: `in ${sofar.hours} simulated hours`, tone: sofar.incidents ? 'alert' : undefined },
          { value: sofar.trips, label: 'Vehicles moved', hint: config.dispatch ? `${rebalanced} rebalanced · ${available}/${fleet} at hubs` : `${inTransit} on the road now · ${available}/${fleet} at hubs` },
        ]}
      />

      {/* CHANGED: responsive map + event feed grid (keeping PR #22 moveMovers for rebalancing simulation) */}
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
              1 s real time = {speed} simulated {speed === 1 ? 'hour' : 'hours'} · hubs and vehicles update every simulated minute
            </p>
          </div>
          <div className="absolute right-4 bottom-4 z-[500] flex items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs">
            <span className="size-2.5 rounded-full border-2 border-white bg-so-primary ring-1 ring-so-primary/30" /> Vehicle moving between hubs
            <span className="h-0.5 w-[18px] bg-so-inverse" /> Simulated trip
            {config.dispatch && (
              <>
                <span className="size-2.5 rounded-full border-2 border-white ring-1" style={{ background: DISPATCH_COLOR, '--tw-ring-color': DISPATCH_COLOR }} /> Rebalancing move
              </>
            )}
          </div>
        </Card>

        <div className="flex h-[480px] flex-col xl:h-[560px]">
          <Card className="flex min-h-0 flex-1 flex-col overflow-auto px-4 py-3.5">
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
        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-so-text-muted">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-3.5 rounded-sm bg-so-cell" /> Simulated
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-3.5 rounded-sm bg-so-cell-empty" /> Not yet
          </span>
          {Object.entries(EVENT_TYPES).map(([type, { label }]) => (
            <span key={type} className="flex items-center gap-1.5">
              <EventMark type={type} size={8} /> {label}
            </span>
          ))}
        </div>
      </Card>

      {finished && (
        <Card className="px-5 py-4">
          <h3 className="font-display text-[17px] font-semibold">{status === 'completed' ? 'Results' : `Partial results · through ${shortClock(Math.max(0, limit - 1))}`}</h3>
          {/* CHANGED: responsive 2-col -> 4-col results grid */}
          <div className="mt-3 grid grid-cols-2 gap-4 text-[13px] lg:grid-cols-4">
            {(() => {
              const result = partialTotals(run, limit);
              return [
                ['Trips served', result.trips],
                ['Shortage hours', result.shortageHours],
                ['Incidents', result.incidents],
                ['Peak parking', `${Math.round(result.peakUtil.value * 100)}% · ${shortClock(result.peakUtil.at)}`],
              ];
            })().map(([label, value]) => (
              <div key={label} className="rounded-lg bg-so-base px-3 py-2.5">
                <p className="text-so-text-muted">{label}</p>
                <p className="font-display text-xl font-semibold">{value}</p>
              </div>
            ))}
          </div>
          {config.dispatch && compare && <DispatchSummary compare={compare} run={run} limit={limit} complete={status === 'completed'} hubName={hubName} />}
          <TrendTable run={run} hubs={snapshot.hubs} limit={limit} />
          <p className="mt-4 mb-2 text-[11px] font-semibold tracking-wider text-so-text-muted uppercase">Recommendations</p>
          <ul className="space-y-2 text-[13px]">
            {run.recommendations.map((r) => (
              <li key={r.title} className="rounded-lg border border-so-border px-3 py-2">
                <p className="font-medium">{r.title}</p>
                <p className="text-so-text-muted">{r.detail}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-so-text-muted">Simulation results do not change live resources.</p>
        </Card>
      )}

      {confirmStop && (
        <div className="fixed inset-0 z-[1000] grid place-items-center bg-black/40 px-4" role="dialog" aria-modal="true">
          {/* CHANGED: responsive modal max-width */}
          <Card className="w-full max-w-[400px] p-5">
            <h3 className="font-display text-[17px] font-semibold">Stop simulation?</h3>
            <p className="mt-2 text-[13px] text-so-text-muted">Results will be kept through the latest completed hour ({shortClock(Math.max(0, Math.floor(time) - 1))}). You can replay it later.</p>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmStop(false)}>
                Keep running
              </Button>
              <Button
                variant="primary"
                className="!bg-so-danger hover:!bg-so-danger"
                onClick={() => {
                  const reached = Math.max(1, Math.floor(timeRef.current));
                  setLimit(reached);
                  timeRef.current = reached;
                  setTime(reached);
                  setStatus('stopped');
                  setConfirmStop(false);
                }}
              >
                Stop
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- page

export default function UI16WhatIfSimulationPage() {
  const [liveSnapshot, setLiveSnapshot] = useState(null);
  const [sessions, setSessions] = useState(loadSessions);
  const [step, setStep] = useState('configure');
  const [config, setConfig] = useState(null);
  const [dataset, setDataset] = useState(null);
  const [replayOf, setReplayOf] = useState(null);

  useEffect(() => {
    fetchNetworkSnapshot().then((snap) => {
      setLiveSnapshot(snap);
      // ADDED: Hydrate saved simulation scenarios from PostgreSQL GET /api/v1/simulations
      fetchSimulationsApi()
        .then((remote) => {
          if (!Array.isArray(remote) || !remote.length) return;
          setSessions((local) => {
            const localIds = new Set(local.map((x) => x.id));
            const merged = [
              ...local,
              ...remote
                .filter((r) => !localIds.has(r.id))
                .map((r) => ({
                  id: r.id,
                  name: r.name,
                  days: Number(r.parameters?.days ?? 7),
                  policyId: r.parameters?.policyId ?? DEFAULT_POLICY.id,
                  masterSeed: Number(r.parameters?.masterSeed ?? 1001),
                  status: r.status === 'STOPPED' ? 'Stopped' : 'Completed',
                  hours: Number(r.parameters?.hoursCompleted ?? (Number(r.parameters?.days ?? 7) * 24)),
                  snapshot: snap,
                  createdAt: new Date(r.createdAt).getTime(),
                })),
            ];
            return merged.slice(0, 12);
          });
        })
        .catch(() => {});
    });
  }, []);

  // Main flow 6: freeze the network the moment test cases are generated; the run never reads live data again.
  const snapshot = replayOf?.snapshot ?? dataset?.snapshot ?? liveSnapshot;

  const generate = (cfg, base, seed = newMasterSeed()) => {
    const frozen = structuredClone(base);
    const { cases } = generateTestCases(frozen, seed, cfg.days);
    setDataset({ masterSeed: seed, cases, snapshot: frozen, hubName: Object.fromEntries(frozen.hubs.map((h) => [h.id, h.name])) });
  };

  if (!liveSnapshot) return <p className="text-sm text-so-text-muted">Loading network…</p>;

  if (step === 'configure') {
    return (
      <ConfigureStep
        snapshot={liveSnapshot}
        sessions={sessions}
        onReview={(cfg) => {
          setConfig(cfg);
          setReplayOf(null);
          generate(cfg, liveSnapshot);
          setStep('review');
        }}
        onReplay={(s) => {
          // A5: same master seed + stored snapshot rebuild exactly the same frames.
          const cfg = { name: s.name, days: s.days, policy: POLICIES.find((p) => p.id === s.policyId) ?? DEFAULT_POLICY, dispatch: Boolean(s.dispatch), horizon: s.horizon ?? DISPATCH_DEFAULTS.horizon };
          const { cases } = generateTestCases(s.snapshot, s.masterSeed, s.days);
          setConfig(cfg);
          setReplayOf(s);
          setDataset({ masterSeed: s.masterSeed, cases, snapshot: s.snapshot, hubName: Object.fromEntries(s.snapshot.hubs.map((h) => [h.id, h.name])) });
          setStep('run');
        }}
      />
    );
  }

  if (step === 'review') {
    return (
      <ReviewStep
        config={config}
        dataset={dataset}
        onBack={() => setStep('configure')}
        onRegenerate={() => generate(config, liveSnapshot)}
        onStart={() => setStep('run')}
      />
    );
  }

  return (
    <RunStep
      key={`${dataset.masterSeed}-${replayOf?.id ?? 'new'}`}
      config={config}
      dataset={dataset}
      snapshot={snapshot}
      replayOf={replayOf}
      onExit={() => {
        setSessions(loadSessions());
        setReplayOf(null);
        setStep('configure');
      }}
    />
  );
}
