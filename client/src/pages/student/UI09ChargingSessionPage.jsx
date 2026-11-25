import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card, CardTitle, ConfirmDialog, CountdownCard, InfoRow, NoteCard, PageBody } from '../../components/student/Blocks.jsx';
import SchedulePopup from '../../components/student/SchedulePopup.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import Toast from '../../components/ui/Toast.jsx';
import {
  PORT_HOLD,
  canPlugInCharging,
  cancelSession,
  checkChargingAvailability,
  effectiveChargingStatus,
  fetchSessionDetail,
  plugInSession,
  rescheduleSession,
  stopSession,
} from '../../services/chargingService.js';
import { useNow } from '../../services/studentStore.js';
import { MINUTE, dayName, fmtCountdown, fmtDuration, fmtTime, fmtWindow } from '../../utils/time.js';

const BADGES = {
  CONFIRMED: ['available', 'Confirmed'],
  CHARGING: ['charging', 'Charging'],
  COMPLETED: ['available', 'Completed'],
  EXPIRED: ['unavailable', 'Expired'],
  CANCELLED: ['neutral', 'Cancelled'],
};

const at = (ts, now) => (ts ? `${dayName(ts, now)} · ${fmtTime(ts)}` : '—');

// UI-09 — Charging Session Detail (PostgreSQL: Plug-in, Stop, Reschedule, Cancel, Expired & Paired Parking).
export default function UI09ChargingSessionPage() {
  const navigate = useNavigate();
  const { id } = useParams();
  const now = useNow(1000);
  const [session, setSession] = useState(null);
  const [loadState, setLoadState] = useState('loading'); // loading | ready | notfound | error
  const [dialog, setDialog] = useState(null); // cancel | stop | schedule
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const loadDetail = useCallback(async () => {
    setError(null);
    try {
      const detail = await fetchSessionDetail(id);
      setSession(detail);
      setLoadState('ready');
    } catch (err) {
      if (err?.status === 404) setLoadState('notfound');
      else setLoadState('error');
    }
  }, [id]);

  useEffect(() => {
    setLoadState('loading');
    loadDetail();
  }, [loadDetail]);

  // CHANGED: Re-sync session detail even on API error so UI never stays stuck on stale status
  const act = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await loadDetail();
      setDialog(null);
    } catch (err) {
      const msg = err?.message || 'Action failed. Please try again.';
      await loadDetail().catch(() => {});
      setError(msg);
      setDialog(null);
    } finally {
      setBusy(false);
    }
  };

  if (loadState === 'loading') {
    return (
      <>
        <StudentTopBar title="Charging session" onBack={() => navigate('/student/reservations?tab=charging')} />
        <PageBody>
          <p className="text-sm text-hub-ink-muted">Loading charging session…</p>
        </PageBody>
      </>
    );
  }

  if (loadState === 'notfound') {
    return (
      <>
        <StudentTopBar title="Charging session" onBack={() => navigate('/student/reservations?tab=charging')} />
        <PageBody>
          <NoteCard tone="warning" title="Session not found">
            No charging reservation matched {id}.
          </NoteCard>
          <Button className="!h-10" onClick={() => navigate('/student/reservations?tab=charging')}>
            Back to reservations
          </Button>
        </PageBody>
      </>
    );
  }

  if (loadState === 'error' || !session) {
    return (
      <>
        <StudentTopBar title="Charging session" onBack={() => navigate('/student/reservations?tab=charging')} />
        <PageBody>
          <Toast>Couldn’t load charging session</Toast>
          <Button className="!h-10" onClick={loadDetail}>
            Try again
          </Button>
        </PageBody>
      </>
    );
  }

  const status = effectiveChargingStatus(session, now);
  const back = () => navigate('/student/reservations?tab=charging');
  const holdUntil = session.holdUntil ?? session.start + PORT_HOLD;
  const plugInReady = canPlugInCharging(session, now);
  const isDirectParking = session.origin === 'DIRECT_PARKING';

  let countdownCard = null;
  if (status === 'CONFIRMED') {
    const beforeStart = now < session.start - MINUTE;
    countdownCard = (
      <CountdownCard
        tone={beforeStart ? 'neutral' : 'success'}
        title={beforeStart ? 'Charger confirmed' : `Plug in before ${fmtTime(holdUntil)}`}
        subtitle={
          beforeStart
            ? `Plug-in opens ${dayName(session.start, now).toLowerCase()} at ${fmtTime(session.start)}.`
            : 'Port is held for 15 minutes after start time.'
        }
        label={beforeStart ? 'STARTS IN' : 'HOLD LEFT'}
        value={fmtCountdown(beforeStart ? session.start - now : holdUntil - now)}
      />
    );
  } else if (status === 'CHARGING') {
    const elapsedMins = session.startedAt ? Math.max(1, Math.floor((now - session.startedAt) / MINUTE)) : 1;
    countdownCard = (
      <CountdownCard
        tone="success"
        title="Charging in progress"
        subtitle={`Started ${fmtTime(session.startedAt)} · ends by ${fmtTime(session.end)}.`}
        label="ELAPSED"
        value={fmtDuration(elapsedMins)}
        valueTone="text-hub-primary-deep"
      />
    );
  } else if (status === 'EXPIRED') {
    countdownCard = (
      <CountdownCard
        tone="danger"
        title="Charging hold expired"
        subtitle={`Released at ${fmtTime(holdUntil)} because the charger was not plugged in.`}
        label="EXPIRED"
        value="00:00"
      />
    );
  }

  const scheduleRows = [
    ['Window', fmtWindow(session.start, session.end, now)],
    ...(status === 'CONFIRMED' ? [['Plug in by', fmtTime(holdUntil)]] : []),
    ...(session.startedAt ? [['Started', at(session.startedAt, now)]] : []),
    ...(session.endedAt ? [['Finished', at(session.endedAt, now)]] : []),
    ...(status === 'COMPLETED' && session.startedAt && session.endedAt
      ? [['Duration', fmtDuration((session.endedAt - session.startedAt) / MINUTE)]]
      : []),
    ...(status === 'COMPLETED' && session.totalEnergyKwh != null
      ? [['Energy delivered', `${Number(session.totalEnergyKwh).toFixed(2)} kWh`]]
      : []),
    ['Bay', session.slotNumber ?? '—'],
    ['Vehicle', session.vehicleLabel || 'Your EV'],
    ['Session ID', session.id],
  ];

  const badge = BADGES[status] ?? ['neutral', status];

  return (
    <>
      <StudentTopBar title="Charging session" onBack={back} />
      <PageBody>
        {error && <Toast>{error}</Toast>}

        {countdownCard}

        <section
          className={`flex flex-col gap-2 rounded-[20px] border bg-hub-map p-4 ${
            status === 'EXPIRED' ? 'border-hub-unavailable' : 'border-hub-border'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">
              Charger {session.chargerCode}
            </h2>
            <StatusBadge tone={badge[0]}>{badge[1]}</StatusBadge>
          </div>
          <p className="text-[13px] text-hub-ink-muted">
            {session.hubName}
            {session.port ? ` · Port ${session.port}` : ''}
            {session.slotNumber ? ` · Space ${session.slotNumber}` : ''}
          </p>
        </section>

        <Card className="!gap-3">
          <CardTitle>{status === 'CANCELLED' || status === 'EXPIRED' ? 'Request details' : 'Charging schedule'}</CardTitle>
          {scheduleRows.map(([label, value]) => (
            <InfoRow key={label} label={label}>
              {value}
            </InfoRow>
          ))}
        </Card>

        {session.parkingBookingCode && (
          <NoteCard
            tone="neutral"
            title={
              isDirectParking
                ? `Paired parking (${session.parkingBookingCode})`
                : `Companion bay (${session.parkingBookingCode})`
            }
          >
            <div className="flex flex-col gap-2">
              <span>
                {isDirectParking
                  ? status === 'COMPLETED'
                    ? 'Your parking reservation remains active until you end parking.'
                    : `Bundled from parking booking ${session.parkingBookingCode} (${session.slotNumber}).`
                  : status === 'COMPLETED' || status === 'CANCELLED' || status === 'EXPIRED'
                    ? `Companion bay ${session.slotNumber ?? ''} has been released.`
                    : `Includes EV parking bay ${session.slotNumber ?? ''} for this charging window.`}
              </span>
              {isDirectParking && (
                <button
                  type="button"
                  className="w-fit cursor-pointer font-medium text-hub-primary-deep underline"
                  onClick={() => navigate(`/student/parking/${session.parkingBookingCode}`)}
                >
                  Open parking booking
                </button>
              )}
            </div>
          </NoteCard>
        )}

        {session.noteCard && (
          <NoteCard tone={session.noteCard.tone} title={session.noteCard.title}>
            {session.noteCard.description}
          </NoteCard>
        )}

        {status === 'CONFIRMED' && (
          <>
            <Button
              className="!h-10"
              disabled={!plugInReady}
              loading={busy}
              onClick={() => act(() => plugInSession(session.id))}
            >
              {plugInReady ? 'Plug in now' : `Plug-in opens at ${fmtTime(session.start)}`}
            </Button>
            <Button variant="secondary" className="!h-10" onClick={() => setDialog('schedule')}>
              Change time
            </Button>
            <Button variant="destructive" className="!h-10" onClick={() => setDialog('cancel')}>
              Cancel request
            </Button>
          </>
        )}

        {status === 'CHARGING' && (
          <Button variant="destructive" className="!h-10" loading={busy} onClick={() => setDialog('stop')}>
            Stop charging
          </Button>
        )}

        {status === 'EXPIRED' && (
          <Button className="!h-10" onClick={() => navigate(`/student/charging?hubId=${session.hubId}`)}>
            Request charging again
          </Button>
        )}

        {(status === 'COMPLETED' || status === 'CANCELLED') && (
          <Button className="!h-10" onClick={back}>
            Done
          </Button>
        )}
      </PageBody>

      <ConfirmDialog
        open={dialog === 'cancel'}
        title="Cancel charging request?"
        body={
          isDirectParking
            ? 'Your charger reservation will be released while keeping your parking booking.'
            : 'Charger and companion parking bay will both be released.'
        }
        cancelLabel="Keep request"
        confirmLabel="Cancel request"
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => act(() => cancelSession(session.id))}
      />

      <ConfirmDialog
        open={dialog === 'stop'}
        title="Stop charging?"
        body={
          isDirectParking
            ? 'Your charging session will finish and your parking bay remains active until checkout.'
            : 'Charging stops now and your companion EV bay will be released automatically.'
        }
        cancelLabel="Keep charging"
        confirmLabel="Stop charging"
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => act(() => stopSession(session.id))}
      />

      <SchedulePopup
        open={dialog === 'schedule'}
        title="Change charging time"
        hubName={session.hubName}
        initial={{ start: session.start, end: session.end }}
        checkAsync={async (start, end, { signal }) => {
          if (
            isDirectParking &&
            session.parkingStart &&
            session.parkingEnd &&
            (start < session.parkingStart || end > session.parkingEnd)
          ) {
            return {
              ok: false,
              message: `Must stay inside linked parking window (${fmtTime(session.parkingStart)}–${fmtTime(session.parkingEnd)}).`,
            };
          }
          const res = await checkChargingAvailability(
            {
              hubId: session.hubId,
              chargerId: session.chargerId,
              start,
              end,
              excludeBookingCode: session.id,
            },
            { signal }
          );
          return { ok: Boolean(res?.isAvailable), message: res?.message };
        }}
        onCancel={() => setDialog(null)}
        onConfirm={(start, end) => act(() => rescheduleSession(session.id, { start, end }))}
      />
    </>
  );
}
