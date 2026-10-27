import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import readyCheck from '../../assets/figma/ready-check.svg';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import VehicleSummary from '../../components/student/VehicleSummary.jsx';
import BatteryIndicator from '../../components/ui/BatteryIndicator.jsx';
import BottomSheet from '../../components/ui/BottomSheet.jsx';
import Button from '../../components/ui/Button.jsx';
import Icon from '../../components/ui/Icon.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { getSession } from '../../services/authService.js';
import { distanceMeters, fetchHubResources, formatDistance, formatUpdated, vehicleType } from '../../services/hubService.js';
import { HOLD_MINUTES, getDestination, getDropoffHub, reserveVehicle } from '../../services/reservationService.js';

const VEHICLE_TONE = { AVAILABLE: 'available', RESERVED: 'reserved', CHARGING: 'charging' };
const titleCase = (s) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

function FactRow({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm leading-[1.4] font-medium">
      <span className="text-hub-ink-muted">{label}</span>
      <span className="truncate text-right text-hub-ink">{children}</span>
    </div>
  );
}

function SheetRow({ label, children }) {
  return (
    <div className="flex items-center justify-between text-[13px]">
      <span className="text-hub-ink-muted">{label}</span>
      <span className="font-medium text-hub-ink">{children}</span>
    </div>
  );
}

function nearestHub(hubs, point) {
  if (!point || hubs.length === 0) return null;
  return hubs.reduce((best, hub) => {
    const d = distanceMeters(point, { lat: hub.latitude, lng: hub.longitude });
    return !best || d < best.d ? { hub, d } : best;
  }, null).hub;
}

export default function UI04VehicleDetailReservePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [sheet, setSheet] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      setData(await fetchHubResources());
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const vehicle = data?.vehicles.find((v) => v.id === id);
  const pickupHub = data?.hubs.find((h) => h.id === vehicle?.currentHubId);
  const destination = getDestination();
  const pickedDropoff = getDropoffHub();
  const destinationHub =
    (data && (data.hubs.find((h) => h.id === pickedDropoff?.id) ?? nearestHub(data.hubs, destination))) ?? pickupHub;
  const type = vehicle ? vehicleType(vehicle) : null;
  const isAvailable = vehicle?.status === 'AVAILABLE';

  const tripDistance =
    pickupHub && destinationHub
      ? distanceMeters({ lat: pickupHub.latitude, lng: pickupHub.longitude }, { lat: destinationHub.latitude, lng: destinationHub.longitude })
      : null;
  const freeSpaces = data?.parking.filter((p) => p.hubId === destinationHub?.id && p.status === 'AVAILABLE') ?? [];
  const destinationChargers = data?.charging.filter((c) => c.hubId === destinationHub?.id && c.status === 'OPERATIONAL') ?? [];

  const confirm = async () => {
    const session = getSession();
    if (!session?.user) {
      navigate('/login');
      return;
    }
    setSubmitting(true);
    try {
      await reserveVehicle({ userId: session.user.id, vehicle, pickupHub, destinationHub });
      navigate('/student/reservations/active', { replace: true });
    } catch (error) {
      setSheet(error.status ? 'conflict' : 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (status !== 'ready' || !vehicle) {
    return (
      <>
        <StudentTopBar title="Vehicle details" onBack={() => navigate(-1)} />
        <div className="flex flex-1 flex-col gap-3 p-4">
          {status === 'loading' && <p className="text-sm text-hub-ink-muted">Loading vehicle…</p>}
          {status === 'error' && (
            <>
              <Toast>Couldn’t load vehicle details</Toast>
              <Button onClick={load}>Try again</Button>
            </>
          )}
          {status === 'ready' && <p className="text-sm text-hub-ink-muted">This vehicle no longer exists.</p>}
        </div>
      </>
    );
  }

  return (
    <>
      <StudentTopBar title="Vehicle details" onBack={() => navigate(-1)} />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <section className="flex flex-col gap-3 rounded-[20px] bg-hub-map p-4">
          <div className="flex h-16 items-center justify-between bg-hub-surface">
            <div className="flex size-16 items-center justify-center rounded-full bg-hub-surface">
              <Icon name="bike" size={32} />
            </div>
            <span className="pr-1">
              <StatusBadge tone={VEHICLE_TONE[vehicle.status] ?? 'unavailable'}>{titleCase(vehicle.status)}</StatusBadge>
            </span>
          </div>
          <h2 className="font-display text-2xl leading-[1.2] font-semibold text-hub-ink">
            {type.label} {vehicle.code}
          </h2>
          <p className="text-sm leading-[1.4] font-medium text-hub-ink-muted">
            Shared {type.label.toLowerCase()} • {isAvailable ? 'Ready' : titleCase(vehicle.status)} at {pickupHub?.name ?? 'hub'}
          </p>
        </section>

        <section className="flex flex-col gap-3 rounded-[20px] border border-hub-border p-4">
          <h3 className="font-display text-base leading-[1.3] font-medium text-hub-ink">Vehicle status</h3>
          <div className="flex items-center justify-between">
            <span className="text-sm leading-[1.4] font-medium text-hub-ink">Battery</span>
            <BatteryIndicator level={vehicle.currentBatterySoc} />
          </div>
          <div className="flex flex-col gap-2">
            <FactRow label="Distance ridden">{vehicle.totalDistanceKm} km</FactRow>
            <FactRow label="Current hub">{pickupHub?.name ?? '—'}</FactRow>
            <FactRow label="Last updated">{formatUpdated(vehicle.updatedAt).replace('Updated ', '')}</FactRow>
          </div>
        </section>

        <section className="flex flex-col gap-3 rounded-[20px] border border-hub-border p-4">
          <h3 className="font-display text-base leading-[1.3] font-medium text-hub-ink">Destination hub</h3>
          <div className="flex flex-col gap-2">
            <FactRow label="Hub">{destinationHub?.name ?? '—'}</FactRow>
            <FactRow label="Trip distance">{tripDistance != null ? formatDistance(tripDistance) : '—'}</FactRow>
            <FactRow label="Parking spaces">{freeSpaces.length ? freeSpaces.map((p) => p.slotNumber).join(', ') : 'None free'}</FactRow>
            <FactRow label="Charging ports">{destinationChargers.length ? destinationChargers.map((c) => c.code).join(', ') : 'None available'}</FactRow>
          </div>
          {!destination && <p className="text-xs text-hub-ink-muted">Search a destination on Explore to pick a destination hub.</p>}
        </section>

        {isAvailable && (
          <section className="flex items-center gap-3 rounded-[20px] border border-hub-primary-deep p-4">
            <img src={readyCheck} alt="" width="24" height="24" className="shrink-0" />
            <div className="flex flex-col gap-2">
              <p className="font-display text-base leading-[1.3] font-medium text-hub-ink">Ready to ride</p>
              <p className="text-xs text-hub-ink-muted">Battery, lock and sensors passed the latest check.</p>
            </div>
          </section>
        )}

        <div className="flex flex-col items-center gap-2">
          <Button className="!h-12" disabled={!isAvailable} onClick={() => setSheet('confirm')}>
            {isAvailable ? 'Reserve' : 'Không khả dụng'}
          </Button>
          <p className="text-center text-xs text-hub-ink-muted">The vehicle will be held for 10–15 minutes.</p>
          <Link to={`/student/incidents?vehicleId=${vehicle.id}`} className="text-sm leading-[1.4] font-medium text-hub-primary-deep">
            Report an issue
          </Link>
        </div>
      </div>

      <BottomSheet open={Boolean(sheet)} onClose={() => setSheet(null)} labelledBy="reserve-sheet-title">
        {sheet === 'conflict' ? (
          <>
            <h2 id="reserve-sheet-title" className="font-display text-xl font-semibold text-hub-ink">
              Vehicle no longer available
            </h2>
            <p className="text-[13px] text-hub-ink-muted">Another student reserved this vehicle a moment ago.</p>
            <VehicleSummary vehicle={vehicle} tone="unavailable" badge="Unavailable" />
            <div className="flex flex-col gap-1 rounded-[18px] bg-hub-unavailable-bg p-3.5">
              <p className="text-[13px] font-medium text-hub-unavailable">Someone reserved it first</p>
              <p className="text-xs text-hub-ink-muted">Availability changed before the reservation could be confirmed.</p>
            </div>
            <Button onClick={() => navigate(pickupHub ? `/student/hub/${pickupHub.id}` : '/student/search')}>Choose another vehicle</Button>
            <Button
              variant="secondary"
              className="!h-11"
              onClick={() => {
                setSheet(null);
                load();
              }}
            >
              Back to vehicle
            </Button>
          </>
        ) : (
          <>
            <h2 id="reserve-sheet-title" className="font-display text-xl font-semibold text-hub-ink">
              Confirm reservation
            </h2>
            {sheet === 'error' ? (
              <Toast>Connection lost — reservation not created</Toast>
            ) : (
              <p className="text-[13px] text-hub-ink-muted">Review the vehicle and pickup details before confirming.</p>
            )}
            <VehicleSummary vehicle={vehicle} tone="available" badge="Available" />
            <SheetRow label="Pickup hub">{pickupHub?.name}</SheetRow>
            <SheetRow label="Hold duration">{HOLD_MINUTES} minutes</SheetRow>
            <Button loading={submitting} onClick={confirm}>
              {sheet === 'error' ? 'Try again' : 'Confirm reservation'}
            </Button>
            <Button variant="secondary" className="!h-11" onClick={() => setSheet(null)}>
              Cancel
            </Button>
          </>
        )}
      </BottomSheet>
    </>
  );
}
