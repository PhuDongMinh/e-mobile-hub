import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { EmptyState, ErrorMark, PageBody } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import FilterChip from '../../components/ui/FilterChip.jsx';
import Icon from '../../components/ui/Icon.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { listSessions, sessionState } from '../../services/chargingService.js';
import { fetchHubs, vehicleType } from '../../services/hubService.js';
import { ARRIVE_GRACE, bookingStatus, isActiveBooking, listBookings } from '../../services/parkingService.js';
import { getActiveHold } from '../../services/reservationService.js';
import { useNow, useStoreVersion } from '../../services/studentStore.js';
import { dayName, dayOffset, fmtTime, fmtWindow } from '../../utils/time.js';

const TABS = {
  vehicles: { label: 'Vehicles', icon: 'bike', heading: 'Vehicle reservations' },
  parking: { label: 'Parking', icon: 'parking', heading: 'Parking bookings' },
  charging: { label: 'Charging', icon: 'charger', heading: 'Charging requests' },
};

const EMPTY_ACTION = {
  vehicles: { label: 'Find a vehicle', to: '/student/search' },
  parking: { label: 'Reserve parking', to: '/student/parking' },
  charging: { label: 'Request charging', to: '/student/charging' },
};

const PARKING_BADGE = { BOOKED: ['reserved', 'Booked'], HELD: ['reserved', 'Held'], PARKED: ['available', 'Parked'] };
const CHARGING_BADGE = {
  QUEUED: ['queued', 'Queued'],
  CONFIRMED: ['available', 'Confirmed'],
  CHARGING: ['charging', 'Charging'],
  REJECTED: ['unavailable', 'Rejected'],
};

function Row({ icon, title, subtitle, badge, onClick }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full cursor-pointer items-center gap-3 rounded-[20px] border border-hub-border bg-hub-surface p-4 text-left active:bg-hub-divider"
      >
        <Icon name={icon} size={24} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm leading-[1.4] font-medium text-hub-ink">{title}</span>
          <span className="text-xs leading-[1.4] font-medium text-hub-ink-muted">{subtitle}</span>
        </span>
        <StatusBadge tone={badge[0]}>{badge[1]}</StatusBadge>
      </button>
    </li>
  );
}

function parkingSubtitle(b, status, now) {
  if (status === 'PARKED') return `Parked · ends ${fmtTime(b.end)}`;
  if (dayOffset(b.start, now) === 0) return `Today · ${fmtTime(b.start)}–${fmtTime(b.end)} · arrive by ${fmtTime(b.start + ARRIVE_GRACE)}`;
  return fmtWindow(b.start, b.end, now);
}

function chargingSubtitle(s, state) {
  if (state.status === 'QUEUED') return `${s.hubName} · Queue position ${state.position}`;
  if (state.status === 'CONFIRMED') return `${s.hubName} · Confirmed ${fmtTime(state.assignedAt)}`;
  if (state.status === 'CHARGING') return `${s.hubName} · In progress · ${state.battery}%`;
  return `${s.hubName} · ${s.rejectReason ?? 'Rejected'}`;
}

function Heading({ children }) {
  return <h2 className="font-display text-base leading-[1.3] font-medium text-hub-ink">{children}</h2>;
}

// 28 — Reservations (Vehicles · Parking · Charging tabs, Empty, Load Error).
export default function UI05MyReservationsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS[params.get('tab')] ? params.get('tab') : 'vehicles';
  const [status, setStatus] = useState('loading');
  const now = useNow(15 * 1000);
  useStoreVersion();

  // Hub data must be reachable: holds, bays and chargers are all checked against it.
  const load = useCallback(async () => {
    setStatus('loading');
    try {
      await fetchHubs();
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const hold = getActiveHold();
  const holds = hold && hold.expiresAt > now ? [hold] : [];
  const bookings = listBookings()
    .filter((b) => isActiveBooking(b, now))
    .sort((a, b) => a.start - b.start);
  const sessions = listSessions()
    .map((s) => ({ s, state: sessionState(s, now) }))
    .filter(
      ({ s, state }) =>
        ['QUEUED', 'CONFIRMED', 'CHARGING'].includes(state.status) || (state.status === 'REJECTED' && dayOffset(s.createdAt, now) === 0),
    );
  const count = { vehicles: holds.length, parking: bookings.length, charging: sessions.length }[tab];

  // Parking rows are grouped under "Today" / "Tomorrow" (parked bookings count as today).
  const groups = bookings.reduce((acc, b) => {
    const key = bookingStatus(b, now) === 'PARKED' ? 'Today' : dayName(b.start, now);
    (acc[key] ??= []).push(b);
    return acc;
  }, {});

  let content;
  if (status === 'error') {
    content = (
      <>
        <Heading>Reservations</Heading>
        <Toast>Couldn’t load reservations</Toast>
        <EmptyState mark={<ErrorMark />} title="Reservations unavailable" hint="Check your connection and try again.">
          <Button size="sm" onClick={load}>
            Try again
          </Button>
        </EmptyState>
      </>
    );
  } else if (status === 'loading') {
    content = <p className="text-sm text-hub-ink-muted">Loading reservations…</p>;
  } else if (count === 0) {
    content = (
      <>
        <Heading>{TABS[tab].heading}</Heading>
        <EmptyState icon={TABS[tab].icon} title="No active reservations" hint="Reserve a vehicle, parking space or charging port to see it here.">
          <Link
            to={EMPTY_ACTION[tab].to}
            className="rounded-full bg-hub-divider px-4 py-2 text-[13px] font-medium text-hub-ink active:bg-hub-neutral-pressed"
          >
            {EMPTY_ACTION[tab].label}
          </Link>
        </EmptyState>
      </>
    );
  } else if (tab === 'vehicles') {
    content = (
      <>
        <Heading>{TABS.vehicles.heading}</Heading>
        <ul className="flex flex-col gap-3">
          {holds.map((h) => (
            <Row
              key={h.vehicle.id}
              icon="bike"
              title={`${vehicleType(h.vehicle).label} ${h.vehicle.code}`}
              subtitle={`${h.pickupHub.name} · held until ${fmtTime(h.expiresAt)}`}
              badge={['reserved', 'Reserved']}
              onClick={() => navigate('/student/reservations/active')}
            />
          ))}
        </ul>
      </>
    );
  } else if (tab === 'parking') {
    content = (
      <>
        {Object.entries(groups).map(([day, list]) => (
          <section key={day} className="flex flex-col gap-3">
            <Heading>{day}</Heading>
            <ul className="flex flex-col gap-3">
              {list.map((b) => {
                const st = bookingStatus(b, now);
                return (
                  <Row
                    key={b.code}
                    icon="parking"
                    title={`${b.slotNumber} · ${b.hubName}`}
                    subtitle={parkingSubtitle(b, st, now)}
                    badge={PARKING_BADGE[st]}
                    onClick={() => navigate(`/student/parking/${b.code}`)}
                  />
                );
              })}
            </ul>
          </section>
        ))}
        <p className="text-xs leading-[1.5] text-hub-ink-muted">
          You can book up to 1 day ahead. If your space becomes unavailable, we suggest another one.
        </p>
      </>
    );
  } else {
    content = (
      <>
        <Heading>{TABS.charging.heading}</Heading>
        <ul className="flex flex-col gap-3">
          {sessions.map(({ s, state }) => (
            <Row
              key={s.id}
              icon="charger"
              title={`Charger ${s.chargerCode}`}
              subtitle={chargingSubtitle(s, state)}
              badge={CHARGING_BADGE[state.status]}
              onClick={() => navigate(`/student/charging/${s.id}`)}
            />
          ))}
        </ul>
      </>
    );
  }

  return (
    <>
      <StudentTopBar title="Reservations" />
      <PageBody>
        <div className="flex gap-2">
          {Object.entries(TABS).map(([key, t]) => (
            <FilterChip key={key} icon={t.icon} active={tab === key} onClick={() => setParams({ tab: key }, { replace: true })}>
              {t.label}
            </FilterChip>
          ))}
        </div>
        {content}
      </PageBody>
    </>
  );
}
