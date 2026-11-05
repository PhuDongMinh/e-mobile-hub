import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { syncSessions, openSessions, sessionState } from '../../services/chargingService.js';
import { ARRIVE_GRACE, bookingStatus, currentBooking } from '../../services/parkingService.js';
import { getActiveHold, getActiveTrip } from '../../services/reservationService.js';
import { useNow, useStoreVersion } from '../../services/studentStore.js';
import { dayName, fmtCountdown, fmtDuration, fmtTime, MINUTE } from '../../utils/time.js';

const DOTS = { green: 'bg-hub-available', amber: 'bg-hub-reserved', blue: 'bg-hub-charging', purple: 'bg-hub-queued' };

// Black bar above the bottom nav (Figma "Global Status Bar / Trip | Parking | Charging"): shows the one
// thing in progress that matters most — trip, vehicle hold, parking, then charging — and opens it on tap.
function currentStatus(now, pathname) {
  const trip = getActiveTrip();
  if (trip) {
    return {
      dot: 'green',
      text: `Trip in progress · ${trip.vehicle.code}`,
      value: fmtDuration((now - trip.startedAt) / MINUTE),
      to: '/student/trip',
    };
  }
  const hold = getActiveHold();
  if (hold && hold.expiresAt > now) {
    return { dot: 'amber', text: `Vehicle held · ${hold.pickupHub.name}`, value: fmtCountdown(hold.expiresAt - now), to: '/student/reservations/active' };
  }
  const booking = currentBooking(now);
  if (booking) {
    const status = bookingStatus(booking, now);
    const to = `/student/parking/${booking.code}`;
    if (status === 'PARKED') return { dot: 'green', text: `Parked · ${booking.slotNumber}`, value: fmtCountdown(booking.end - now), to };
    if (status === 'HELD') {
      return {
        dot: 'amber',
        text: booking.changedFrom ? `Space changed to ${booking.slotNumber}` : `Space held · ${booking.hubName}`,
        value: fmtCountdown(booking.start + ARRIVE_GRACE - now),
        to,
      };
    }
    // An upcoming booking is only worth the space on its own screen.
    if (pathname.startsWith(to)) {
      return { dot: 'amber', text: `Parking · ${booking.hubName}`, value: `${dayName(booking.start, now)} ${fmtTime(booking.start)}`, to };
    }
  }
  const session = openSessions(now)[0];
  if (session) {
    const state = sessionState(session, now);
    const to = `/student/charging/${session.id}`;
    if (state.status === 'CHARGING') return { dot: 'blue', text: `Charging · Charger ${session.chargerCode}`, value: `${state.battery}%`, to };
    if (state.status === 'CONFIRMED') {
      return { dot: 'green', text: `Plug in · Charger ${session.chargerCode}`, value: fmtCountdown(state.holdUntil - now), to };
    }
    return { dot: 'purple', text: `Charging queue · Charger ${session.chargerCode}`, value: `#${state.position}`, to };
  }
  return null;
}

export default function GlobalStatusBar() {
  const now = useNow(1000);
  useStoreVersion();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    syncSessions(now);
  }, [now]);

  const status = currentStatus(now, pathname);
  if (!status) return null;

  return (
    <button
      type="button"
      onClick={() => navigate(status.to)}
      className="flex w-full shrink-0 cursor-pointer items-center gap-2.5 bg-hub-ink px-4 py-3 text-left text-sm leading-[1.4] font-medium text-hub-surface"
    >
      <span className={`size-2.5 shrink-0 rounded-full ${DOTS[status.dot]}`} />
      <span className="min-w-0 flex-1 truncate">{status.text}</span>
      <span className="shrink-0 tabular-nums">{status.value}</span>
    </button>
  );
}
