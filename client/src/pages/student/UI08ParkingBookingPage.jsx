import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ConfirmDialog,
  CountdownCard,
  InfoRow,
  NoteCard,
  PageBody,
  ResourceSummary,
  StepList,
} from '../../components/student/Blocks.jsx';
import SchedulePopup from '../../components/student/SchedulePopup.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import BottomSheet, { Modal } from '../../components/ui/BottomSheet.jsx';
import Button from '../../components/ui/Button.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import TextField from '../../components/ui/TextField.jsx';
import Toast from '../../components/ui/Toast.jsx';
import {
  ARRIVE_GRACE,
  END_GRACE,
  FREE_CANCEL_BEFORE,
  MIN_WINDOW,
  bookingStatus,
  canCheckIn,
  cancelBooking,
  changeBookingTime,
  checkInBooking,
  checkParkingAvailability,
  endParking,
  extendBooking,
  fetchBookingDetail,
  fetchExtendOptions,
  freeCancellation,
} from '../../services/parkingService.js';
import { useNow } from '../../services/studentStore.js';
// ADDED: Compare booking status against server-synced simulation clock
import { simNowMs } from '../../services/clockService.js';
import { DAY, dayName, fmtCountdown, fmtTime, fmtWindow, setVnClock } from '../../utils/time.js';

function Details({ children }) {
  return <div className="flex flex-col gap-2.5 rounded-[20px] border border-hub-border p-4">{children}</div>;
}

function resolveTimeInWindow(hhmm, rangeStartMs) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? '').trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  let ts = setVnClock(rangeStartMs, h, m).getTime();
  if (ts < rangeStartMs) ts += DAY;
  return ts;
}

// UI-08 — Parking Booking Detail (Live PostgreSQL status, Use Case B linked charging, real extend-options & reschedule).
export default function UI08ParkingBookingPage() {
  const navigate = useNavigate();
  const { code } = useParams();
  const now = useNow(1000);
  const [booking, setBooking] = useState(null);
  const [loadState, setLoadState] = useState('loading'); // loading | ready | notfound | error
  const [extendData, setExtendData] = useState({ options: [], possibleUntil: null });
  const [dialog, setDialog] = useState(null); // cancel | end | extend | time | reconfirmCharging
  const [extendMinutes, setExtendMinutes] = useState(null);
  const [pendingTime, setPendingTime] = useState(null); // { start, end } awaiting charging window confirmation
  const [chgStartStr, setChgStartStr] = useState('');
  const [chgEndStr, setChgEndStr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const loadDetail = useCallback(async () => {
    setError(null);
    try {
      const detail = await fetchBookingDetail(code);
      setBooking(detail);
      setLoadState('ready');
      if (bookingStatus(detail, simNowMs()) === 'PARKED') {
        fetchExtendOptions(code).then(setExtendData).catch(() => {});
      }
    } catch (err) {
      if (err?.status === 404) setLoadState('notfound');
      else setLoadState('error');
    }
  }, [code]);

  useEffect(() => {
    setLoadState('loading');
    loadDetail();
  }, [loadDetail]);

  // CHANGED: Re-sync booking detail even on API error (e.g. "Reservation is already cancelled") so UI never stays stuck on Held
  const act = async (fn, after) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await loadDetail();
      setDialog(null);
      after?.();
    } catch (e) {
      const msg = e?.message || 'Connection error. Please try again.';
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
        <StudentTopBar title="Parking booking" onBack={() => navigate('/student/reservations?tab=parking')} />
        <PageBody>
          <p className="text-sm text-hub-ink-muted">Loading parking reservation…</p>
        </PageBody>
      </>
    );
  }

  if (loadState === 'notfound') {
    return (
      <>
        <StudentTopBar title="Parking booking" onBack={() => navigate('/student/reservations?tab=parking')} />
        <PageBody>
          <NoteCard tone="warning" title="Reservation not found">
            No parking reservation matched code {code}.
          </NoteCard>
          <Button className="!h-[42px]" onClick={() => navigate('/student/reservations?tab=parking')}>
            Back to reservations
          </Button>
        </PageBody>
      </>
    );
  }

  if (loadState === 'error' || !booking) {
    return (
      <>
        <StudentTopBar title="Parking booking" onBack={() => navigate('/student/reservations?tab=parking')} />
        <PageBody>
          <Toast>Couldn’t load parking booking</Toast>
          <Button className="!h-[42px]" onClick={loadDetail}>
            Try again
          </Button>
        </PageBody>
      </>
    );
  }

  const status = bookingStatus(booking, now);
  const arriveBy = booking.arriveBy ?? booking.start + ARRIVE_GRACE;
  const linkedCode = booking.linkedChargingBookingCode ?? null;
  const bookAgain = () => navigate(`/student/parking?hubId=${booking.hubId}`);

  const badge = {
    BOOKED: <StatusBadge tone="reserved">Booked</StatusBadge>,
    HELD: <StatusBadge tone="reserved">Held</StatusBadge>,
    PARKED: <StatusBadge tone="available">Parked</StatusBadge>,
    EXPIRED: <StatusBadge tone="unavailable">Released</StatusBadge>,
    CANCELLED: <StatusBadge tone="neutral">Cancelled</StatusBadge>,
    COMPLETED: <StatusBadge tone="neutral">Ended</StatusBadge>,
  }[status];

  let top;
  let resourceSubtitle = booking.hubName;
  let details;
  let steps = null;
  let buttons;
  let note = linkedCode ? (
    <NoteCard tone="success" title={`Linked charging (${linkedCode})`}>
      <div className="flex flex-col gap-2">
        <span>Your EV charging reservation is bundled with this parking stay.</span>
        <button
          type="button"
          className="w-fit cursor-pointer font-medium text-hub-primary-deep underline"
          onClick={() => navigate(`/student/charging/${linkedCode}`)}
        >
          Open charging session
        </button>
      </div>
    </NoteCard>
  ) : null;

  if (status === 'BOOKED') {
    top = (
      <CountdownCard
        title="Parking booked"
        subtitle={`Starts ${dayName(booking.start, now).toLowerCase()} at ${fmtTime(booking.start)}.`}
        label="STARTS IN"
        value={fmtCountdown(booking.start - now)}
      />
    );
    details = (
      <Details>
        <InfoRow label="When">{fmtWindow(booking.start, booking.end, now)}</InfoRow>
        <InfoRow label="Arrive by">{fmtTime(arriveBy)}</InfoRow>
        <InfoRow label="Free cancellation">
          {freeCancellation(booking, now)
            ? `until ${fmtTime(booking.freeCancellationUntil ?? booking.start - FREE_CANCEL_BEFORE)}`
            : 'ended'}
        </InfoRow>
        <InfoRow label="Booking code">{booking.code}</InfoRow>
      </Details>
    );
    steps = (
      <StepList
        title="Before you go"
        steps={[
          `Arrive by ${fmtTime(arriveBy)} — your space is held for 15 minutes.`,
          `Park in ${booking.slotNumber} and check in on arrival.`,
          linkedCode ? `Open ${linkedCode} when parked to plug in your charger.` : 'Extend or end parking anytime while parked.',
        ]}
      />
    );
    const checkInReady = canCheckIn(booking, now);
    buttons = (
      <>
        {checkInReady && (
          <Button className="!h-[42px]" loading={busy} onClick={() => act(() => checkInBooking(code))}>
            I’ve parked in {booking.slotNumber}
          </Button>
        )}
        <Button variant={checkInReady ? 'secondary' : 'primary'} className="!h-[42px]" onClick={() => setDialog('time')}>
          Change time
        </Button>
        <Button variant="destructive" className="!h-[42px]" onClick={() => setDialog('cancel')}>
          Cancel booking
        </Button>
      </>
    );
  } else if (status === 'HELD') {
    top = (
      <CountdownCard
        title={`Arrive by ${fmtTime(arriveBy)}`}
        subtitle="Your space is held for 15 minutes."
        label="TIME LEFT"
        value={fmtCountdown(arriveBy - now)}
      />
    );
    details = (
      <Details>
        <InfoRow label="When">{fmtWindow(booking.start, booking.end, now)}</InfoRow>
        <InfoRow label="Booking code">{booking.code}</InfoRow>
      </Details>
    );
    steps = (
      <StepList
        title="How to check in"
        steps={[
          `Go to ${booking.hubName}.`,
          `Park in ${booking.slotNumber}.`,
          'Tap below once your vehicle is parked.',
        ]}
      />
    );
    buttons = (
      <>
        <Button className="!h-[42px]" loading={busy} onClick={() => act(() => checkInBooking(code))}>
          I’ve parked in {booking.slotNumber}
        </Button>
        <Button variant="destructive" className="!h-[42px]" onClick={() => setDialog('cancel')}>
          Cancel booking
        </Button>
      </>
    );
  } else if (status === 'PARKED') {
    const overEnd = now > booking.end;
    top = (
      <CountdownCard
        tone={overEnd ? 'warning' : 'success'}
        title={`Parked at ${booking.slotNumber}`}
        subtitle={
          overEnd
            ? `Your booking ended at ${fmtTime(booking.end)}. Leave by ${fmtTime(booking.end + END_GRACE)}.`
            : `Your booking ends at ${fmtTime(booking.end)}.`
        }
        label={overEnd ? 'LEAVE WITHIN' : 'TIME LEFT'}
        value={fmtCountdown(overEnd ? booking.end + END_GRACE - now : booking.end - now)}
        valueTone={overEnd ? 'text-hub-reserved' : 'text-hub-primary-deep'}
      />
    );
    resourceSubtitle = `${booking.hubName} · checked in ${fmtTime(booking.checkedInAt)}`;
    details = (
      <Details>
        <InfoRow label="When">{fmtWindow(booking.start, booking.end, now)}</InfoRow>
        <InfoRow label="Grace after end">15 min · until {fmtTime(booking.end + END_GRACE)}</InfoRow>
        <InfoRow label="Extend possible">
          {extendData.possibleUntil ? `until ${fmtTime(extendData.possibleUntil)}` : 'checking / unavailable'}
        </InfoRow>
      </Details>
    );
    steps = (
      <StepList
        title="Before you leave"
        steps={[
          'Need longer? Extend here while the next slot is free.',
          `Leave by ${fmtTime(booking.end + END_GRACE)} to avoid an overstay notice.`,
          linkedCode
            ? `Stop or cancel charging (${linkedCode}) before tapping End parking now.`
            : 'Tap End parking now when your vehicle leaves the bay.',
        ]}
      />
    );
    buttons = (
      <>
        <Button
          variant="primary"
          className="!h-[42px]"
          disabled={!extendData.possibleUntil}
          onClick={() => {
            setExtendMinutes(extendData.options.find((o) => o.ok)?.minutes ?? null);
            setDialog('extend');
          }}
        >
          Extend
        </Button>
        <Button variant="destructive" className="!h-[42px]" onClick={() => setDialog('end')}>
          End parking now
        </Button>
      </>
    );
  } else if (status === 'EXPIRED') {
    top = (
      <CountdownCard
        tone="danger"
        title="Booking expired"
        subtitle={`The space was released at ${fmtTime(arriveBy)}.`}
        label="EXPIRED"
        value="00:00"
      />
    );
    details = (
      <Details>
        <InfoRow label="When">{fmtWindow(booking.start, booking.end, now)}</InfoRow>
        <InfoRow label="Booking code">{booking.code}</InfoRow>
      </Details>
    );
    note = (
      <p className="text-xs leading-[1.5] text-hub-ink-muted">
        You didn’t check in within 15 minutes, so the space was released. Repeated no-shows temporarily restrict advance bookings.
      </p>
    );
    buttons = (
      <Button className="!h-[42px]" onClick={bookAgain}>
        Book again
      </Button>
    );
  } else {
    const cancelled = status === 'CANCELLED';
    top = (
      <CountdownCard
        tone="danger"
        title={cancelled ? 'Booking cancelled' : 'Parking ended'}
        subtitle={
          cancelled
            ? 'Reservation has been cancelled.'
            : booking.endedAt
              ? `Ended at ${fmtTime(booking.endedAt)}.`
              : 'Parking session completed.'
        }
        label={cancelled ? 'CANCELLED' : 'ENDED'}
        value="—"
        valueTone="text-hub-ink-muted"
      />
    );
    details = (
      <Details>
        <InfoRow label="When">{fmtWindow(booking.start, booking.end, now)}</InfoRow>
        <InfoRow label="Booking code">{booking.code}</InfoRow>
      </Details>
    );
    buttons = (
      <Button className="!h-[42px]" onClick={bookAgain}>
        Book again
      </Button>
    );
  }

  const chosen = extendData.options.find((o) => o.minutes === extendMinutes);
  const blocked = extendData.options.find((o) => !o.ok);

  const chargingReconfirmStart = pendingTime ? resolveTimeInWindow(chgStartStr, pendingTime.start) : null;
  const chargingReconfirmEnd = pendingTime ? resolveTimeInWindow(chgEndStr, pendingTime.start) : null;
  const chargingReconfirmError = (() => {
    if (!pendingTime) return null;
    if (!chargingReconfirmStart || !chargingReconfirmEnd) return 'Enter HH:MM charging start and end times.';
    if (chargingReconfirmEnd <= chargingReconfirmStart) return 'Charging end must be after start.';
    if (chargingReconfirmEnd - chargingReconfirmStart < MIN_WINDOW) return 'Charging must be at least 30 minutes.';
    if (chargingReconfirmStart < pendingTime.start || chargingReconfirmEnd > pendingTime.end) {
      return 'Charging window must stay within the new parking window.';
    }
    return null;
  })();

  return (
    <>
      <StudentTopBar title="Parking booking" onBack={() => navigate('/student/reservations?tab=parking')} />
      <PageBody>
        {error && (
          <Toast>
            <span>{error}</span>
            {linkedCode && status === 'PARKED' && (
              <button
                type="button"
                className="ml-2 cursor-pointer font-semibold underline"
                onClick={() => navigate(`/student/charging/${linkedCode}`)}
              >
                Open {linkedCode}
              </button>
            )}
          </Toast>
        )}
        {top}
        <ResourceSummary
          icon="parking"
          title={`Space ${booking.slotNumber} · ${booking.slotKind}`}
          subtitle={resourceSubtitle}
          badge={badge}
        />
        {details}
        {note}
        {steps}
        {buttons}
      </PageBody>

      <ConfirmDialog
        open={dialog === 'cancel'}
        title="Cancel booking?"
        body={
          freeCancellation(booking, now)
            ? `It’s free — you’re cancelling more than 1 hour before ${fmtTime(booking.start)}.${linkedCode ? ` Linked charging ${linkedCode} will also be cancelled.` : ''}`
            : `Your space at ${booking.hubName} goes back to other students.${linkedCode ? ` Linked charging ${linkedCode} will also be cancelled.` : ''}`
        }
        cancelLabel="Keep booking"
        confirmLabel="Cancel booking"
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => act(() => cancelBooking(code))}
      />

      <ConfirmDialog
        open={dialog === 'end' && !linkedCode}
        title="End parking now?"
        body={`${booking.slotNumber} is released for other students. Make sure your vehicle has left the bay.`}
        cancelLabel="Keep parking"
        confirmLabel="End parking"
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => act(() => endParking(code))}
      />

      <Modal
        open={dialog === 'end' && Boolean(linkedCode)}
        onClose={() => setDialog(null)}
        labelledBy="blocked-end-title"
      >
        <h2 id="blocked-end-title" className="font-display text-lg leading-[1.3] font-semibold text-hub-ink">
          Stop or cancel charging first
        </h2>
        <p className="text-base leading-[1.45] text-hub-ink-muted">
          Space {booking.slotNumber} still has an active linked charging reservation ({linkedCode}). Please cancel or
          stop charging before ending parking.
        </p>
        <div className="flex gap-3">
          <Button variant="secondary" className="!h-10 flex-1 !px-2" onClick={() => setDialog(null)}>
            Close
          </Button>
          <Button
            variant="primary"
            className="!h-10 flex-1 !px-2"
            onClick={() => {
              setDialog(null);
              navigate(`/student/charging/${linkedCode}`);
            }}
          >
            Open {linkedCode}
          </Button>
        </div>
      </Modal>

      <BottomSheet open={dialog === 'extend'} onClose={() => setDialog(null)} labelledBy="extend-title">
        <div className="flex flex-col gap-1">
          <h2 id="extend-title" className="font-display text-lg font-semibold text-hub-ink">
            Extend parking
          </h2>
          <p className="text-[13px] text-hub-ink-muted">
            {booking.slotNumber} · current end {fmtTime(booking.end)}
          </p>
        </div>
        <div className="flex gap-2">
          {extendData.options.map((o) => (
            <button
              key={o.minutes}
              type="button"
              disabled={!o.ok}
              aria-pressed={extendMinutes === o.minutes}
              onClick={() => setExtendMinutes(o.minutes)}
              className={`h-9 flex-1 rounded-full text-[13px] font-medium ${
                !o.ok
                  ? 'cursor-not-allowed bg-hub-map text-hub-ink-subtle'
                  : extendMinutes === o.minutes
                    ? 'cursor-pointer border-2 border-hub-primary-deep bg-hub-primary text-hub-ink'
                    : 'cursor-pointer border border-hub-border text-hub-ink'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
        {blocked && (
          <p className="text-xs text-hub-reserved">
            {blocked.label} isn’t available due to a subsequent booking or stay-duration limit.
          </p>
        )}
        {chosen && (
          <div className="flex flex-col gap-1 rounded-2xl bg-hub-map p-3.5">
            <p className="text-sm font-medium text-hub-ink">New end {fmtTime(chosen.newEnd)}</p>
            <p className="text-xs text-hub-ink-muted">
              Leave by {fmtTime(chosen.newEnd + END_GRACE)} · {booking.slotNumber} stays yours
            </p>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" className="!h-[42px]" onClick={() => setDialog(null)}>
            Cancel
          </Button>
          <Button
            className="!h-[42px]"
            disabled={!chosen}
            loading={busy}
            onClick={() => act(() => extendBooking(code, extendMinutes))}
          >
            Confirm extension
          </Button>
        </div>
      </BottomSheet>

      <SchedulePopup
        open={dialog === 'time'}
        hubName={booking.hubName}
        initial={{ start: booking.start, end: booking.end }}
        checkAsync={async (start, end, { signal }) => {
          const res = await checkParkingAvailability(
            {
              hubId: booking.hubId,
              slotId: booking.slotId,
              start,
              end,
              excludeBookingCode: booking.code,
            },
            { signal }
          );
          return { ok: Boolean(res?.isAvailable), message: res?.message };
        }}
        onCancel={() => setDialog(null)}
        onConfirm={(start, end) => {
          if (linkedCode) {
            setPendingTime({ start, end });
            setChgStartStr(fmtTime(start));
            setChgEndStr(fmtTime(end));
            setDialog('reconfirmCharging');
            return;
          }
          act(() => changeBookingTime(code, { start, end }));
        }}
      />

      <BottomSheet
        open={dialog === 'reconfirmCharging'}
        onClose={() => setDialog(null)}
        labelledBy="reconfirm-charging-title"
      >
        <div className="flex flex-col gap-1">
          <h2 id="reconfirm-charging-title" className="font-display text-lg font-semibold text-hub-ink">
            Confirm charging window
          </h2>
          <p className="text-[13px] text-hub-ink-muted">
            {pendingTime
              ? `Keep charging (${linkedCode}) inside ${fmtWindow(pendingTime.start, pendingTime.end)}.`
              : ''}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label="CHARGING START"
            type="time"
            value={chgStartStr}
            onChange={(e) => setChgStartStr(e.target.value)}
          />
          <TextField
            label="CHARGING END"
            type="time"
            value={chgEndStr}
            onChange={(e) => setChgEndStr(e.target.value)}
          />
        </div>
        {chargingReconfirmError && (
          <p className="text-xs font-medium text-hub-unavailable">{chargingReconfirmError}</p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" className="!h-[42px]" onClick={() => setDialog(null)}>
            Cancel
          </Button>
          <Button
            className="!h-[42px]"
            disabled={Boolean(chargingReconfirmError)}
            loading={busy}
            onClick={() =>
              act(() =>
                changeBookingTime(code, {
                  start: pendingTime.start,
                  end: pendingTime.end,
                  chargingStart: chargingReconfirmStart,
                  chargingEnd: chargingReconfirmEnd,
                })
              )
            }
          >
            Save schedule
          </Button>
        </div>
      </BottomSheet>
    </>
  );
}
