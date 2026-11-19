import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  PORT_HOLD,
  currentChargingSession,
  effectiveChargingStatus,
  refreshActiveChargingSummary,
  subscribeChargingSummary,
} from '../../services/chargingService.js';
import {
  ARRIVE_GRACE,
  bookingStatus,
  currentBooking,
  refreshActiveParkingSummary,
  subscribeParkingSummary,
} from '../../services/parkingService.js';
import {
  getActiveHold,
  refreshActiveHoldSummary,
  subscribeReservationSummary,
} from '../../services/reservationService.js';
import { useNow, useStoreVersion } from '../../services/studentStore.js';
import { getActiveTrip, refreshActiveTripSummary, subscribeTripSummary } from '../../services/tripService.js';
import { dayName, fmtCountdown, fmtDuration, fmtTime, MINUTE } from '../../utils/time.js';

const DOTS = { green: 'bg-hub-available', amber: 'bg-hub-reserved', blue: 'bg-hub-charging', purple: 'bg-hub-queued' };

// Black bar above bottom nav: prioritizes live trip -> vehicle hold -> active charging / parked / held -> upcoming.
function currentStatus(now, pathname) {
  const trip = getActiveTrip();
  if (trip) {
    const startedMs = trip.startedAtMs ?? Date.parse(trip.startedAt ?? trip.startTime) ?? now;
    return {
      dot: 'green',
      text: `Trip in progress · ${trip.vehicle?.code ?? 'Vehicle'}`,
      value: fmtDuration((now - startedMs) / MINUTE),
      to: '/student/trip',
    };
  }
  const hold = getActiveHold();
  if (hold && hold.expiresAt > now) {
    return {
      dot: 'amber',
      text: `Vehicle held · ${hold.pickupHub?.name ?? 'Hub'}`,
      value: fmtCountdown(hold.expiresAt - now),
      to: '/student/reservations/active',
    };
  }

  const session = currentChargingSession(now);
  const chargingStatus = session ? effectiveChargingStatus(session, now) : null;
  if (session && chargingStatus === 'CHARGING') {
    const elapsedMins = session.startedAt ? Math.max(1, Math.floor((now - session.startedAt) / MINUTE)) : 1;
    return {
      dot: 'blue',
      text: `Charging · ${session.chargerCode}`,
      value: fmtDuration(elapsedMins),
      to: `/student/charging/${session.id}`,
    };
  }

  const booking = currentBooking(now);
  if (booking) {
    const status = bookingStatus(booking, now);
    const to = `/student/parking/${booking.code}`;
    if (status === 'PARKED') {
      return {
        dot: 'green',
        text: `Parked · ${booking.slotNumber}`,
        value: fmtCountdown(booking.end - now),
        to,
      };
    }
    if (status === 'HELD') {
      return {
        dot: 'amber',
        text: `Space held · ${booking.hubName}`,
        value: fmtCountdown((booking.arriveBy ?? booking.start + ARRIVE_GRACE) - now),
        to,
      };
    }
    if (pathname.startsWith(to)) {
      return {
        dot: 'amber',
        text: `Parking · ${booking.hubName}`,
        value: `${dayName(booking.start, now)} ${fmtTime(booking.start)}`,
        to,
      };
    }
  }

  if (session && chargingStatus === 'CONFIRMED') {
    const holdUntil = session.holdUntil ?? session.start + PORT_HOLD;
    const arrivedWindow = now >= session.start - MINUTE;
    if (arrivedWindow || pathname.startsWith(`/student/charging/${session.id}`)) {
      return {
        dot: arrivedWindow ? 'green' : 'amber',
        text: `Plug in · ${session.chargerCode}`,
        value: arrivedWindow ? fmtCountdown(holdUntil - now) : `${dayName(session.start, now)} ${fmtTime(session.start)}`,
        to: `/student/charging/${session.id}`,
      };
    }
  }

  return null;
}

export default function GlobalStatusBar() {
  const now = useNow(1000);
  useStoreVersion();
  const [, setSummaryRevision] = useState(0);
  const { pathname } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const bump = () => setSummaryRevision((v) => v + 1);
    const unsubParking = subscribeParkingSummary(bump);
    const unsubCharging = subscribeChargingSummary(bump);
    const unsubReservation = subscribeReservationSummary(bump);
    const unsubTrip = subscribeTripSummary(bump);
    return () => {
      unsubParking();
      unsubCharging();
      unsubReservation();
      unsubTrip();
    };
  }, []);

  useEffect(() => {
    refreshActiveTripSummary().catch(() => {});
    refreshActiveHoldSummary().catch(() => {});
    refreshActiveParkingSummary().catch(() => {});
    refreshActiveChargingSummary().catch(() => {});
  }, [pathname]);

  const status = currentStatus(now, pathname);
  if (!status) return null;

  return (
    <button
      type="button"
      onClick={() => navigate(status.to)}
      className="absolute inset-x-0 bottom-0 z-30 flex w-full cursor-pointer items-center gap-2.5 bg-hub-ink px-4 py-3 text-left text-sm leading-[1.4] font-medium text-hub-surface"
    >
      <span className={`size-2.5 shrink-0 rounded-full ${DOTS[status.dot]}`} />
      <span className="min-w-0 flex-1 truncate">{status.text}</span>
      <span className="shrink-0 tabular-nums">{status.value}</span>
    </button>
  );
}
