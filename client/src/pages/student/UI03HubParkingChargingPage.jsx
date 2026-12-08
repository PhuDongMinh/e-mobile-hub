import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { HubServiceMode } from '@e-mobile-hub/shared/domain/enum';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import Icon from '../../components/ui/Icon.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import Toast from '../../components/ui/Toast.jsx';
import useSocketRefresh from '../../hooks/useSocketRefresh.js';
import {
  countLabel,
  fetchHubParkingChargingDetail,
  formatDistance,
  isHubOpen,
} from '../../services/hubService.js';
import { fmtWindow } from '../../utils/time.js';

const PARKING_ALLOCATION = { SHARED_ONLY: 'Shared', PRIVATE_ONLY: 'Private', FLEXIBLE: 'Flexible' };
const CHARGER_DOWN_STATUSES = new Set(['MAINTENANCE', 'FAULTED', 'OFFLINE']);

function isChargerDown(slot) {
  return Boolean(
    slot?.hasCharger && CHARGER_DOWN_STATUSES.has(String(slot.charger?.status ?? '').toUpperCase())
  );
}

function parkingSlotSubtitle(slot, withCharger) {
  const alloc = PARKING_ALLOCATION[slot.allocationType] ?? slot.allocationType;
  if (!slot.hasCharger) return `${alloc} • No charger`;
  const power = slot.charger?.maxPowerKw != null ? `${slot.charger.maxPowerKw} kW charger` : 'Charger';
  if (isChargerDown(slot)) {
    const raw = String(slot.charger?.status ?? 'UNAVAILABLE').toLowerCase();
    return `${alloc} • ${power} (${raw}${withCharger ? '' : ' — park only'})`;
  }
  return `${alloc} • ${power}`;
}

function ResourceRow({ icon, title, subtitle, tone, badge, onOpen }) {
  const content = (
    <>
      <Icon name={icon} size={24} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        <p className="truncate font-display text-base leading-[1.3] font-medium text-hub-ink">{title}</p>
        <p className="truncate text-xs leading-[1.3] font-medium text-hub-ink-muted">{subtitle}</p>
      </div>
      <StatusBadge tone={tone}>{badge}</StatusBadge>
    </>
  );
  const box = 'flex w-full items-center gap-3 rounded-[20px] border border-hub-border bg-hub-surface p-4';
  return (
    <li>
      {onOpen ? (
        <button type="button" onClick={onOpen} className={`${box} cursor-pointer active:bg-hub-divider`}>
          {content}
        </button>
      ) : (
        <div className={`${box} opacity-65`}>{content}</div>
      )}
    </li>
  );
}

function parseWindowParams(searchParams) {
  const startRaw = Number(searchParams.get('start'));
  const endRaw = Number(searchParams.get('end'));
  if (Number.isFinite(startRaw) && Number.isFinite(endRaw) && endRaw > startRaw) {
    return { start: startRaw, end: endRaw };
  }
  return null;
}

export default function UI03HubParkingChargingPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [searchParams] = useSearchParams();
  const mode = searchParams.get('mode') === HubServiceMode.CHARGE ? HubServiceMode.CHARGE : HubServiceMode.PARK;
  const isCharge = mode === HubServiceMode.CHARGE;

  const selectedWindow = useMemo(() => parseWindowParams(searchParams), [searchParams]);
  const [withCharger, setWithCharger] = useState(false);
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setStatus('loading');
    try {
      setData(await fetchHubParkingChargingDetail(id, selectedWindow));
      setStatus('ready');
    } catch {
      if (!silent) setStatus('error');
    }
  }, [id, selectedWindow]);

  useEffect(() => {
    load();
  }, [load]);

  useSocketRefresh(
    [
      SOCKET_EVENTS.PARKING_UPDATED,
      SOCKET_EVENTS.CHARGING_UPDATED,
      SOCKET_EVENTS.CHARGING_STATION_STATUS_CHANGED,
      SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED,
      SOCKET_EVENTS.HUB_RESOURCES_UPDATED,
      SOCKET_EVENTS.RESERVATION_CREATED,
      SOCKET_EVENTS.RESERVATION_CANCELLED,
    ],
    () => load({ silent: true })
  );

  const hub = data?.hub;
  const parkingSummary = data?.parkingSummary;
  const chargingSummary = data?.chargingSummary;

  const visibleParkingSpaces = useMemo(() => {
    const spaces = data?.parkingSpaces ?? [];
    if (withCharger) {
      return spaces.filter(
        (p) =>
          p.hasCharger &&
          !isChargerDown(p) &&
          p.isAvailableInWindow &&
          Boolean(p.charger?.isAvailableInWindow)
      );
    }
    return spaces.filter(
      (p) => p.isAvailableInWindow && (!p.hasCharger || isChargerDown(p))
    );
  }, [data, withCharger]);

  const chargers = useMemo(
    () => (data?.chargers ?? []).filter((c) => c.isAvailableInWindow),
    [data]
  );
  const items = isCharge ? chargers : visibleParkingSpaces;
  const location = [hub?.address, state?.distance != null && `${formatDistance(state.distance)} away`].filter(Boolean).join(' • ');

  const openParkingBooking = (slot) => {
    const query = new URLSearchParams({ hubId: id, slotId: slot.id });
    query.set('charging', withCharger && slot.hasCharger && !isChargerDown(slot) ? '1' : '0');
    if (selectedWindow) {
      query.set('start', String(selectedWindow.start));
      query.set('end', String(selectedWindow.end));
    }
    navigate(`/student/parking?${query}`);
  };

  const openChargingRequest = (charger) => {
    const query = new URLSearchParams({ hubId: id, chargerId: charger.id });
    if (selectedWindow) {
      query.set('start', String(selectedWindow.start));
      query.set('end', String(selectedWindow.end));
    }
    navigate(`/student/charging?${query}`);
  };

  return (
    <>
      <StudentTopBar
        title={hub?.name ?? (isCharge ? 'Charging stations' : 'Parking spaces')}
        onBack={() => navigate(-1)}
      />
      {/* CHANGED: apply hub-scroll thin scrollbar */}
      <div className="hub-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <section className="flex flex-col gap-2 rounded-[20px] border border-hub-border bg-hub-surface p-4">
          <h2 className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">
            {hub?.name ?? (status === 'loading' ? 'Loading…' : 'Hub')}
          </h2>
          {location && <p className="text-sm leading-[1.4] font-medium text-hub-ink-muted">{location}</p>}
          {hub && (
            <p className="text-xs leading-[1.3] font-medium text-hub-primary-deep">
              {isHubOpen(hub) ? 'Open now' : 'Closed'}
            </p>
          )}
          {selectedWindow && (
            <p className="flex items-center gap-1.5 text-xs font-medium text-hub-ink">
              <Icon name="activity" size={14} className="text-hub-primary-deep" />
              Window: {fmtWindow(selectedWindow.start, selectedWindow.end)}
            </p>
          )}
          {hub && (
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
              {isCharge ? (
                <>
                  <li className="flex items-center gap-1 text-xs leading-[1.3] font-medium text-hub-ink">
                    <Icon name="charger" size={14} />
                    {chargingSummary?.availableChargers ?? 0} / {chargingSummary?.totalChargers ?? 0} chargers available
                  </li>
                  <li className="flex items-center gap-1 text-xs leading-[1.3] font-medium text-hub-ink">
                    <Icon name="activity" size={14} />
                    Max {chargingSummary?.maxPowerKw ?? 0} kW
                  </li>
                </>
              ) : (
                <>
                  <li className="flex items-center gap-1 text-xs leading-[1.3] font-medium text-hub-ink">
                    <Icon name="parking" size={14} />
                    {countLabel(parkingSummary?.availableWithoutCharger ?? 0, 'without charger')}
                  </li>
                  <li className="flex items-center gap-1 text-xs leading-[1.3] font-medium text-hub-ink">
                    <Icon name="charger" size={14} />
                    {countLabel(parkingSummary?.availableWithCharger ?? 0, 'with charger')}
                  </li>
                  <li className="flex items-center gap-1 text-xs leading-[1.3] font-medium text-hub-ink">
                    <Icon name="reservations" size={14} />
                    {countLabel(parkingSummary?.totalSpaces ?? hub.totalParkingCapacity ?? 0, 'total space')}
                  </li>
                </>
              )}
            </ul>
          )}
        </section>

        {!isCharge && status === 'ready' && (
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-hub-border bg-hub-surface px-4 py-3 text-sm font-medium text-hub-ink">
            <span className="flex items-center gap-2">
              <Icon name="charger" size={18} className="text-hub-primary-deep" />
              With charger (bundle charging)
            </span>
            <input
              type="checkbox"
              checked={withCharger}
              onChange={(e) => setWithCharger(e.target.checked)}
              className="size-4 accent-hub-primary-deep"
            />
          </label>
        )}

        {status === 'error' ? (
          <>
            <h3 className="font-display text-base leading-[1.3] font-medium text-hub-ink">Hub resources unavailable</h3>
            <Toast>Couldn’t load live resource data</Toast>
            <div className="flex flex-col items-center gap-3 px-6 pt-7 pb-5 text-center">
              <div className="flex size-14 items-center justify-center rounded-full bg-hub-unavailable-bg font-display text-2xl font-semibold text-hub-unavailable">
                !
              </div>
              <p className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">Unable to load resources</p>
              <p className="text-sm text-hub-ink-muted">Check your connection and try again.</p>
              <Button size="sm" onClick={load}>
                Try again
              </Button>
            </div>
          </>
        ) : (
          <>
            <h3 className="font-display text-base leading-[1.3] font-medium text-hub-ink">
              {isCharge ? 'Charging stations' : withCharger ? 'Spaces with charger' : 'Parking spaces'}
            </h3>
            {status === 'ready' && items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-[20px] border border-hub-border bg-hub-surface px-6 py-8 text-center">
                <div className="flex size-12 items-center justify-center rounded-full bg-hub-divider text-hub-ink-muted">
                  <Icon name={isCharge ? 'charger' : 'parking'} size={24} />
                </div>
                <p className="font-display text-base leading-[1.3] font-semibold text-hub-ink">
                  {isCharge
                    ? 'No chargers available'
                    : withCharger
                      ? 'No charger-equipped spaces available'
                      : 'No parking spaces'}
                </p>
                <p className="text-sm text-hub-ink-muted">Try adjusting your schedule or choosing another hub.</p>
                <Link to="/student/search" className="mt-1 text-sm font-medium text-hub-primary-deep">
                  Back to search
                </Link>
              </div>
            ) : (
              <ul className="flex flex-col gap-3">
                {!isCharge &&
                  visibleParkingSpaces.map((p) => {
                    const chargerDown = isChargerDown(p);
                    const rowAvailable = withCharger
                      ? p.isAvailableInWindow && Boolean(p.charger?.isAvailableInWindow)
                      : p.isAvailableInWindow;
                    const badge = rowAvailable
                      ? 'Available'
                      : withCharger && chargerDown
                        ? 'Maintenance'
                        : 'Unavailable';

                    return (
                      <ResourceRow
                        key={p.id}
                        icon={p.hasCharger ? 'charger' : 'parking'}
                        title={p.slotNumber}
                        subtitle={parkingSlotSubtitle(p, withCharger)}
                        tone={rowAvailable ? 'available' : 'unavailable'}
                        badge={badge}
                        onOpen={rowAvailable ? () => openParkingBooking(p) : undefined}
                      />
                    );
                  })}
                {isCharge &&
                  chargers.map((c) => (
                    <ResourceRow
                      key={c.id}
                      icon="charger"
                      title={c.code}
                      subtitle={[
                        `${c.maxPowerKw} kW`,
                        c.model,
                        c.parkingSpace?.slotNumber ? `Bay ${c.parkingSpace.slotNumber}` : null,
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                      tone={c.isAvailableInWindow ? 'available' : 'unavailable'}
                      badge={c.isAvailableInWindow ? 'Available' : 'Busy'}
                      onOpen={c.isAvailableInWindow ? () => openChargingRequest(c) : undefined}
                    />
                  ))}
              </ul>
            )}
          </>
        )}
      </div>
    </>
  );
}
