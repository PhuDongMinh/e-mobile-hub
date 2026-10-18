import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import BatteryIndicator from '../../components/ui/BatteryIndicator.jsx';
import Button from '../../components/ui/Button.jsx';
import FilterChip from '../../components/ui/FilterChip.jsx';
import Icon from '../../components/ui/Icon.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { countLabel, fetchHubDetail, formatDistance, formatUpdated, isHubOpen, vehicleType } from '../../services/hubService.js';

const TABS = {
  vehicles: { label: 'Vehicles', icon: 'bike', heading: 'Available vehicles' },
  parking: { label: 'Parking', icon: 'parking', heading: 'Parking spaces' },
  charging: { label: 'Charging', icon: 'charger', heading: 'Charging ports' },
};

const EMPTY = {
  vehicles: { icon: 'bike', title: 'No vehicles available', hint: 'Try another hub or check again later.' },
  parking: { icon: 'parking', title: 'No parking spaces', hint: 'Try another hub or check again later.' },
  charging: { icon: 'charger', title: 'No charging ports', hint: 'Try another hub or check again later.' },
};

const VEHICLE_TONE = { AVAILABLE: 'available', RESERVED: 'reserved', CHARGING: 'charging' };
const PARKING_TONE = { AVAILABLE: 'available', RESERVED: 'reserved', OCCUPIED: 'unavailable', MAINTENANCE: 'unavailable' };
const PARKING_ALLOCATION = { SHARED_ONLY: 'Shared', PRIVATE_ONLY: 'Private', FLEXIBLE: 'Flexible' };
// /hubs/:id/charging answers available | charging | queued (uppercased in hubService); OPERATIONAL is the raw state value.
const CHARGER_TONE = { OPERATIONAL: 'available', AVAILABLE: 'available', CHARGING: 'charging', QUEUED: 'queued' };

const titleCase = (s) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

// onOpen is only passed for free slots/chargers: tapping them continues to UI08 / UI09 (docs/ui03-05.md §5.2, §6.2).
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
        <div className={box}>{content}</div>
      )}
    </li>
  );
}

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
      <div className="flex items-center justify-between">
        <span className="text-xs leading-[1.3] font-medium text-hub-ink-muted">{formatUpdated(vehicle.updatedAt)}</span>
        <Button size="sm" variant="secondary" onClick={onView}>
          View
        </Button>
      </div>
    </li>
  );
}

export default function UI03HubDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = TABS[searchParams.get('tab')] ? searchParams.get('tab') : 'vehicles';
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      setData(await fetchHubDetail(id));
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const hub = data?.hub;
  const availableVehicles = (data?.vehicles ?? []).filter((v) => v.status === 'AVAILABLE');
  const parking = data?.parking ?? [];
  const charging = data?.charging ?? [];
  const items = { vehicles: availableVehicles, parking, charging }[tab];

  const location = [hub?.address, state?.distance != null && `${formatDistance(state.distance)} away`].filter(Boolean).join(' • ');

  return (
    <>
      <StudentTopBar title={hub?.name ?? 'Hub detail'} onBack={() => navigate(-1)} />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <section className="flex flex-col gap-2 rounded-[20px] border border-hub-border bg-hub-surface p-4">
          <h2 className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">{hub?.name ?? (status === 'loading' ? 'Loading…' : 'Hub')}</h2>
          {location && <p className="text-sm leading-[1.4] font-medium text-hub-ink-muted">{location}</p>}
          {hub && (
            <p className="text-xs leading-[1.3] font-medium whitespace-pre text-hub-primary-deep">
              {`${isHubOpen(hub) ? 'Open now' : 'Closed'}  •  ${formatUpdated(hub.updatedAt)}`}
            </p>
          )}
          {hub && (
            <ul className="flex flex-wrap gap-2">
              <li className="flex items-center gap-1 text-xs leading-[1.3] font-medium text-hub-ink">
                <Icon name="bike" size={14} />
                {countLabel(availableVehicles.length, 'vehicle')}
              </li>
              <li className="flex items-center gap-1 text-xs leading-[1.3] font-medium text-hub-ink">
                <Icon name="charger" size={14} />
                {countLabel(charging.length, 'charger')}
              </li>
              <li className="flex items-center gap-1 text-xs leading-[1.3] font-medium text-hub-ink">
                <Icon name="parking" size={14} />
                {countLabel(hub.totalParkingCapacity, 'slot')}
              </li>
            </ul>
          )}
        </section>

        <div className="flex gap-2">
          {Object.entries(TABS).map(([key, t]) => (
            <FilterChip key={key} icon={t.icon} active={tab === key} onClick={() => setSearchParams({ tab: key }, { replace: true, state })}>
              {t.label}
            </FilterChip>
          ))}
        </div>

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
            <h3 className="font-display text-base leading-[1.3] font-medium text-hub-ink">{TABS[tab].heading}</h3>
            {status === 'ready' && items.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-6 pt-4 text-center">
                <div className="flex size-16 items-center justify-center rounded-full bg-hub-map text-hub-ink">
                  <Icon name={EMPTY[tab].icon} size={28} />
                </div>
                <p className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">{EMPTY[tab].title}</p>
                <p className="text-sm text-hub-ink-muted">{EMPTY[tab].hint}</p>
                <Link
                  to="/student/search"
                  className="rounded-full bg-hub-divider px-4 py-2 text-[13px] font-medium text-hub-ink active:bg-hub-neutral-pressed"
                >
                  View nearby hubs
                </Link>
              </div>
            ) : (
              <ul className="flex flex-col gap-3">
                {tab === 'vehicles' &&
                  availableVehicles.map((v) => (
                    <VehicleCard key={v.id} vehicle={v} onView={() => navigate(`/student/vehicle/${v.id}`)} />
                  ))}
                {tab === 'parking' &&
                  parking.map((p) => (
                    <ResourceRow
                      key={p.id}
                      icon="parking"
                      title={`Parking ${p.slotNumber}`}
                      subtitle={`${PARKING_ALLOCATION[p.allocationType] ?? 'Standard'} · ${titleCase(p.status)}`}
                      tone={PARKING_TONE[p.status] ?? 'unavailable'}
                      badge={titleCase(p.status)}
                      onOpen={
                        p.status === 'AVAILABLE'
                          ? () => navigate(`/student/parking?hubId=${id}&slotId=${p.id}`)
                          : undefined
                      }
                    />
                  ))}
                {tab === 'charging' &&
                  charging.map((c) => (
                    <ResourceRow
                      key={c.id}
                      icon="charger"
                      title={`Charger ${c.code}`}
                      subtitle={`${c.powerKw ?? c.maxPowerKw} kW · ${CHARGER_TONE[c.status] === 'available' ? 'Available now' : titleCase(c.status)}`}
                      tone={CHARGER_TONE[c.status] ?? 'unavailable'}
                      badge={CHARGER_TONE[c.status] === 'available' ? 'Available' : titleCase(c.status)}
                      onOpen={
                        CHARGER_TONE[c.status] === 'available'
                          ? () => navigate(`/student/charging?hubId=${id}&chargerId=${c.id}`)
                          : undefined
                      }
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
