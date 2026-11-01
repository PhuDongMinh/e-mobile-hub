import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import NetworkMap from '../../components/operator/NetworkMap.jsx';
import { Button, Card, KpiStrip, MapLegend } from '../../components/operator/NetworkParts.jsx';
import { fetchNetworkSnapshot } from '../../services/networkService.js';
import {
  DEFAULT_POLICY,
  EVENT_TYPES,
  MAX_DAYS,
  POLICIES,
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
const DEFAULT_SPEED = 2;
const MAX_DOTS_PER_TRIP = 4;
const SESSIONS_KEY = 'emh:so:simulation-sessions';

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
  const [error, setError] = useState(null);

  const submit = (e) => {
    e.preventDefault();
    const result = validateConfig({ days, policyId });
    if (result.error) return setError(result.error);
    onReview({ name: name.trim() || 'Untitled scenario', days: result.days, policy: result.policy });
  };

  return (
    <div className="grid grid-cols-[1fr_360px] gap-4">
      <Card className="p-6">
        <h2 className="font-display text-[22px] font-semibold">New simulation</h2>
        <p className="mt-1 text-[13px] text-hub-ink-muted">
          Runs on an isolated copy of the current network ({snapshot.totals.hubs} hubs, {snapshot.totals.fleet} vehicles). Live operations are not changed.
        </p>
        <form onSubmit={submit} className="mt-6 max-w-[480px] space-y-4 text-[13px]">
          <label className="block">
            <span className="mb-1 block font-medium">Scenario name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-hub-border px-3 py-2" />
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
              className={`w-32 rounded-lg border px-3 py-2 ${error ? 'border-hub-unavailable bg-hub-unavailable-bg' : 'border-hub-border'}`}
            />
            <span className={`mt-1 block text-xs ${error ? 'text-hub-unavailable' : 'text-hub-ink-muted'}`}>{error ?? `1–${MAX_DAYS} days · each day runs 24 hourly intervals`}</span>
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Smart-charging policy</span>
            <select value={policyId} onChange={(e) => setPolicyId(e.target.value)} className="w-full rounded-lg border border-hub-border bg-white px-3 py-2">
              {POLICIES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <Button variant="primary" type="submit">
            Generate test cases
          </Button>
        </form>
      </Card>

      <Card className="p-5">
        <h3 className="font-display text-[17px] font-semibold">Saved sessions</h3>
        {sessions.length === 0 ? (
          <p className="mt-2 text-[13px] text-hub-ink-muted">No sessions yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-hub-divider text-[13px]">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{s.name}</p>
                  <p className="text-xs text-hub-ink-muted">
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
          <p className="mt-1 text-[13px] text-hub-ink-muted">
            {config.days} days · {config.days * 24} hourly intervals · {config.policy.label} · master seed {formatSeed(dataset.masterSeed)} · seeds and test cases locked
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
        <span className="text-hub-ink-muted">Shortages and full hubs are detected during the run.</span>
      </div>
      <div className="mt-4 max-h-[460px] overflow-auto rounded-lg border border-hub-border">
        <table className="w-full text-left text-[13px]">
          <thead className="sticky top-0 bg-so-canvas text-xs text-hub-ink-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Case</th>
              <th className="px-3 py-2 font-medium">Starts</th>
              <th className="px-3 py-2 font-medium">Type</th>
              <th className="px-3 py-2 font-medium">Hub</th>
              <th className="px-3 py-2 font-medium">Duration</th>
              <th className="px-3 py-2 font-medium">Profile</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hub-divider">
            {dataset.cases.map((c) => (
              <tr key={c.id}>
                <td className="px-3 py-1.5 text-hub-ink-muted">{c.id}</td>
                <td className="px-3 py-1.5 tabular-nums">{shortClock(c.start)}</td>
                <td className="px-3 py-1.5">
                  <span className="flex items-center gap-2">
                    <EventMark type={c.type} /> {EVENT_TYPES[c.type].label}
                  </span>
                </td>
                <td className="px-3 py-1.5">{dataset.hubName[c.hubId]}</td>
                <td className="px-3 py-1.5">{c.duration} h</td>
                <td className="px-3 py-1.5 text-hub-ink-muted">{profileOf(c.start % 24)}</td>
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
      <div className="ml-12 grid grid-cols-24 gap-[3px] text-[11px] text-hub-ink-muted">
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h}>{h % 3 === 0 ? pad(h) : ''}</span>
        ))}
      </div>
      {Array.from({ length: days }, (_, d) => (
        <div key={d} className="mt-[3px] flex items-center">
          <span className="w-12 shrink-0 text-xs text-hub-ink-muted">Day {d + 1}</span>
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
                    t === now ? 'bg-white ring-[1.5px] ring-hub-ink' : done ? 'bg-so-cell hover:brightness-95' : 'bg-so-cell-empty'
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

function RunStep({ config, dataset, snapshot, replayOf, onExit }) {
  const run = useMemo(
    () => runSimulation(snapshot, { masterSeed: dataset.masterSeed, days: config.days, policy: config.policy, cases: dataset.cases }),
    [snapshot, dataset, config],
  );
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
      const next = Math.min(limit, timeRef.current + ((now - last) / 1000) * speed);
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
    saveSession({
      id: sessionId.current,
      name: config.name,
      days: config.days,
      policyId: config.policy.id,
      masterSeed: dataset.masterSeed,
      status: status === 'completed' ? 'Completed' : 'Stopped',
      hours: limit,
      snapshot,
      createdAt: Date.now(),
    });
  }, [finished, status, replayOf, config, dataset, snapshot, limit]);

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

  const trips = run.frames[index].trips;
  const movers = trips.flatMap((trip, k) =>
    Array.from({ length: Math.min(trip.count, MAX_DOTS_PER_TRIP) }, (_, j) => {
      // Stagger the dots of one trip so a group reads as several vehicles, not one.
      const p = Math.min(1, Math.max(0, frac * 1.25 - j * 0.08));
      return { id: `${index}-${k}-${j}`, from: trip.from, to: trip.to, progress: p };
    }),
  );
  const flows = trips.map((trip) => ({ from: trip.from, to: trip.to, kind: 'trip' }));

  const sofar = partialTotals(run, Math.min(total, Math.ceil(shown)));
  const fleet = hubs.reduce((a, h) => a + h.fleet, 0);
  const available = hubs.reduce((a, h) => a + h.vehiclesAvailable, 0);
  const inTransit = trips.reduce((a, t) => a + t.count, 0);
  const parkingUsed = hubs.reduce((a, h) => a + h.parkingUsed, 0);
  const parkingTotal = hubs.reduce((a, h) => a + h.parkingTotal, 0);
  const short = hubs.filter((h) => h.open && h.fleet && h.vehiclesAvailable / h.fleet < 0.15);
  const recent = run.events.filter((e) => e.t <= index).slice(-9).reverse();
  const pct = Math.round((Math.min(time, limit) / total) * 100);

  const pill = {
    running: ['bg-hub-queued/10 text-hub-queued', `Running · ${clock(shown)}`],
    replay: ['bg-hub-charging/10 text-hub-charging', `Replay · ${clock(shown)}`],
    paused: ['bg-hub-reserved/10 text-hub-reserved', `Paused · ${clock(shown)}`],
    stopped: ['bg-hub-unavailable-bg text-hub-unavailable', `Stopped · through ${shortClock(Math.max(0, limit - 1))}`],
    completed: ['bg-hub-available/10 text-hub-available', 'Completed'],
  }[status];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <h2 className="font-display text-[26px] font-semibold">{config.name}</h2>
        <span className={`rounded-md px-2 py-0.5 text-[13px] font-medium tabular-nums ${pill[0]}`}>● {pill[1]}</span>
        <span className="text-[13px] text-hub-ink-muted">
          {sessionId.current} · seed {formatSeed(dataset.masterSeed)} · {config.policy.label}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <label className="flex items-center gap-2 text-[13px] text-hub-ink-muted">
            Speed
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="rounded-lg border border-hub-border bg-white px-2 py-1.5 text-hub-ink">
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s} h/s
                </option>
              ))}
            </select>
          </label>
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
          { value: short.length, of: `of ${hubs.length}`, label: 'Hubs short now', hint: short.map((h) => h.code).join(' · ') || 'none', tone: short.length ? 'warn' : undefined },
          { value: available, of: `/ ${fleet}`, label: 'Vehicles at hubs', hint: `${inTransit} on the road this hour` },
          { value: `${parkingTotal ? Math.round((parkingUsed / parkingTotal) * 100) : 0}%`, label: 'Parking occupancy', hint: `${profileOf(index % 24)} profile` },
          { value: sofar.incidents, label: 'Incidents detected', hint: `${sofar.shortageHours} shortage hours so far`, tone: sofar.incidents ? 'alert' : undefined },
        ]}
      />

      <div className="grid grid-cols-[1fr_340px] gap-4">
        <Card className="relative h-[520px] overflow-hidden">
          <NetworkMap hubs={hubs} flows={flows} movers={movers} selectedId={selectedId} onSelect={setSelectedId} />
          <div className="absolute top-4 left-4 z-[500] rounded-xl border border-hub-border bg-white/95 px-4 py-2.5 shadow-hub-card">
            <p className="font-display text-[22px] leading-none font-semibold tabular-nums">{clock(shown)}</p>
            <p className="mt-1 text-xs text-hub-ink-muted">
              Simulated time · {speed} h per second · isolated copy
            </p>
          </div>
        </Card>

        <div className="flex h-[520px] flex-col gap-4">
          <Card className="min-h-0 flex-1 overflow-auto px-4 py-3.5">
            <p className="mb-2 text-[11px] font-semibold tracking-wider text-hub-ink-muted uppercase">Latest simulated events</p>
            {recent.length === 0 ? (
              <p className="text-[13px] text-hub-ink-muted">Nothing abnormal yet.</p>
            ) : (
              <ul className="space-y-2 text-[13px]">
                {recent.map((e) => (
                  <li key={`${e.t}-${e.type}-${e.hubId}`} className="flex items-center gap-3">
                    <span className="w-16 shrink-0 text-xs text-hub-ink-muted tabular-nums">{shortClock(e.t)}</span>
                    <span className="grid w-3 place-items-center">
                      <EventMark type={e.type} size={8} />
                    </span>
                    <span className="truncate">
                      {EVENT_TYPES[e.type].label} · {hubName[e.hubId]}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <MapLegend extra={[[<span key="d" className="size-2 rounded-full bg-hub-available" />, 'Vehicle on a simulated trip']]} />
        </div>
      </div>

      <Card className="px-5 py-4">
        <div className="mb-3 flex items-baseline gap-3">
          <h3 className="font-display text-[17px] font-semibold">Timeline</h3>
          <span className="text-[13px] text-hub-ink-muted">
            {Math.floor(Math.min(time, limit))} of {total} hours · {pct}% · click an hour to replay from it
          </span>
        </div>
        <div className="mb-3 h-1.5 rounded-full bg-so-cell-empty">
          <div className="h-full rounded-full bg-so-sidebar" style={{ width: `${pct}%` }} />
        </div>
        <TimeAxis run={run} days={config.days} time={time} limit={limit} onSeek={seek} />
        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-hub-ink-muted">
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
          <div className="mt-3 grid grid-cols-4 gap-4 text-[13px]">
            {(() => {
              const result = partialTotals(run, limit);
              return [
                ['Trips served', result.trips],
                ['Shortage hours', result.shortageHours],
                ['Incidents', result.incidents],
                ['Peak parking', `${Math.round(result.peakUtil.value * 100)}% · ${shortClock(result.peakUtil.at)}`],
              ];
            })().map(([label, value]) => (
              <div key={label} className="rounded-lg bg-so-canvas px-3 py-2.5">
                <p className="text-hub-ink-muted">{label}</p>
                <p className="font-display text-xl font-semibold">{value}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 mb-2 text-[11px] font-semibold tracking-wider text-hub-ink-muted uppercase">Recommendations</p>
          <ul className="space-y-2 text-[13px]">
            {run.recommendations.map((r) => (
              <li key={r.title} className="rounded-lg border border-hub-border px-3 py-2">
                <p className="font-medium">{r.title}</p>
                <p className="text-hub-ink-muted">{r.detail}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-hub-ink-muted">Simulation results do not change live resources.</p>
        </Card>
      )}

      {confirmStop && (
        <div className="fixed inset-0 z-[1000] grid place-items-center bg-black/40" role="dialog" aria-modal="true">
          <Card className="w-[400px] p-5">
            <h3 className="font-display text-[17px] font-semibold">Stop simulation?</h3>
            <p className="mt-2 text-[13px] text-hub-ink-muted">Results will be kept through the latest completed hour ({shortClock(Math.max(0, Math.floor(time) - 1))}). You can replay it later.</p>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmStop(false)}>
                Keep running
              </Button>
              <Button
                variant="primary"
                className="!bg-hub-unavailable hover:!bg-hub-unavailable-pressed"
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
    fetchNetworkSnapshot().then(setLiveSnapshot);
  }, []);

  // Main flow 6: freeze the network the moment test cases are generated; the run never reads live data again.
  const snapshot = replayOf?.snapshot ?? dataset?.snapshot ?? liveSnapshot;

  const generate = (cfg, base, seed = newMasterSeed()) => {
    const frozen = structuredClone(base);
    const { cases } = generateTestCases(frozen, seed, cfg.days);
    setDataset({ masterSeed: seed, cases, snapshot: frozen, hubName: Object.fromEntries(frozen.hubs.map((h) => [h.id, h.name])) });
  };

  if (!liveSnapshot) return <p className="text-sm text-hub-ink-muted">Loading network…</p>;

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
          const cfg = { name: s.name, days: s.days, policy: POLICIES.find((p) => p.id === s.policyId) ?? DEFAULT_POLICY };
          const { cases } = generateTestCases(s.snapshot, s.masterSeed, s.days);
          setConfig(cfg);
          setReplayOf(s);
          setDataset({ masterSeed: s.masterSeed, cases, snapshot: s.snapshot, hubName: {} });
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
