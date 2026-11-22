import { useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Card, CardTitle, NoteCard, PageBody, PageHeading } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import SelectField from '../../components/ui/SelectField.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { useNow } from '../../services/studentStore.js';
import {
  checkReturn,
  confirmReturn,
  fetchActiveTrip,
  getActiveTrip,
  informHubOperator,
  tripBattery,
  vehicleLabel,
} from '../../services/tripService.js';

const MARKS = {
  ok: { sign: '✓', className: 'bg-hub-available text-hub-surface', value: 'text-hub-primary-deep' },
  fail: { sign: '!', className: 'bg-hub-reserved text-hub-surface', value: 'text-hub-reserved' },
  unknown: { sign: '–', className: 'bg-hub-border text-hub-ink-muted', value: 'text-hub-ink-muted' },
};

function CheckRow({ state, label, value }) {
  const m = MARKS[state];
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className={`flex size-[18px] shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${m.className}`}>
          {m.sign}
        </span>
        <span className="text-[13px] text-hub-ink">{label}</span>
      </div>
      <span className={`text-right text-xs font-medium ${m.value}`}>{value}</span>
    </div>
  );
}

export default function UI07ReturnVehiclePage() {
  const navigate = useNavigate();
  const now = useNow(30 * 1000);
  const [trip, setTrip] = useState(getActiveTrip);
  const [tripResolved, setTripResolved] = useState(() => Boolean(getActiveTrip()));
  const [hubId, setHubId] = useState(() => {
    const active = getActiveTrip();
    return active?.destinationHub?.id ?? active?.pickupHub?.id ?? null;
  });
  const [check, setCheck] = useState(null);
  const [hubs, setHubs] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [busy, setBusy] = useState(false);
  const [informed, setInformed] = useState(false);
  const [simulatedBattery, setSimulatedBattery] = useState('');

  useEffect(() => {
    fetchActiveTrip()
      .then((active) => {
        setTrip(active);
        if (active) {
          setHubId((prev) => prev || active.destinationHub?.id || active.pickupHub?.id || null);
        }
      })
      .finally(() => setTripResolved(true));
  }, []);

  const tripId = trip?.tripId ?? trip?.id ?? null;

  const run = useCallback(async () => {
    if (!tripId) return;
    setStatus('loading');
    setInformed(false);
    try {
      const result = await checkReturn(tripId, hubId);
      setCheck(result);
      setHubs(result.hubs ?? []);
      if (!hubId && result.hub?.id) setHubId(result.hub.id);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [tripId, hubId]);

  useEffect(() => {
    if (tripId) run();
  }, [tripId, run]);

  if (!tripResolved) {
    return (
      <>
        <StudentTopBar title="Return vehicle" onBack={() => navigate('/student/trip')} />
        <PageBody>
          <p className="text-sm text-hub-ink-muted">Loading active trip…</p>
        </PageBody>
      </>
    );
  }

  if (!trip) return <Navigate to="/student/trip" replace />;

  const label = vehicleLabel(trip.vehicle);
  const ready = status === 'ready';
  const zoneFail = ready && !check?.withinZone;
  const hubFull = ready && check?.withinZone && !check?.parkingAvailable;

  const confirm = async () => {
    setBusy(true);
    try {
      const record = await confirmReturn(tripId, {
        returnHubId: check.hub.id,
        parkingSlot: check.slot,
        parkingSpaceId: check.parkingSpaceId,
        endBatterySoc: simulatedBattery !== '' ? Number(simulatedBattery) : undefined,
      });
      navigate(`/student/trip/${record.tripId ?? record.id}/summary`, { replace: true, state: { trip: record } });
    } catch {
      setStatus('error');
    } finally {
      setBusy(false);
    }
  };

  const inform = async () => {
    setBusy(true);
    try {
      await informHubOperator(tripId, check.hub.id);
      setInformed(true);
    } catch {
      setStatus('error');
    } finally {
      setBusy(false);
    }
  };

  const subtitle =
    status === 'loading'
      ? 'Checking return conditions…'
      : status === 'error'
        ? 'Unable to verify return conditions'
        : zoneFail
          ? 'Outside the approved return zone'
          : hubFull
            ? `${check.hub.name} · No parking spaces available`
            : `${check.hub.name} · Parking slot ${check.slot}`;

  const value = (ok, okText, failText) => (ready ? (ok ? okText : failText) : 'Not checked');
  const rowState = (ok) => (ready ? (ok ? 'ok' : 'fail') : 'unknown');

  return (
    <>
      <StudentTopBar title="Return vehicle" onBack={() => navigate('/student/trip')} />
      <PageBody>
        <PageHeading title={`Return ${label}`} subtitle={subtitle} />
        {status === 'error' && <Toast>Couldn’t check return conditions</Toast>}

        <div className="flex flex-col gap-2 rounded-[20px] bg-hub-map p-4">
          <p className="text-[15px] font-medium text-hub-ink">{label}</p>
          <p className="text-xs text-hub-ink-muted">{tripBattery(trip, now)}% battery · Locked</p>
          {/* CHANGED: clarify demo label & widen input so Auto (100%) is never clipped */}
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-hub-border/70 pt-2">
            <label htmlFor="return-sim-soc" className="text-[11px] font-medium text-hub-ink-muted">
              Demo · Simulate return battery % (optional)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="return-sim-soc"
                type="number"
                min={4}
                max={100}
                value={simulatedBattery}
                onChange={(e) => setSimulatedBattery(e.target.value)}
                placeholder={`Auto (${tripBattery(trip, now)}%)`}
                className="h-7 w-28 rounded-lg border border-hub-border bg-hub-surface px-2 text-xs text-hub-ink outline-none focus:border-hub-primary-deep"
              />
              <button
                type="button"
                onClick={() => setSimulatedBattery('22')}
                className="cursor-pointer rounded-lg border border-hub-border bg-hub-surface px-2 py-1 text-[11px] font-medium text-hub-ink hover:bg-hub-border/30"
              >
                Low (22%)
              </button>
              {simulatedBattery !== '' && (
                <button
                  type="button"
                  onClick={() => setSimulatedBattery('')}
                  className="cursor-pointer px-1 text-[11px] text-hub-ink-muted"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>

        {hubs.length > 0 && (
          <SelectField
            label="RETURN HUB"
            value={hubId ?? ''}
            onChange={(e) => setHubId(e.target.value)}
            options={hubs.map((h) => ({ value: h.id, label: h.name }))}
          />
        )}

        <Card className="!gap-1">
          <CardTitle className="pb-1">Return checks</CardTitle>
          <CheckRow
            state={rowState(check?.withinZone)}
            label="Within return zone"
            value={value(check?.withinZone, check?.hub?.name, 'Not detected')}
          />
          <CheckRow
            state={rowState(check?.parkingAvailable)}
            label="Parking space available"
            value={value(check?.parkingAvailable, `${check?.slot} ready`, 'Hub full')}
          />
          <CheckRow
            state={rowState(check?.locked)}
            label="Vehicle locked"
            value={value(check?.locked, 'Confirmed', 'Not locked')}
          />
        </Card>

        {status === 'error' ? (
          <>
            <NoteCard title="Trip remains active">Your ride is safe. Retry when the connection is restored.</NoteCard>
            <Button className="!h-10" onClick={run}>
              Try again
            </Button>
          </>
        ) : zoneFail ? (
          <>
            <NoteCard tone="danger" title="Return condition not met">
              Move the vehicle inside an approved return zone, then check again.
            </NoteCard>
            <Button className="!h-10" onClick={run}>
              Check again
            </Button>
            <Button variant="secondary" className="!h-10" onClick={() => navigate('/student/search')}>
              View eligible hubs
            </Button>
          </>
        ) : hubFull ? (
          <>
            <NoteCard tone="warning" title="Hub is full">
              {informed
                ? 'The hub operator has been informed. Check again in a few minutes, or choose another return hub above.'
                : 'Choose a nearby hub with an available parking space.'}
            </NoteCard>
            <Button className="!h-10" loading={busy} disabled={informed} onClick={inform}>
              {informed ? 'Hub operator informed' : 'Inform the hub operator'}
            </Button>
            <Button variant="secondary" className="!h-10" onClick={run}>
              Check again
            </Button>
          </>
        ) : ready ? (
          <>
            <NoteCard tone="success" title="Ready to return">
              All return conditions are satisfied.
            </NoteCard>
            <Button className="!h-10" loading={busy} onClick={confirm}>
              Confirm return
            </Button>
          </>
        ) : null}
      </PageBody>
    </>
  );
}
