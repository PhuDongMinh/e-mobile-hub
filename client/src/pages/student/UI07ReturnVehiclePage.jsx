import { useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Card, CardTitle, NoteCard, PageBody, PageHeading } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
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
  const [check, setCheck] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [busy, setBusy] = useState(false);
  const [informed, setInformed] = useState(false);

  useEffect(() => {
    fetchActiveTrip()
      .then((active) => setTrip(active))
      .finally(() => setTripResolved(true));
  }, []);

  const tripId = trip?.tripId ?? trip?.id ?? null;
  // Chỉ được trả xe tại hub đích của chuyến; không cho chọn hub khác
  const hubId = trip?.destinationHub?.id ?? null;

  const run = useCallback(async () => {
    if (!tripId) return;
    setStatus('loading');
    setInformed(false);
    try {
      const result = await checkReturn(tripId, hubId);
      setCheck(result);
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
  const positionMissing = ready && !check?.positionAvailable;
  const zoneFail = ready && check?.positionAvailable && !check?.withinZone;
  const hubFull = ready && check?.withinZone && !check?.parkingAvailable;
  const notLocked = ready && check?.withinZone && check?.parkingAvailable && !check?.locked;
  const canReturn = ready && check?.ready;

  const confirm = async () => {
    setBusy(true);
    try {
      // CHANGED: Use real battery telemetry from realtime service (removed manual simulate return SoC input)
      const record = await confirmReturn(tripId, {
        returnHubId: check.hub.id,
        parkingSlot: check.slot,
        parkingSpaceId: check.parkingSpaceId,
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
        : positionMissing
          ? 'Vehicle position unavailable'
          : zoneFail
            ? 'Outside the approved return zone'
            : hubFull
              ? `${check.hub.name} · No parking spaces available`
              : notLocked
                ? 'Vehicle is not locked'
                : `${check.hub.name} · Parking slot ${check.slot}`;
  const zoneValue = positionMissing
    ? 'Position unavailable'
    : check?.distanceToHubM != null
      ? `${Math.round(check.distanceToHubM)} m away`
      : 'Not detected';

  const value = (ok, okText, failText) => (ready ? (ok ? okText : failText) : 'Not checked');
  const rowState = (ok) => (ready ? (ok ? 'ok' : 'fail') : 'unknown');

  return (
    <>
      <StudentTopBar title="Return vehicle" onBack={() => navigate('/student/trip')} />
      <PageBody>
        <PageHeading title={`Return ${label}`} subtitle={subtitle} />
        {status === 'error' && <Toast>Couldn’t check return conditions</Toast>}

        {/* CHANGED: Removed manual Simulate return battery % block since realtime service provides live SoC */}
        <div className="flex flex-col gap-2 rounded-[20px] bg-hub-map p-4">
          <p className="text-[15px] font-medium text-hub-ink">{label}</p>
          <p className="text-xs text-hub-ink-muted">
            {tripBattery(trip, now)}% battery{ready ? (check?.locked ? ' · Locked' : ' · Unlocked') : ''}
          </p>
        </div>

        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium text-hub-ink-muted">RETURN HUB</p>
          <p className="text-sm font-medium text-hub-ink">
            {trip.destinationHub?.name ?? check?.hub?.name ?? 'Destination hub'}
          </p>
        </div>

        <Card className="!gap-1">
          <CardTitle className="pb-1">Return checks</CardTitle>
          <CheckRow
            state={rowState(check?.withinZone)}
            label="Within return zone"
            value={value(check?.withinZone, check?.hub?.name, zoneValue)}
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
        ) : positionMissing ? (
          <>
            <NoteCard tone="danger" title="Vehicle position unavailable">
              {informed
                ? 'The hub operator has been informed. Your trip remains active.'
                : 'We have not received the vehicle’s location for this trip, so the return cannot be verified. Inform the hub operator for help.'}
            </NoteCard>
            <Button className="!h-10" loading={busy} disabled={informed} onClick={inform}>
              {informed ? 'Hub operator informed' : 'Inform the hub operator'}
            </Button>
            <Button variant="secondary" className="!h-10" onClick={run}>
              Check again
            </Button>
          </>
        ) : zoneFail ? (
          <>
            <NoteCard tone="danger" title="Return condition not met">
              {`Move the vehicle to within ${check.zoneRadiusM ?? 200} m of ${check.hub.name}, then check again.`}
            </NoteCard>
            <Button className="!h-10" onClick={run}>
              Check again
            </Button>
          </>
        ) : hubFull ? (
          <>
            <NoteCard tone="warning" title="Hub is full">
              {informed
                ? 'The hub operator has been informed. Check again in a few minutes.'
                : 'Inform the hub operator so a parking space can be freed.'}
            </NoteCard>
            <Button className="!h-10" loading={busy} disabled={informed} onClick={inform}>
              {informed ? 'Hub operator informed' : 'Inform the hub operator'}
            </Button>
            <Button variant="secondary" className="!h-10" onClick={run}>
              Check again
            </Button>
          </>
        ) : notLocked ? (
          <>
            <NoteCard tone="warning" title="Vehicle not locked">
              Lock the vehicle at the hub, then check again.
            </NoteCard>
            <Button className="!h-10" onClick={run}>
              Check again
            </Button>
          </>
        ) : canReturn ? (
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
