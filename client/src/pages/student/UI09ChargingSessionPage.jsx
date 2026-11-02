import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Card, CardTitle, ConfirmDialog, InfoRow, NoteCard, PageBody } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import BatteryIndicator from '../../components/ui/BatteryIndicator.jsx';
import Button from '../../components/ui/Button.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { cancelSession, getSession, sessionState, stopSession } from '../../services/chargingService.js';
import { useNow, useStoreVersion } from '../../services/studentStore.js';
import { dayName, fmtTime } from '../../utils/time.js';

const BADGES = {
  QUEUED: ['queued', 'Queued'],
  CONFIRMED: ['available', 'Confirmed'],
  CHARGING: ['charging', 'Charging'],
  COMPLETED: ['available', 'Completed'],
  REJECTED: ['unavailable', 'Rejected'],
  CANCELLED: ['neutral', 'Cancelled'],
};

const at = (ts, now) => `${dayName(ts, now)} · ${fmtTime(ts)}`;

// 25 — Charging Session (Confirmed · In Progress (A2) · E1–E3 Rejected · Cancel Confirmation (A1)), plus Queued / Completed.
export default function UI09ChargingSessionPage() {
  const navigate = useNavigate();
  const { id } = useParams();
  const now = useNow(1000);
  useStoreVersion();
  const [dialog, setDialog] = useState(null); // cancel | stop
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const session = getSession(id);
  if (!session) return <Navigate to="/student/reservations?tab=charging" replace />;
  const state = sessionState(session, now);
  const { status } = state;
  const rejected = status === 'REJECTED';

  const act = async (fn, after) => {
    setBusy(true);
    setError(false);
    try {
      await fn();
      after?.();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

  const subtitle = rejected
    ? `${session.hubName} · Charger ${session.chargerCode}`
    : status === 'QUEUED'
      ? `${session.hubName} · Queue request`
      : `${session.hubName} · Port ${session.port}`;

  const schedule = {
    CONFIRMED: [
      ['Assigned', at(state.assignedAt, now)],
      ['Leave by', session.leaveBy],
    ],
    QUEUED: [
      ['Queue position', `${state.position}`],
      ['Estimated start', fmtTime(state.estimatedStart)],
    ],
    CHARGING: [
      ['Started', at(state.startedAt, now)],
      ['Time remaining', `${state.remainingMinutes} min`],
    ],
    COMPLETED: [
      ['Started', at(state.startedAt, now)],
      ['Finished', fmtTime(state.endedAt)],
    ],
    REJECTED: [
      ['Requested', at(session.createdAt, now)],
      ['Reason', session.rejectReason],
    ],
    CANCELLED: [
      ['Requested', at(session.createdAt, now)],
      ['Cancelled', fmtTime(session.cancelledAt)],
    ],
  }[status];

  const note = {
    CONFIRMED: ['success', 'Plug in within 10 min', `Port ${session.port} is held for you until ${fmtTime(state.holdUntil)}, then it goes to the next vehicle in the queue.`],
    QUEUED: ['neutral', 'You’re in the queue', 'We’ll notify you when a charging port becomes available.'],
    CHARGING: ['neutral', 'Charging in progress', 'Keep the vehicle connected until the session is complete.'],
    COMPLETED: ['success', 'Charging complete', 'Unplug the vehicle so the port is free for the next student.'],
    REJECTED: ['danger', 'Request rejected', 'Choose a nearby hub with a compatible charging port.'],
    CANCELLED: ['neutral', 'Request cancelled', 'You can request charging again while your vehicle is at the hub.'],
  }[status];

  const toHub = () => navigate(`/student/hub/${session.hubId}?tab=charging`);
  const back = () => navigate('/student/reservations?tab=charging');
  const firstAlt = session.alternatives?.[0];

  return (
    <>
      <StudentTopBar title="Charging session" onBack={back} />
      <PageBody>
        {error && <Toast>Connection error. Try again when you’re online.</Toast>}

        <section className={`flex flex-col gap-3 rounded-[20px] border bg-hub-map p-4 ${rejected ? 'border-hub-unavailable' : 'border-hub-border'}`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">
              {rejected ? 'Charging request' : `Charger ${session.chargerCode}`}
            </h2>
            <StatusBadge tone={BADGES[status][0]}>{BADGES[status][1]}</StatusBadge>
          </div>
          <p className="text-[13px] text-hub-ink-muted">{subtitle}</p>
        </section>

        <Card className="!gap-4">
          <CardTitle>{rejected || status === 'CANCELLED' ? 'Request details' : 'Charging schedule'}</CardTitle>
          {schedule.map(([label, value]) => (
            <InfoRow key={label} label={label}>
              {value}
            </InfoRow>
          ))}
          <InfoRow label="Vehicle">{session.vehicleLabel}</InfoRow>
        </Card>

        {!rejected && status !== 'CANCELLED' && (
          <Card>
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-hub-ink">Current battery</span>
              <BatteryIndicator level={state.battery} />
            </div>
            <p className="text-xs text-hub-ink-muted">
              {status === 'CHARGING'
                ? `Updating in real time · Target ${session.target}%`
                : status === 'COMPLETED'
                  ? `Charged from ${session.batteryStart}% to ${state.battery}%`
                  : `Estimated target: ${session.target}%`}
            </p>
          </Card>
        )}

        {rejected && (
          <Card className="!gap-2">
            <CardTitle>Nearby alternatives</CardTitle>
            {session.alternatives.length ? (
              session.alternatives.map((a) => (
                <button
                  key={a.hubId}
                  type="button"
                  onClick={() => navigate(`/student/charging?hubId=${a.hubId}`)}
                  className="flex cursor-pointer items-center justify-between rounded-xl py-2 text-left active:bg-hub-divider"
                >
                  <span className="text-[13px] font-medium text-hub-ink">{a.hubName}</span>
                  <span className="text-xs text-hub-ink-muted">{a.details}</span>
                </button>
              ))
            ) : (
              <p className="text-xs text-hub-ink-muted">No nearby hub has a free port right now.</p>
            )}
          </Card>
        )}

        <NoteCard tone={note[0]} title={note[1]}>
          {note[2]}
        </NoteCard>

        {status === 'CONFIRMED' && (
          <>
            <Button className="!h-10" onClick={toHub}>
              View hub details
            </Button>
            <Button variant="destructive" className="!h-10" onClick={() => setDialog('cancel')}>
              Cancel request
            </Button>
          </>
        )}
        {status === 'QUEUED' && (
          <>
            <Button className="!h-10" onClick={toHub}>
              View hub details
            </Button>
            <Button variant="destructive" className="!h-10" onClick={() => setDialog('cancel')}>
              Leave queue
            </Button>
          </>
        )}
        {status === 'CHARGING' && (
          <Button variant="destructive" className="!h-10" onClick={() => setDialog('stop')}>
            Stop charging
          </Button>
        )}
        {rejected && (
          <>
            <Button className="!h-10" onClick={() => (firstAlt ? navigate(`/student/charging?hubId=${firstAlt.hubId}`) : navigate('/student/search'))}>
              Choose nearby hub
            </Button>
            <Button variant="destructive" className="!h-10" loading={busy} onClick={() => act(() => cancelSession(session.id), back)}>
              Cancel request
            </Button>
          </>
        )}
        {(status === 'COMPLETED' || status === 'CANCELLED') && (
          <Button className="!h-10" onClick={back}>
            Done
          </Button>
        )}
      </PageBody>

      <ConfirmDialog
        open={dialog === 'cancel'}
        title={status === 'QUEUED' ? 'Leave the queue?' : 'Cancel charging request?'}
        body={
          status === 'QUEUED'
            ? 'You lose your place in the queue. You can request charging again while your vehicle is at the hub.'
            : `Port ${session.port} goes to the next vehicle in the queue. You can request charging again while your vehicle is at the hub.`
        }
        cancelLabel="Keep request"
        confirmLabel={status === 'QUEUED' ? 'Leave queue' : 'Cancel request'}
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => act(() => cancelSession(session.id))}
      />
      <ConfirmDialog
        open={dialog === 'stop'}
        title="Stop charging?"
        body={`Charging stops at ${state.battery}%. The port goes to the next vehicle in the queue.`}
        cancelLabel="Keep charging"
        confirmLabel="Stop charging"
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => act(() => stopSession(session.id))}
      />
    </>
  );
}
