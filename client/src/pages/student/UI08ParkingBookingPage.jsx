import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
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
import BottomSheet from '../../components/ui/BottomSheet.jsx';
import Button from '../../components/ui/Button.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { listSessions } from '../../services/chargingService.js';
import { fetchHubParking } from '../../services/hubService.js';
import {
  ARRIVE_GRACE,
  END_GRACE,
  FREE_CANCEL_BEFORE,
  NO_SHOW_LIMIT,
  bookingStatus,
  canCheckIn,
  cancelBooking,
  changeBookingTime,
  checkInBooking,
  checkWindow,
  endParking,
  extendBooking,
  extendOptions,
  freeCancellation,
  getBooking,
  noShowsThisMonth,
  syncBooking,
} from '../../services/parkingService.js';
import { useNow, useStoreVersion } from '../../services/studentStore.js';
import { dayName, fmtCountdown, fmtTime, fmtWindow } from '../../utils/time.js';

function Details({ children }) {
  return <div className="flex flex-col gap-2.5 rounded-[20px] border border-hub-border p-4">{children}</div>;
}

// 35 — Parking Booking (Upcoming · Arrive By · Parked · Bay Changed · Expired · Extend · Cancel Confirmation).
export default function UI08ParkingBookingPage() {
  const navigate = useNavigate();
  const { code } = useParams();
  const now = useNow(1000);
  useStoreVersion();
  const [slots, setSlots] = useState([]);
  const [dialog, setDialog] = useState(null); // cancel | end | extend | time
  const [extendMinutes, setExtendMinutes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // Notices a no-show or a faulty bay, and loads the hub's bays for "Change time".
  useEffect(() => {
    const b = getBooking(code);
    syncBooking(code).catch(() => {});
    if (b) fetchHubParking(b.hubId).then(setSlots).catch(() => {});
  }, [code]);

  const booking = getBooking(code);
  if (!booking) return <Navigate to="/student/reservations?tab=parking" replace />;

  const status = bookingStatus(booking, now);
  const gate = booking.gate ? booking.gate.replace('Gate', 'gate') : null;
  const arriveBy = booking.start + ARRIVE_GRACE;
  const ext = extendOptions(booking);
  const chargingSession = listSessions().find((s) => s.bookingCode === booking.code && !s.cancelledAt);

  const act = async (fn, after) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      after?.();
    } catch (e) {
      setError(e.name === 'SlotTakenError' ? e.message : 'Connection error. Try again when you’re online.');
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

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
  let resourceSubtitle = gate ? `Near ${gate}` : booking.hubName;
  let details;
  let steps = null;
  let buttons;
  let note = null;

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
          {freeCancellation(booking, now) ? `until ${fmtTime(booking.start - FREE_CANCEL_BEFORE)}` : 'ended'}
        </InfoRow>
        <InfoRow label="Booking code">{booking.code}</InfoRow>
      </Details>
    );
    steps = (
      <StepList
        title="Before you go"
        steps={[
          'We notify you here when your space is held.',
          `Arrive by ${fmtTime(arriveBy)} — the space is held for 15 minutes.`,
          `Park in ${booking.slotNumber} — the bay sensor checks you in.`,
        ]}
      />
    );
    buttons = (
      <>
        {canCheckIn(booking, now) && (
          <Button className="!h-[42px]" loading={busy} onClick={() => act(() => checkInBooking(code))}>
            I’ve parked in {booking.slotNumber}
          </Button>
        )}
        <Button variant={canCheckIn(booking, now) ? 'secondary' : 'primary'} className="!h-[42px]" onClick={() => setDialog('time')}>
          Change time
        </Button>
        <Button variant="destructive" className="!h-[42px]" onClick={() => setDialog('cancel')}>
          Cancel booking
        </Button>
      </>
    );
  } else if (status === 'HELD') {
    top = booking.changedFrom ? (
      <CountdownCard
        title="Your space changed"
        subtitle={`${booking.changedFrom} has a sensor fault. Same hub, same time.`}
        label="TIME LEFT"
        value={fmtCountdown(arriveBy - now)}
      />
    ) : (
      <CountdownCard title={`Arrive by ${fmtTime(arriveBy)}`} subtitle="Your space is held for 15 minutes." label="TIME LEFT" value={fmtCountdown(arriveBy - now)} />
    );
    if (booking.changedFrom) resourceSubtitle = `${gate ? `Near ${gate} · ` : ''}replaces ${booking.changedFrom}`;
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
          `Go to ${booking.hubName}${gate ? `, ${gate}` : ''}.`,
          `Park in ${booking.slotNumber}.`,
          'The bay sensor checks you in automatically.',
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
        subtitle={overEnd ? `Your booking ended at ${fmtTime(booking.end)}. Leave by ${fmtTime(booking.end + END_GRACE)}.` : `Your booking ends at ${fmtTime(booking.end)}.`}
        label={overEnd ? 'LEAVE WITHIN' : 'TIME LEFT'}
        value={fmtCountdown(overEnd ? booking.end + END_GRACE - now : booking.end - now)}
        valueTone={overEnd ? 'text-hub-reserved' : 'text-hub-primary-deep'}
      />
    );
    resourceSubtitle = `${gate ? `Near ${gate} · ` : ''}checked in ${fmtTime(booking.checkedInAt)}`;
    details = (
      <Details>
        <InfoRow label="When">{fmtWindow(booking.start, booking.end, now)}</InfoRow>
        <InfoRow label="Grace after end">15 min · until {fmtTime(booking.end + END_GRACE)}</InfoRow>
        <InfoRow label="Extend possible">{ext.possibleUntil ? `until ${fmtTime(ext.possibleUntil)}` : 'not available'}</InfoRow>
      </Details>
    );
    steps = (
      <StepList
        title="Before you leave"
        steps={[
          'Need longer? Extend here while the next slot is free.',
          `Leave by ${fmtTime(booking.end + END_GRACE)} to avoid an overstay notice.`,
          `The booking closes when the sensor sees ${booking.slotNumber} empty.`,
        ]}
      />
    );
    if (booking.needCharging) {
      note = chargingSession ? (
        <NoteCard tone="success" title="Charging requested">
          <button type="button" className="cursor-pointer font-medium text-hub-primary-deep underline" onClick={() => navigate(`/student/charging/${chargingSession.id}`)}>
            View charging session
          </button>
        </NoteCard>
      ) : (
        <NoteCard tone="success" title="You asked for charging">
          {`Battery ${booking.batteryNow}% · leave by ${booking.leaveBy}. Confirm to join the charging queue.`}
        </NoteCard>
      );
    }
    buttons = (
      <>
        {booking.needCharging && !chargingSession && (
          <Button className="!h-[42px]" onClick={() => navigate(`/student/charging?booking=${booking.code}`)}>
            Confirm charging
          </Button>
        )}
        <Button
          variant={booking.needCharging && !chargingSession ? 'secondary' : 'primary'}
          className="!h-[42px]"
          disabled={!ext.possibleUntil}
          onClick={() => {
            setExtendMinutes(ext.options.find((o) => o.ok)?.minutes ?? null);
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
      <CountdownCard tone="danger" title="Booking expired" subtitle={`The space was released at ${fmtTime(arriveBy)}.`} label="EXPIRED" value="00:00" />
    );
    resourceSubtitle = booking.hubName;
    details = (
      <Details>
        <InfoRow label="When">{fmtWindow(booking.start, booking.end, now)}</InfoRow>
        <InfoRow label="No-shows this month">
          {Math.min(noShowsThisMonth(now), NO_SHOW_LIMIT)} of {NO_SHOW_LIMIT}
        </InfoRow>
      </Details>
    );
    note = (
      <p className="text-xs leading-[1.5] text-hub-ink-muted">
        You didn’t check in within 15 minutes, so the space went back to other students. After 3 no-shows in a month, booking ahead pauses for 7 days.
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
        subtitle={cancelled ? `Cancelled at ${fmtTime(booking.cancelledAt)}.` : `Ended at ${fmtTime(booking.endedAt)}.`}
        label={cancelled ? 'CANCELLED' : 'ENDED'}
        value="—"
        valueTone="text-hub-ink-muted"
      />
    );
    resourceSubtitle = booking.hubName;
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

  const chosen = ext.options.find((o) => o.minutes === extendMinutes);
  const blocked = ext.options.find((o) => !o.ok);

  return (
    <>
      <StudentTopBar title="Parking booking" onBack={() => navigate('/student/reservations?tab=parking')} />
      <PageBody>
        {error && <Toast>{error}</Toast>}
        {top}
        <ResourceSummary icon="parking" title={`Space ${booking.slotNumber} · ${booking.slotKind}`} subtitle={resourceSubtitle} badge={badge} />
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
            ? `It’s free — you’re cancelling more than 1 hour before ${fmtTime(booking.start)}. The space goes back to other students.`
            : `Your space at ${booking.hubName} goes back to other students.`
        }
        cancelLabel="Keep booking"
        confirmLabel="Cancel booking"
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => act(() => cancelBooking(code))}
      />

      <ConfirmDialog
        open={dialog === 'end'}
        title="End parking now?"
        body={`${booking.slotNumber} is released for other students. Make sure your vehicle has left the bay.`}
        cancelLabel="Keep parking"
        confirmLabel="End parking"
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => act(() => endParking(code))}
      />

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
          {ext.options.map((o) => (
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
            {blocked.label} isn’t possible:{' '}
            {ext.nextStart && blocked.newEnd > ext.nextStart
              ? `${booking.slotNumber} is booked by someone else from ${fmtTime(ext.nextStart)}.`
              : 'you can extend by up to 2 hours.'}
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
          <Button className="!h-[42px]" disabled={!chosen} loading={busy} onClick={() => act(() => extendBooking(code, extendMinutes))}>
            Confirm extension
          </Button>
        </div>
      </BottomSheet>

      <SchedulePopup
        open={dialog === 'time'}
        hubName={booking.hubName}
        initial={{ start: booking.start, end: booking.end }}
        check={(start, end) =>
          checkWindow({ hubId: booking.hubId, slot: { id: booking.slotId, slotNumber: booking.slotNumber }, slots, start, end, excludeCode: booking.code })
        }
        onCancel={() => setDialog(null)}
        onConfirm={(start, end) => act(() => changeBookingTime(code, start, end, slots))}
      />
    </>
  );
}
