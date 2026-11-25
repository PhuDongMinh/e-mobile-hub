import { Link } from 'react-router-dom';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import GuideTour from '../../components/operator/GuideTour.jsx';
import NetworkMap from '../../components/operator/NetworkMap.jsx';
import { Button, Card } from '../../components/operator/NetworkParts.jsx';
import { DEFAULT_CONFIG, DEFAULT_HANDLING, STEP_MIN, advance, clockLabel, createSimulation, injectBurst, isFinished, peakLoad, startFrame, totals } from '../../services/burstScenario.js';
import { APP_ROUTES } from '../../app/routes.js';
import { fetchNetworkSnapshot } from '../../services/networkService.js';
import { seedNetwork } from '../../services/whatifNetwork.js';

const STATUS_STYLE = { ok: 'text-so-available', tight: 'text-so-warning', full: 'font-semibold text-so-danger', closed: 'text-so-text-muted' };
const STATUS_LABEL = { ok: 'OK', tight: 'Tight', full: 'Full', closed: 'Closed' };
const SIZES = [100, 150, 200, 300];
const DURATIONS = [60, 120, 180];
const SPREADS = [0, 5, 15, 30];
const SPEEDS = [
  [1, 'Slow', 1500],
  [2, 'Normal', 700],
  [3, 'Fast', 250],
];
const TRAFFIC = [
  [0.5, 'Quiet'],
  [1, 'Normal'],
  [1.5, 'Busy'],
];

function sanitizeHub(hub) {
  const parkingTotal = Math.max(1, hub.parkingTotal);
  const parkingUsed = Math.min(parkingTotal, Math.max(0, hub.parkingUsed));
  const vehiclesAvailable = Math.min(parkingUsed, Math.max(0, hub.vehiclesAvailable));
  return { ...hub, parkingTotal, parkingUsed, vehiclesAvailable, fleet: Math.max(hub.fleet, vehiclesAvailable) };
}

const GUIDE = [
  { target: 'run', title: 'Run controls', body: ['Run starts the clock. Pause stops it and Resume continues. Reset goes back to the start and keeps your hub setup.', 'Speed changes how fast the clock moves. One step is 5 simulated minutes, so a 3 h window is 36 steps.', 'The bar and the text on the right show progress, for example "16:40 · 9/36 steps · running".'] },
  { target: 'setup', title: 'Hub setup (optional)', body: ['Before Run you can change one hub: parking spaces, how many are used, vehicles available, fleet size, or close it.', 'Pick the hub here or click it on the map. Hubs you do not touch keep the default scenario.', 'Once running the fields are grey and locked. Press Reset to edit again.'] },
  { target: 'normal', title: 'Normal running', body: ['Window starts and Length set the simulated period. Changing them restarts the window.', 'Background traffic (Quiet, Normal, Busy) sets how many riders move between hubs. You can change it while running.', 'Riders rent at one hub and return to another a few minutes later, so hubs fill and empty by themselves before you send anything.'] },
  { target: 'burst', title: 'Send a burst', body: ['Pick the hub that gets hit, the number of requests and whether they arrive at once or over several minutes.', 'Press the red button at any moment, running or paused. You can send several bursts.', 'The line under the button, such as "16:40 · 200 → Hub KTX B", logs what you sent and when.'] },
  { target: 'react', title: 'How the system reacts', body: ['When a hub has no free space, the returns that do not fit are sent to the nearest hubs with room, filling them up to 90% first.', 'Untick it to see what happens if the system does nothing: those returns are turned away.'] },
  { target: 'stats', title: 'The four numbers', body: ['Burst requests: how many you sent (200).', 'Redirected: returns sent to another hub because theirs was full (120).', 'Turned away: returns that found no space anywhere. The small line shows how many would be turned away if the system did nothing.', 'Highest load: the fullest any hub has been, with its name and time (100%, Hub KTX B, 16:40).'] },
  { target: 'map', title: 'Map circles', body: ['The number in a circle is the vehicles parked at that hub now (KTX B: 600). The ring shows how full the parking is and turns amber from 90%. A grey circle is a closed hub.', 'A red outline is a hub that is full and sends returns away. A green outline is a hub receiving them.', 'A dotted green line with a dot at the end shows the direction. Click a hub to make it the target of the next burst.'] },
  { target: 'legend', title: 'Map legend', body: ['Red circle: Sending. The hub is full, so its returns go elsewhere.', 'Green circle: Receiving. The hub takes the redirected returns.', 'The colours follow the step you are looking at, so they change as the clock moves.'] },
  { target: 'table', title: 'Network table', body: ['One row per hub, for the current 5-minute step. Normal returns: usual returns. Burst: requests from your burst. Rented out: vehicles rented away.', 'Redirected out: returns pushed to other hubs. Redirected in: returns received from other hubs. The "in" numbers add up to the "out" numbers.', 'Parking is used/total. Status is OK, Tight (from 90%) or Full. A yellow row is receiving a burst. Send 200 at the end of a row sends a burst straight to that hub.'] },
  { target: 'slider', title: 'Time slider', body: ['Pause the run, then drag the slider to look back at any earlier step.', 'The map, the legend colours and the table all follow the slider.'] },
];

export default function UI16WhatIfSimulationPage() {
  const [network, setNetwork] = useState(null);
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [handling, setHandling] = useState(DEFAULT_HANDLING);
  const [burst, setBurst] = useState({ hubId: '', size: 150, spreadMin: 0 });
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [version, setVersion] = useState(0);
  const [pickedStep, setPickedStep] = useState(null);
  const [sent, setSent] = useState([]);
  const [guiding, setGuiding] = useState(false);
  const [overrides, setOverrides] = useState({});
  const sims = useRef(null);

  const reset = useCallback((hubs, nextConfig, nextHandling) => {
    sims.current = { live: createSimulation(hubs, nextConfig, nextHandling), idle: createSimulation(hubs, nextConfig, { redirect: false }) };
    setRunning(false);
    setPickedStep(null);
    setSent([]);
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    fetchNetworkSnapshot().then((live) => {
      const current = live.source === 'live' ? live : seedNetwork();
      setNetwork(current);
      setBurst((prev) => ({ ...prev, hubId: current.hubs[0]?.id ?? '' }));
      reset(current.hubs, DEFAULT_CONFIG, DEFAULT_HANDLING);
    });
  }, [reset]);

  useEffect(() => {
    if (!running) return undefined;
    const delay = SPEEDS.find(([value]) => value === speed)[2];
    const timer = setInterval(() => {
      const { live, idle } = sims.current;
      advance(live);
      advance(idle);
      if (isFinished(live)) setRunning(false);
      setVersion((v) => v + 1);
    }, delay);
    return () => clearInterval(timer);
  }, [running, speed]);

  const sim = sims.current?.live;
  const idle = sims.current?.idle;
  const baseHubs = network?.hubs ?? [];
  const rawHubs = useMemo(() => baseHubs.map((hub) => ({ ...hub, ...overrides[hub.id] })), [baseHubs, overrides]);
  const hubs = useMemo(() => rawHubs.map(sanitizeHub), [rawHubs]);
  const frames = sim?.frames ?? [];
  const summary = useMemo(() => totals(frames), [version]);
  const idleSummary = useMemo(() => (idle ? totals(idle.frames) : null), [version]);
  const peak = useMemo(() => (frames.length ? peakLoad(hubs, frames) : null), [version]);

  if (!sim) return <p className="text-sm text-so-text-muted">Reading current network state…</p>;

  const editHub = (hubId, changes) => {
    const nextOverrides = { ...overrides, [hubId]: { ...overrides[hubId], ...changes } };
    setOverrides(nextOverrides);
    reset(baseHubs.map((hub) => sanitizeHub({ ...hub, ...nextOverrides[hub.id] })), config, handling);
  };
  const restoreHub = (hubId) => {
    const { [hubId]: _removed, ...rest } = overrides;
    setOverrides(rest);
    reset(baseHubs.map((hub) => sanitizeHub({ ...hub, ...rest[hub.id] })), config, handling);
  };
  const changeWindow = (changes) => {
    const next = { ...config, ...changes };
    setConfig(next);
    reset(hubs, next, handling);
  };
  const changeLive = (changes) => {
    const next = { ...config, ...changes };
    setConfig(next);
    sims.current.live.config = { ...next };
    sims.current.idle.config = { ...next };
    setVersion((v) => v + 1);
  };
  const changeHandling = (changes) => {
    const next = { ...handling, ...changes };
    setHandling(next);
    sims.current.live.handling = { ...next };
    setVersion((v) => v + 1);
  };
  const pickHub = (hubId) => {
    setBurst((prev) => ({ ...prev, hubId }));
  };
  const sendBurst = (hubId = burst.hubId) => {
    if (!hubId || burst.size < 1 || isFinished(sim)) return;
    const request = { ...burst, hubId };
    injectBurst(sim, request);
    injectBurst(idle, request);
    setSent((prev) => [...prev, { clock: clockLabel(config.startHour * 60 + sim.step * STEP_MIN), hubId, size: burst.size, spreadMin: burst.spreadMin }]);
    setRunning(true);
    setVersion((v) => v + 1);
  };

  const hubName = (id) => hubs.find((hub) => hub.id === id)?.name ?? id;
  const finished = isFinished(sim);
  const latest = frames.length - 1;
  const viewIndex = running || pickedStep === null ? latest : Math.min(pickedStep, latest);
  const frame = viewIndex >= 0 ? frames[viewIndex] : startFrame(sim);
  const roles = {};
  const mark = (id, role) => {
    const rank = { send: 3, receive: 2, move: 1 };
    if (!roles[id] || rank[role] > rank[roles[id]]) roles[id] = role;
  };
  frame.moves.forEach((move) => {
    mark(move.from, 'send');
    mark(move.to, 'receive');
  });
  const mapHubs = hubs.map((hub, i) => {
    const row = frame.rows.find((item) => item.hubId === hub.id);
    return { ...hub, code: hub.code ?? `HUB-${String(i + 1).padStart(2, '0')}`, parkingView: true, parkingUsed: row.used, vehiclesAvailable: row.avail, open: hub.status !== 'DEACTIVATED', role: roles[hub.id] };
  });
  const flows = frame.moves.map((move) => ({ from: move.from, to: move.to, kind: 'suggested', color: '#1f9d3a' }));
  const progress = Math.round((sim.step / sim.steps) * 100);
  const nowLabel = clockLabel(config.startHour * 60 + sim.step * STEP_MIN);

  const headers = ['Normal returns', 'Burst', 'Rented out', 'Redirected out', 'Redirected in', 'Parking', 'Status'];
  const cells = (row, withPct) => (
    <>
      <td className="px-4 py-2.5">{row.base}</td>
      <td className="px-4 py-2.5">{row.burst || '–'}</td>
      <td className="px-4 py-2.5">{row.rentals}</td>
      <td className="px-4 py-2.5">{row.redirectedOut || '–'}</td>
      <td className="px-4 py-2.5">{row.redirectedIn || '–'}</td>
      <td className="px-4 py-2.5">{row.used}/{row.total}{withPct ? ` · ${Math.round((row.used / row.total) * 100)}%` : ''}</td>
      <td className={`px-4 py-2.5 ${STATUS_STYLE[row.status]}`}>{STATUS_LABEL[row.status]}{row.turnedAway ? ` · ${row.turnedAway} turned away` : ''}</td>
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link to={APP_ROUTES.WHAT_IF} className="mb-1 block w-fit text-[13px] font-medium text-so-primary">← Simulation</Link>
        <div className="flex items-center gap-3">
          <h2 className="font-display text-2xl leading-8 font-bold">Parking and charging · sudden surge</h2>
          <Button onClick={() => setGuiding(true)}>Guide</Button>
        </div>
        <p className="mt-1 text-[13px] text-so-text-muted">
          The network runs for a 2-hour window with normal returns and rentals. Press Run, then send a burst of parking requests to any hub while it runs, and watch where the overflow goes.
          {network.source === 'seed' ? ' Using the seed network (8 hubs, no live API).' : ' Using live network data.'}
        </p>
      </div>

      <Card data-guide="run" className="flex items-center gap-4 px-4 py-3">
        <Button variant="primary" className="w-24" disabled={finished} onClick={() => setRunning((value) => !value)}>{running ? 'Pause' : sim.step === 0 ? 'Run' : 'Resume'}</Button>
        <Button onClick={() => reset(hubs, config, handling)}>Reset</Button>
        <label className="flex items-center gap-2 text-[13px]">
          <span className="text-so-text-muted">Speed</span>
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="rounded-lg border border-so-border bg-white px-2 py-1">
            {SPEEDS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-1 items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-so-base">
            <div className="h-full bg-so-primary transition-all" style={{ width: `${progress}%` }} />
          </div>
          <p className="w-60 text-right text-[13px] tabular-nums">
            <span className="font-semibold">{nowLabel}</span> · {sim.step}/{sim.steps} steps · {finished ? 'finished' : running ? 'running' : 'paused'}
          </p>
        </div>
      </Card>

      <div className="grid grid-cols-[400px_minmax(0,1fr)] gap-4">
        <div className="flex flex-col gap-4">
        <Card data-guide="setup" className="p-5">
          <h3 className="font-display text-[17px] font-semibold">Hub setup</h3>
          <p className="mt-1 text-xs text-so-text-muted">Optional. Pick a hub (here or on the map) and change its numbers before pressing Run. Hubs you do not touch keep the default scenario.</p>
          {(() => {
            const hub = rawHubs.find((item) => item.id === burst.hubId);
            const used = hubs.find((item) => item.id === burst.hubId);
            const locked = sim.step > 0;
            const edited = Boolean(overrides[burst.hubId]);
            return hub ? (
              <div className="mt-3 space-y-3 text-[13px]">
                <Field label="Hub">
                  <select value={hub.id} onChange={(e) => pickHub(e.target.value)} className="w-full rounded-lg border border-so-border bg-white px-2 py-1.5">
                    {hubs.map((item) => (
                      <option key={item.id} value={item.id}>{item.name}{overrides[item.id] ? ' · edited' : ''}</option>
                    ))}
                  </select>
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <NumberField label="Parking spaces" value={hub.parkingTotal} disabled={locked} onChange={(value) => editHub(hub.id, { parkingTotal: value })} />
                  <NumberField label="Parked now" value={hub.parkingUsed} disabled={locked} onChange={(value) => editHub(hub.id, { parkingUsed: value })} />
                  <NumberField label="Vehicles available" value={hub.vehiclesAvailable} disabled={locked} onChange={(value) => editHub(hub.id, { vehiclesAvailable: value })} />
                  <NumberField label="Fleet size" value={hub.fleet} disabled={locked} onChange={(value) => editHub(hub.id, { fleet: value })} />
                </div>
                {(used.parkingTotal !== hub.parkingTotal || used.parkingUsed !== hub.parkingUsed || used.vehiclesAvailable !== hub.vehiclesAvailable || used.fleet !== hub.fleet) && (
                  <p className="rounded-lg bg-so-warning-bg px-2 py-1.5 text-xs text-so-warning">
                    Numbers do not fit together
                  </p>
                )}
                <Toggle checked={hub.status === 'DEACTIVATED'} disabled={locked} onChange={(closed) => editHub(hub.id, { status: closed ? 'DEACTIVATED' : 'ACTIVE' })} label="Hub closed (receives nothing)" />
                <div className="flex items-center justify-between text-xs text-so-text-muted">
                  <span>{locked ? 'Press Reset to edit again.' : `${used.parkingTotal - used.parkingUsed} free spaces`}</span>
                  {edited && !locked && <button type="button" className="font-medium text-so-primary" onClick={() => restoreHub(hub.id)}>Restore default</button>}
                </div>
              </div>
            ) : null;
          })()}
        </Card>
        <Card className="p-5">
          <h3 className="font-display text-[17px] font-semibold">Scenario</h3>
          <div className="mt-4 space-y-4 text-[13px]">
            <fieldset data-guide="normal" className="space-y-2">
              <legend className="mb-1 text-xs font-semibold tracking-wider text-so-text-muted uppercase">Normal running</legend>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Window starts">
                  <select value={config.startHour} onChange={(e) => changeWindow({ startHour: Number(e.target.value) })} className="w-full rounded-lg border border-so-border bg-white px-2 py-1.5">
                    {Array.from({ length: 24 }, (_, hour) => (
                      <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>
                    ))}
                  </select>
                </Field>
                <Field label="Length">
                  <select value={config.durationMin} onChange={(e) => changeWindow({ durationMin: Number(e.target.value) })} className="w-full rounded-lg border border-so-border bg-white px-2 py-1.5">
                    {DURATIONS.map((minutes) => (
                      <option key={minutes} value={minutes}>{minutes / 60} h</option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Background traffic (can change while running)">
                <div className="flex gap-1">
                  {TRAFFIC.map(([value, label]) => (
                    <Button key={value} variant={config.traffic === value ? 'primary' : 'secondary'} className="flex-1 px-2" onClick={() => changeLive({ traffic: value })}>{label}</Button>
                  ))}
                </div>
              </Field>
            </fieldset>

            <fieldset data-guide="burst" className="space-y-2">
              <legend className="mb-1 text-xs font-semibold tracking-wider text-so-text-muted uppercase">Send a burst now</legend>
              <Field label="Hit this hub">
                <select value={burst.hubId} onChange={(e) => pickHub(e.target.value)} className="w-full rounded-lg border border-so-border bg-white px-2 py-1.5">
                  {hubs.map((hub) => (
                    <option key={hub.id} value={hub.id}>{hub.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Requests in the burst">
                <div className="flex items-center gap-2">
                  <DigitsInput value={burst.size} onChange={(size) => setBurst({ ...burst, size })} className="w-20 rounded-lg border border-so-border px-2 py-1.5 tabular-nums" />
                  {SIZES.map((size) => (
                    <Button key={size} variant={burst.size === size ? 'primary' : 'secondary'} className="px-2" onClick={() => setBurst({ ...burst, size })}>{size}</Button>
                  ))}
                </div>
              </Field>
              <Field label="Arrives over">
                <select value={burst.spreadMin} onChange={(e) => setBurst({ ...burst, spreadMin: Number(e.target.value) })} className="w-full rounded-lg border border-so-border bg-white px-2 py-1.5">
                  {SPREADS.map((minutes) => (
                    <option key={minutes} value={minutes}>{minutes === 0 ? 'At once' : `${minutes} min`}</option>
                  ))}
                </select>
              </Field>
              <Button variant="danger" className="w-full" disabled={finished || burst.size < 1} onClick={() => sendBurst()}>Send {burst.size} requests to {hubName(burst.hubId)}</Button>
              {sent.length > 0 && (
                <ul className="space-y-1 text-xs text-so-text-muted">
                  {sent.map((item, i) => (
                    <li key={i}>{item.clock} · {item.size} → {hubName(item.hubId)}{item.spreadMin ? ` over ${item.spreadMin} min` : ''}</li>
                  ))}
                </ul>
              )}
            </fieldset>

            <fieldset data-guide="react" className="space-y-2">
              <legend className="mb-1 text-xs font-semibold tracking-wider text-so-text-muted uppercase">How the system reacts</legend>
              <Toggle checked={handling.redirect} onChange={(redirect) => changeHandling({ redirect })} label="Redirect overflow returns to nearby hubs" />
            </fieldset>
          </div>
        </Card>
        </div>

        <div className="flex flex-col gap-4">
          <div data-guide="stats" className="grid grid-cols-4 gap-3">
            <Stat label="Burst requests" value={summary.burst} />
            <Stat label="Redirected" value={summary.redirected} />
            <Stat label="Turned away" value={summary.turnedAway} tone={summary.turnedAway ? 'text-so-danger' : 'text-so-available'} hint={`${idleSummary.turnedAway} with no reaction`} />
            <Stat label="Highest load" value={peak ? `${peak.pct}%` : '–'} hint={peak ? `${hubName(peak.hubId)} · ${peak.clock}` : 'not started'} />
          </div>
          <Card data-guide="map" className="relative h-[360px] shrink-0 overflow-hidden">
            <NetworkMap hubs={mapHubs} flows={flows} selectedId={burst.hubId} onSelect={pickHub} />
            <div className="absolute top-4 left-4 z-[500] max-w-[330px] rounded-xl border border-so-border bg-white px-3.5 py-3 shadow-hub-card">
              <p className="text-xs font-semibold tracking-wider text-so-text-muted uppercase">{frame.clock} · {viewIndex < 0 ? 'before start' : `step ${viewIndex + 1}/${sim.steps}`}</p>
              <p className="mt-1 text-[13px] text-so-text-secondary">Green line: redirected returns.</p>
            </div>
            <div data-guide="legend" className="absolute bottom-8 left-4 z-[500] space-y-1 rounded-xl border border-so-border bg-white px-3.5 py-3 text-xs shadow-hub-card">
              {[
                ['#d93025', 'Sending'],
                ['#1f9d3a', 'Receiving'],
              ].map(([color, text]) => (
                <p key={color} className="flex items-center gap-2">
                  <span className="size-3 rounded-full border-2" style={{ borderColor: color, background: `${color}33` }} />
                  {text}
                </p>
              ))}
            </div>
          </Card>
          <Card data-guide="table" className="overflow-hidden">
            <div className="border-b border-so-border px-4 py-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-[17px] font-semibold">Network at {frame.clock}</h3>
                  <p className="mt-1 text-xs text-so-text-muted">Counts are for one {STEP_MIN}-minute step. Pause to drag the slider back through the window.</p>
                </div>
                <input type="range" min="0" max={Math.max(0, latest)} value={Math.max(0, viewIndex)} disabled={running || latest < 0} onChange={(e) => setPickedStep(Number(e.target.value))} data-guide="slider" className="w-72" aria-label="Time in the window" />
              </div>
            </div>
            <div className="overflow-auto">
              <table className="w-full text-left text-xs whitespace-nowrap tabular-nums">
                <thead className="bg-so-base text-xs text-so-text-muted">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Hub</th>
                    {headers.map((title) => (
                      <th key={title} className="px-3 py-1.5 font-medium">{title}</th>
                    ))}
                    <th className="px-3 py-1.5 font-medium" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-so-border">
                  {frame.rows.map((row) => (
                    <tr key={row.hubId} className={row.burst ? 'bg-so-warning-bg' : row.hubId === burst.hubId ? 'bg-so-base/60' : ''}>
                      <td className="px-3 py-1.5 font-medium">{hubName(row.hubId)}</td>
                      {cells(row, true)}
                      <td className="px-3 py-1.5">
                        <Button variant="secondary" className="h-7" disabled={finished || burst.size < 1} onClick={() => { pickHub(row.hubId); sendBurst(row.hubId); }}>Send {burst.size}</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>



      {frame.moves.length > 0 && (
        <Card className="p-4">
          <h3 className="font-display text-[17px] font-semibold">What the system did at {frame.clock}</h3>
          <div className="mt-2 grid grid-cols-2 gap-2 text-[13px]">
            {frame.moves.map((move, i) => (
              <p key={i} className="rounded-lg border border-so-border bg-so-base px-3 py-2">
                <span className="font-medium">{move.type === 'redirect' ? 'Redirect' : 'Move out'} · {move.count}</span> {hubName(move.from)} → {hubName(move.to)} <span className="text-so-text-muted">({move.distanceKm.toFixed(1)} km)</span>
              </p>
            ))}
          </div>
        </Card>
      )}
      {guiding && <GuideTour steps={GUIDE} onClose={() => setGuiding(false)} />}
    </div>
  );
}

function DigitsInput({ value, onChange, className, disabled = false }) {
  const [draft, setDraft] = useState(null);
  return (
    <input
      type="text"
      inputMode="numeric"
      disabled={disabled}
      value={draft ?? String(value)}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
        setDraft(digits);
        onChange(digits === '' ? 0 : Number(digits));
      }}
      onBlur={() => setDraft(null)}
      className={className}
    />
  );
}

function NumberField({ label, value, onChange, disabled }) {
  return (
    <Field label={label}>
      <DigitsInput disabled={disabled} value={value} onChange={onChange} className="w-full rounded-lg border border-so-border px-2 py-1.5 tabular-nums disabled:bg-so-base" />
    </Field>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1 block font-medium">{label}</span>
      {children}
    </label>
  );
}

function Toggle({ checked, onChange, label, disabled = false }) {
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[#057a0e]" />
      <span>{label}</span>
    </label>
  );
}

function Stat({ label, value, tone = '', hint }) {
  return (
    <div className="rounded-so-lg border border-so-border bg-white px-3 py-3">
      <p className={`text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
      <p className="text-xs text-so-text-muted">{label}</p>
      {hint && <p className="mt-0.5 text-xs text-so-text-muted">{hint}</p>}
    </div>
  );
}
