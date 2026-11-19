import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { EmptyState, ErrorMark, PageBody } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import FilterChip from '../../components/ui/FilterChip.jsx';
import Icon from '../../components/ui/Icon.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import Toast from '../../components/ui/Toast.jsx';
import {
  effectiveChargingStatus,
  isActiveChargingSession,
  listSessionsPaginated,
} from '../../services/chargingService.js';
import { vehicleType } from '../../services/hubService.js';
import {
  ARRIVE_GRACE,
  bookingStatus,
  isActiveBooking,
  listBookingsPaginated,
} from '../../services/parkingService.js';
import { listVehicleReservationsPaginated } from '../../services/reservationService.js';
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

const VEHICLE_BADGE = {
  CONFIRMED: ['reserved', 'Reserved'],
  CHECKED_IN: ['available', 'Picked up'],
  COMPLETED: ['neutral', 'Completed'],
  CANCELLED: ['neutral', 'Cancelled'],
  EXPIRED: ['unavailable', 'Expired'],
};

const PARKING_BADGE = {
  BOOKED: ['reserved', 'Booked'],
  HELD: ['reserved', 'Held'],
  PARKED: ['available', 'Parked'],
  COMPLETED: ['neutral', 'Ended'],
  CANCELLED: ['neutral', 'Cancelled'],
  EXPIRED: ['unavailable', 'Expired'],
};

const CHARGING_BADGE = {
  CONFIRMED: ['available', 'Confirmed'],
  CHARGING: ['charging', 'Charging'],
  COMPLETED: ['available', 'Completed'],
  EXPIRED: ['unavailable', 'Expired'],
  CANCELLED: ['neutral', 'Cancelled'],
};

function effectiveVehicleStatus(v, now) {
  if (v.status === 'CONFIRMED' && v.expiresAt && v.expiresAt <= now) return 'EXPIRED';
  return v.status ?? 'CONFIRMED';
}

function isActiveVehicleReservation(v, now) {
  const st = effectiveVehicleStatus(v, now);
  return st === 'CONFIRMED' || st === 'CHECKED_IN';
}

function vehicleSubtitle(v, st) {
  const route = v.destinationHub?.name ? `${v.pickupHub?.name ?? 'Hub'} → ${v.destinationHub.name}` : v.pickupHub?.name ?? 'Hub';
  if (st === 'CONFIRMED') return `${route} · held until ${fmtTime(v.expiresAt)}`;
  const started = v.startTime ? Date.parse(v.startTime) : null;
  return started ? `${route} · ${fmtTime(started)}` : route;
}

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
  const chgSuffix = b.linkedChargingBookingCode ? ` · ${b.linkedChargingBookingCode}` : '';
  if (status === 'PARKED') return `Parked · ends ${fmtTime(b.end)}${chgSuffix}`;
  if ((status === 'BOOKED' || status === 'HELD') && dayOffset(b.start, now) === 0) {
    return `Today · ${fmtTime(b.start)}–${fmtTime(b.end)} · arrive by ${fmtTime(b.arriveBy ?? b.start + ARRIVE_GRACE)}${chgSuffix}`;
  }
  return `${fmtWindow(b.start, b.end, now)}${chgSuffix}`;
}

function chargingSubtitle(s, status, now) {
  const spaceSuffix = s.slotNumber ? ` · Space ${s.slotNumber}` : '';
  if (status === 'CHARGING') {
    return `${s.hubName} · Charging since ${fmtTime(s.startedAt ?? s.start)}${spaceSuffix}`;
  }
  if (status === 'COMPLETED' && s.totalEnergyKwh != null) {
    return `${s.hubName} · ${Number(s.totalEnergyKwh).toFixed(2)} kWh${spaceSuffix}`;
  }
  return `${s.hubName} · ${fmtWindow(s.start, s.end, now)}${spaceSuffix}`;
}

function Heading({ children }) {
  return <h2 className="font-display text-base leading-[1.3] font-medium text-hub-ink">{children}</h2>;
}

function FilterRow({ value, onChange }) {
  return (
    <div className="flex gap-2">
      {[
        ['all', 'All'],
        ['active', 'Active'],
        ['history', 'History'],
      ].map(([key, label]) => (
        <FilterChip key={key} active={value === key} onClick={() => onChange(key)}>
          {label}
        </FilterChip>
      ))}
    </div>
  );
}

export default function UI05MyReservationsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS[params.get('tab')] ? params.get('tab') : 'vehicles';
  const [status, setStatus] = useState('loading');
  const [listFilter, setListFilter] = useState('all'); // all | active | history
  const [vehicleItems, setVehicleItems] = useState([]);
  const [vehiclePagination, setVehiclePagination] = useState(null);
  const [parkingItems, setParkingItems] = useState([]);
  const [parkingPagination, setParkingPagination] = useState(null);
  const [chargingItems, setChargingItems] = useState([]);
  const [chargingPagination, setChargingPagination] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const now = useNow(15 * 1000);
  useStoreVersion();

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      if (tab === 'parking') {
        const { items, pagination } = await listBookingsPaginated({ page: 1, limit: 20 });
        setParkingItems(items);
        setParkingPagination(pagination ?? null);
      } else if (tab === 'charging') {
        const { items, pagination } = await listSessionsPaginated({ page: 1, limit: 20 });
        setChargingItems(items);
        setChargingPagination(pagination ?? null);
      } else {
        const { items, pagination } = await listVehicleReservationsPaginated({ page: 1, limit: 20, status: 'all' });
        setVehicleItems(items);
        setVehiclePagination(pagination ?? null);
      }
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [tab]);

  useEffect(() => {
    load();
  }, [load]);

  const loadMore = async (kind) => {
    const pagination =
      kind === 'parking' ? parkingPagination : kind === 'charging' ? chargingPagination : vehiclePagination;
    if (!pagination?.hasNextPage || loadingMore) return;
    setLoadingMore(true);
    try {
      const nextPage = (pagination.page ?? 1) + 1;
      if (kind === 'parking') {
        const { items, pagination: nextMeta } = await listBookingsPaginated({ page: nextPage, limit: 20 });
        setParkingItems((prev) => {
          const seen = new Set(prev.map((p) => p.code));
          return [...prev, ...items.filter((i) => !seen.has(i.code))];
        });
        setParkingPagination(nextMeta ?? null);
      } else if (kind === 'charging') {
        const { items, pagination: nextMeta } = await listSessionsPaginated({ page: nextPage, limit: 20 });
        setChargingItems((prev) => {
          const seen = new Set(prev.map((s) => s.id));
          return [...prev, ...items.filter((i) => !seen.has(i.id))];
        });
        setChargingPagination(nextMeta ?? null);
      } else {
        const { items, pagination: nextMeta } = await listVehicleReservationsPaginated({
          page: nextPage,
          limit: 20,
          status: 'all',
        });
        setVehicleItems((prev) => {
          const seen = new Set(prev.map((v) => v.id));
          return [...prev, ...items.filter((i) => !seen.has(i.id))];
        });
        setVehiclePagination(nextMeta ?? null);
      }
    } finally {
      setLoadingMore(false);
    }
  };

  const filteredVehicles = vehicleItems.filter((v) => {
    if (listFilter === 'active') return isActiveVehicleReservation(v, now);
    if (listFilter === 'history') return !isActiveVehicleReservation(v, now);
    return true;
  });

  const filteredBookings = parkingItems.filter((b) => {
    if (listFilter === 'active') return isActiveBooking(b, now);
    if (listFilter === 'history') return !isActiveBooking(b, now);
    return true;
  });

  const filteredSessions = chargingItems.filter((s) => {
    if (listFilter === 'active') return isActiveChargingSession(s, now);
    if (listFilter === 'history') return !isActiveChargingSession(s, now);
    return true;
  });

  const parkingGroups = filteredBookings.reduce((acc, b) => {
    const st = bookingStatus(b, now);
    const key = st === 'PARKED' ? 'Active now' : dayName(b.start, now);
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
  } else if (tab === 'parking') {
    content = (
      <>
        <FilterRow value={listFilter} onChange={setListFilter} />
        {filteredBookings.length === 0 ? (
          <EmptyState icon={TABS.parking.icon} title="No parking bookings" hint="Reserve a parking space to see it here.">
            <Link
              to={EMPTY_ACTION.parking.to}
              className="rounded-full bg-hub-divider px-4 py-2 text-[13px] font-medium text-hub-ink active:bg-hub-neutral-pressed"
            >
              {EMPTY_ACTION.parking.label}
            </Link>
          </EmptyState>
        ) : (
          <>
            {Object.entries(parkingGroups).map(([day, list]) => (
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
                        badge={PARKING_BADGE[st] ?? ['neutral', st]}
                        onClick={() => navigate(`/student/parking/${b.code}`)}
                      />
                    );
                  })}
                </ul>
              </section>
            ))}
            {parkingPagination?.hasNextPage && (
              <Button variant="secondary" className="!h-10" loading={loadingMore} onClick={() => loadMore('parking')}>
                Load more
              </Button>
            )}
          </>
        )}
      </>
    );
  } else if (tab === 'charging') {
    content = (
      <>
        <FilterRow value={listFilter} onChange={setListFilter} />
        {filteredSessions.length === 0 ? (
          <EmptyState icon={TABS.charging.icon} title="No charging requests" hint="Reserve EV charging to see it here.">
            <Link
              to={EMPTY_ACTION.charging.to}
              className="rounded-full bg-hub-divider px-4 py-2 text-[13px] font-medium text-hub-ink active:bg-hub-neutral-pressed"
            >
              {EMPTY_ACTION.charging.label}
            </Link>
          </EmptyState>
        ) : (
          <>
            <Heading>{TABS.charging.heading}</Heading>
            <ul className="flex flex-col gap-3">
              {filteredSessions.map((s) => {
                const st = effectiveChargingStatus(s, now);
                return (
                  <Row
                    key={s.id}
                    icon="charger"
                    title={`Charger ${s.chargerCode}`}
                    subtitle={chargingSubtitle(s, st, now)}
                    badge={CHARGING_BADGE[st] ?? ['neutral', st]}
                    onClick={() => navigate(`/student/charging/${s.id}`)}
                  />
                );
              })}
            </ul>
            {chargingPagination?.hasNextPage && (
              <Button variant="secondary" className="!h-10" loading={loadingMore} onClick={() => loadMore('charging')}>
                Load more
              </Button>
            )}
          </>
        )}
      </>
    );
  } else {
    content = (
      <>
        <FilterRow value={listFilter} onChange={setListFilter} />
        {filteredVehicles.length === 0 ? (
          <EmptyState
            icon={TABS.vehicles.icon}
            title="No vehicle reservations"
            hint="Reserve a vehicle to see your holds and rides here."
          >
            <Link
              to={EMPTY_ACTION.vehicles.to}
              className="rounded-full bg-hub-divider px-4 py-2 text-[13px] font-medium text-hub-ink active:bg-hub-neutral-pressed"
            >
              {EMPTY_ACTION.vehicles.label}
            </Link>
          </EmptyState>
        ) : (
          <>
            <Heading>{TABS.vehicles.heading}</Heading>
            <ul className="flex flex-col gap-3">
              {filteredVehicles.map((v) => {
                const st = effectiveVehicleStatus(v, now);
                const label = v.vehicle ? `${vehicleType(v.vehicle).label} ${v.vehicle.code}` : 'Vehicle';
                return (
                  <Row
                    key={v.id}
                    icon="bike"
                    title={label}
                    subtitle={vehicleSubtitle(v, st)}
                    badge={VEHICLE_BADGE[st] ?? ['neutral', st]}
                    onClick={() => {
                      if (st === 'CONFIRMED') navigate(`/student/reservations/active?id=${v.id}`);
                      else if (st === 'CHECKED_IN') navigate('/student/trip');
                    }}
                  />
                );
              })}
            </ul>
            {vehiclePagination?.hasNextPage && (
              <Button variant="secondary" className="!h-10" loading={loadingMore} onClick={() => loadMore('vehicles')}>
                Load more
              </Button>
            )}
          </>
        )}
      </>
    );
  }

  return (
    <>
      <StudentTopBar title="Reservations" />
      <PageBody>
        <div className="flex gap-2">
          {Object.entries(TABS).map(([key, t]) => (
            <FilterChip
              key={key}
              icon={t.icon}
              active={tab === key}
              onClick={() => setParams({ tab: key }, { replace: true })}
            >
              {t.label}
            </FilterChip>
          ))}
        </div>
        {content}
      </PageBody>
    </>
  );
}
