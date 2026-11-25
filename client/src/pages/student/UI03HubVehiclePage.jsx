import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import BatteryIndicator from '../../components/ui/BatteryIndicator.jsx';
import Button from '../../components/ui/Button.jsx';
import Icon from '../../components/ui/Icon.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import Toast from '../../components/ui/Toast.jsx';
import useSocketRefresh from '../../hooks/useSocketRefresh.js';
import {
  countLabel,
  fetchHubVehiclesDetail,
  formatDistance,
  isHubOpen,
  vehicleType,
} from '../../services/hubService.js';
// ADDED: Check active vehicle hold / ongoing trip so students see a clear banner before trying to reserve a second vehicle
import { fetchActiveHold, getActiveHold } from '../../services/reservationService.js';
import { fetchActiveTrip, getActiveTrip } from '../../services/tripService.js';

const VEHICLE_TONE = { AVAILABLE: 'available', RESERVED: 'reserved', CHARGING: 'charging' };
const titleCase = (s) => (s ? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ') : '');

function VehicleCard({ vehicle, onView }) {
  const type = vehicleType(vehicle);
  return (
    <li className="flex w-full flex-col gap-3 rounded-[20px] border border-hub-border bg-hub-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <Icon name="bike" size={24} />
          <div className="flex min-w-0 flex-col gap-2 leading-[1.3] font-medium">
            <p className="truncate font-display text-base text-hub-ink">
              {type.label} {vehicle.code}
            </p>
            <p className="truncate text-xs text-hub-ink-muted">
              {type.label} • {vehicle.range != null ? `${vehicle.range} km range` : `${vehicle.totalDistanceKm} km ridden`}
            </p>
          </div>
        </div>
        <StatusBadge tone={VEHICLE_TONE[vehicle.status] ?? 'unavailable'}>{titleCase(vehicle.status)}</StatusBadge>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-sm leading-[1.4] font-medium text-hub-ink">Battery</span>
        <BatteryIndicator level={vehicle.battery ?? vehicle.currentBatterySoc} />
      </div>
      <div className="flex items-center justify-end">
        <Button size="sm" variant="secondary" onClick={onView}>
          View
        </Button>
      </div>
    </li>
  );
}

export default function UI03HubVehiclePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  // ADDED: Track student's active vehicle hold / ongoing trip
  const [activeHold, setActiveHold] = useState(getActiveHold);
  const [activeTrip, setActiveTrip] = useState(getActiveTrip);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setStatus('loading');
    try {
      const [detail, hold, trip] = await Promise.all([
        fetchHubVehiclesDetail(id),
        fetchActiveHold().catch(() => getActiveHold()),
        fetchActiveTrip().catch(() => getActiveTrip()),
      ]);
      setData(detail);
      setActiveHold(hold);
      setActiveTrip(trip);
      setStatus('ready');
    } catch {
      if (!silent) setStatus('error');
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  useSocketRefresh(
    [
      SOCKET_EVENTS.VEHICLE_STATUS_CHANGED,
      SOCKET_EVENTS.HUB_RESOURCES_UPDATED,
      SOCKET_EVENTS.RESERVATION_CREATED,
      SOCKET_EVENTS.RESERVATION_CANCELLED,
      SOCKET_EVENTS.TRIP_STARTED,
      SOCKET_EVENTS.TRIP_COMPLETED,
      SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED,
      SOCKET_EVENTS.CHARGING_POLICY_UPDATED,
    ],
    () => load({ silent: true })
  );

  const hub = data?.hub;
  const availableVehicles = (data?.vehicles ?? []).filter((v) => v.status === 'AVAILABLE');
  const location = [hub?.address, state?.distance != null && `${formatDistance(state.distance)} away`].filter(Boolean).join(' • ');

  return (
    <>
      <StudentTopBar title={hub?.name ?? 'Hub vehicles'} onBack={() => navigate(-1)} />
      {/* CHANGED: apply hub-scroll thin scrollbar to replace thick default scrollbar */}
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
          {hub && (
            <div className="flex items-center gap-1 text-xs leading-[1.3] font-medium text-hub-ink">
              <Icon name="bike" size={14} />
              {countLabel(availableVehicles.length, 'vehicle')} available
            </div>
          )}
        </section>

        {/* ADDED: Banner warning student when they already have an active hold or ongoing trip */}
        {(activeTrip || activeHold) && (
          <section className="flex flex-col gap-2 rounded-[20px] border border-hub-reserved bg-hub-surface p-4">
            <p className="text-sm leading-[1.4] font-medium text-hub-reserved">
              {activeTrip ? 'You have a trip in progress' : 'You already have an active vehicle hold'}
            </p>
            <p className="text-xs leading-[1.45] text-hub-ink-muted">
              {activeTrip
                ? `Return ${activeTrip.vehicle?.code ?? 'your current vehicle'} before reserving another vehicle.`
                : `Pick up or cancel ${activeHold.vehicle?.code ?? 'your held vehicle'} before reserving another vehicle.`}
            </p>
            <Button
              size="sm"
              className="w-fit"
              onClick={() => navigate(activeTrip ? '/student/trip' : '/student/reservations/active')}
            >
              {activeTrip ? 'View active trip' : 'View active reservation'}
            </Button>
          </section>
        )}

        {status === 'error' ? (
          <>
            <h3 className="font-display text-base leading-[1.3] font-medium text-hub-ink">Vehicles unavailable</h3>
            <Toast>Couldn’t load live vehicle data</Toast>
            <div className="flex flex-col items-center gap-3 px-6 pt-7 pb-5 text-center">
              <div className="flex size-14 items-center justify-center rounded-full bg-hub-unavailable-bg font-display text-2xl font-semibold text-hub-unavailable">
                !
              </div>
              <p className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">Unable to load vehicles</p>
              <p className="text-sm text-hub-ink-muted">Check your connection and try again.</p>
              <Button size="sm" onClick={load}>
                Try again
              </Button>
            </div>
          </>
        ) : (
          <>
            <h3 className="font-display text-base leading-[1.3] font-medium text-hub-ink">Available vehicles</h3>
            {status === 'ready' && availableVehicles.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-[20px] border border-hub-border bg-hub-surface px-6 py-8 text-center">
                <div className="flex size-12 items-center justify-center rounded-full bg-hub-divider text-hub-ink-muted">
                  <Icon name="bike" size={24} />
                </div>
                <p className="font-display text-base leading-[1.3] font-semibold text-hub-ink">No vehicles available</p>
                <p className="text-sm text-hub-ink-muted">Try another hub or check again later.</p>
                <Link to="/student/search" className="mt-1 text-sm font-medium text-hub-primary-deep">
                  Back to search
                </Link>
              </div>
            ) : (
              <ul className="flex flex-col gap-3">
                {availableVehicles.map((v) => (
                  <VehicleCard
                    key={v.id}
                    vehicle={v}
                    onView={() => navigate(`/student/vehicle/${v.id}`, { state: { vehicle: v, hub } })}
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
