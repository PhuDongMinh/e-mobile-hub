import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ReservationErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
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
import {
  distanceMeters,
  fetchHubParkingChargingDetail,
  fetchHubs,
  fetchVehicleDetail,
  formatDistance,
  vehicleType,
} from '../../services/hubService.js';
// CHANGED: Also check active hold / ongoing trip upfront so Reserve is blocked clearly instead of failing after confirmation
import {
  HOLD_MINUTES,
  fetchActiveHold,
  getActiveHold,
  getDestination,
  getDropoffHub,
  reserveVehicle,
} from '../../services/reservationService.js';
import { fetchActiveTrip, getActiveTrip } from '../../services/tripService.js';

const VEHICLE_TONE = { AVAILABLE: 'available', RESERVED: 'reserved', CHARGING: 'charging' };
const titleCase = (s) => (s ? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ') : '');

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
  const [vehicle, setVehicle] = useState(null);
  const [hubs, setHubs] = useState([]);
  const [destDetail, setDestDetail] = useState(null);
  const [status, setStatus] = useState('loading');
  const [sheet, setSheet] = useState(null);
  const [conflictInfo, setConflictInfo] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  // ADDED: Track student's active hold or ongoing trip
  const [activeHold, setActiveHold] = useState(getActiveHold);
  const [activeTrip, setActiveTrip] = useState(getActiveTrip);

  const [destination] = useState(getDestination);
  const [pickedDropoff] = useState(getDropoffHub);
  const pickedDropoffId = pickedDropoff?.id ?? null;

  const load = useCallback(async () => {
    setStatus((prev) => (prev === 'ready' ? prev : 'loading'));
    try {
      const [hubList, vehicleData, hold, trip] = await Promise.all([
        fetchHubs(),
        fetchVehicleDetail(id, pickedDropoffId),
        fetchActiveHold().catch(() => getActiveHold()),
        fetchActiveTrip().catch(() => getActiveTrip()),
      ]);
      setHubs(hubList);
      setVehicle(vehicleData);
      setActiveHold(hold);
      setActiveTrip(trip);
      const pickup = hubList.find((h) => h.id === vehicleData?.currentHubId);
      const destHub =
        hubList.find((h) => h.id === pickedDropoffId) ?? nearestHub(hubList, destination) ?? pickup;
      if (destHub?.id) {
        const detail = await fetchHubParkingChargingDetail(destHub.id).catch(() => null);
        setDestDetail(detail);
      }
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [id, pickedDropoffId, destination]);

  useEffect(() => {
    load();
  }, [load]);

  const pickupHub = useMemo(
    () => hubs.find((h) => h.id === vehicle?.currentHubId) ?? null,
    [hubs, vehicle?.currentHubId]
  );
  const destinationHub = useMemo(
    () =>
      hubs.find((h) => h.id === pickedDropoff?.id) ??
      nearestHub(hubs, destination) ??
      pickupHub,
    [hubs, pickedDropoff?.id, destination, pickupHub]
  );

  const type = vehicle ? vehicleType(vehicle) : null;
  const isAvailable = vehicle?.status === 'AVAILABLE';
  const batterySoc = vehicle?.battery ?? vehicle?.currentBatterySoc ?? 0;
  const tripEstimate = vehicle?.tripEstimate ?? null;
  const batteryInsufficient = Boolean(tripEstimate && !tripEstimate.isBatterySufficient);

  const tripDistance = tripEstimate
    ? tripEstimate.estimatedDistanceKm * 1000
    : pickupHub && destinationHub
      ? distanceMeters(
          { lat: pickupHub.latitude, lng: pickupHub.longitude },
          { lat: destinationHub.latitude, lng: destinationHub.longitude }
        )
      : null;

  const freeSpaces = (destDetail?.parkingSpaces ?? []).filter((p) => p.isAvailableInWindow);
  const destinationChargers = (destDetail?.chargers ?? []).filter((c) => c.isAvailableInWindow);

  const confirm = async () => {
    const session = getSession();
    if (!session?.user) {
      navigate('/login');
      return;
    }
    setSubmitting(true);
    try {
      const hold = await reserveVehicle({
        vehicleId: vehicle.id,
        pickupHubId: pickupHub.id,
        destinationHubId: destinationHub.id,
      });
      navigate('/student/reservations/active', { replace: true, state: { hold } });
    } catch (error) {
      if (error?.code === ReservationErrorCode.ACTIVE_RESERVATION_EXISTS) {
        setConflictInfo({
          title: 'Active hold or trip already exists',
          subtitle: 'Finish or cancel your current vehicle hold/trip before reserving another vehicle.',
          primaryLabel: activeTrip ? 'View active trip' : 'View active reservation',
          primaryTo: activeTrip ? '/student/trip' : '/student/reservations/active',
          // ADDED: Keep vehicle badge as Available since the vehicle itself is not taken
          vehicleTone: 'available',
          vehicleBadge: 'Available',
        });
        setSheet('conflict');
      } else if (error?.status) {
        setConflictInfo({
          title: 'Vehicle cannot be reserved',
          subtitle: error.message || 'Availability changed before the reservation could be confirmed.',
          primaryLabel: 'Choose another vehicle',
          primaryTo: pickupHub ? `/student/hub/${pickupHub.id}/vehicle` : '/student/search',
          vehicleTone: 'unavailable',
          vehicleBadge: 'Unavailable',
        });
        setSheet('conflict');
      } else {
        setSheet('error');
      }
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
      {/* CHANGED: apply hub-scroll thin scrollbar */}
      <div className="hub-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <section className="flex flex-col gap-3 rounded-[20px] bg-hub-map p-4">
          {/* CHANGED: remove stray bg-hub-surface bar inside rounded card */}
          <div className="flex h-16 items-center justify-between">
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
            <BatteryIndicator level={batterySoc} />
          </div>
          <div className="flex flex-col gap-2">
            <FactRow label="Distance ridden">{vehicle.totalDistanceKm} km</FactRow>
            <FactRow label="Current hub">{pickupHub?.name ?? '—'}</FactRow>
          </div>
        </section>

        <section className="flex flex-col gap-3 rounded-[20px] border border-hub-border p-4">
          <h3 className="font-display text-base leading-[1.3] font-medium text-hub-ink">Destination hub</h3>
          <div className="flex flex-col gap-2">
            <FactRow label="Hub">{destinationHub?.name ?? '—'}</FactRow>
            <FactRow label="Trip distance">{tripDistance != null ? formatDistance(tripDistance) : '—'}</FactRow>
            {tripEstimate && (
              <FactRow label="Estimated battery needed">{tripEstimate.requiredBatterySoc}%</FactRow>
            )}
            <FactRow label="Parking spaces">
              {freeSpaces.length ? freeSpaces.slice(0, 4).map((p) => p.slotNumber).join(', ') : 'None free'}
            </FactRow>
            <FactRow label="Charging ports">
              {destinationChargers.length ? destinationChargers.slice(0, 4).map((c) => c.code).join(', ') : 'None available'}
            </FactRow>
          </div>
          {!destination && <p className="text-xs text-hub-ink-muted">Search a destination on Explore to pick a destination hub.</p>}
        </section>

        {batteryInsufficient && (
          <Toast>
            Battery too low for this trip ({batterySoc}% available, needs at least {tripEstimate.requiredBatterySoc}%).
          </Toast>
        )}

        {isAvailable && !batteryInsufficient && (
          <section className="flex items-center gap-3 rounded-[20px] border border-hub-primary-deep p-4">
            <img src={readyCheck} alt="" width="24" height="24" className="shrink-0" />
            <div className="flex flex-col gap-2">
              <p className="font-display text-base leading-[1.3] font-medium text-hub-ink">Ready to ride</p>
              <p className="text-xs text-hub-ink-muted">Battery, lock and sensors passed the latest check.</p>
            </div>
          </section>
        )}

        {/* ADDED: Block reserving a second vehicle upfront with direct link to current hold/trip */}
        {(activeTrip || activeHold) && (
          <section className="flex flex-col gap-2 rounded-[20px] border border-hub-reserved bg-hub-surface p-4">
            <p className="text-sm leading-[1.4] font-medium text-hub-reserved">
              {activeTrip ? 'Active trip in progress' : 'Active reservation already exists'}
            </p>
            <p className="text-xs leading-[1.45] text-hub-ink-muted">
              {activeTrip
                ? 'Return your current vehicle before reserving another one.'
                : 'Pick up or cancel your current held vehicle before reserving another one.'}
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

        <div className="flex flex-col items-center gap-2">
          <Button
            className="!h-12"
            disabled={!isAvailable || batteryInsufficient || Boolean(activeTrip || activeHold)}
            onClick={() => setSheet('confirm')}
          >
            {!isAvailable
              ? 'Unavailable'
              : activeTrip
                ? 'Return current trip first'
                : activeHold
                  ? 'Active reservation exists'
                  : batteryInsufficient
                    ? 'Insufficient battery'
                    : 'Reserve'}
          </Button>
          <p className="text-center text-xs text-hub-ink-muted">The vehicle will be held for 15 minutes.</p>
          <Link to={`/student/incidents?vehicleId=${vehicle.id}`} className="text-sm leading-[1.4] font-medium text-hub-primary-deep">
            Report an issue
          </Link>
        </div>
      </div>

      <BottomSheet open={Boolean(sheet)} onClose={() => setSheet(null)} labelledBy="reserve-sheet-title">
        {sheet === 'conflict' ? (
          <>
            <h2 id="reserve-sheet-title" className="font-display text-xl font-semibold text-hub-ink">
              {conflictInfo?.title ?? 'Vehicle no longer available'}
            </h2>
            <p className="text-[13px] text-hub-ink-muted">{conflictInfo?.subtitle}</p>
            <VehicleSummary
              vehicle={vehicle}
              tone={conflictInfo?.vehicleTone ?? 'unavailable'}
              badge={conflictInfo?.vehicleBadge ?? 'Unavailable'}
            />
            <Button onClick={() => navigate(conflictInfo?.primaryTo ?? '/student/search')}>
              {conflictInfo?.primaryLabel ?? 'Choose another vehicle'}
            </Button>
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
            <SheetRow label="Destination hub">{destinationHub?.name}</SheetRow>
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
