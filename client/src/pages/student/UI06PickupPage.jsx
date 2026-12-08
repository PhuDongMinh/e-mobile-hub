import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ReservationErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import VehicleSummary from '../../components/student/VehicleSummary.jsx';
import Button from '../../components/ui/Button.jsx';
import Icon from '../../components/ui/Icon.jsx';
import TextField from '../../components/ui/TextField.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { vehicleType } from '../../services/hubService.js';
// ADDED: Use accelerated simulation clock for pickup trip elapsed timer
import { simNowMs } from '../../services/clockService.js';
import { useNow } from '../../services/studentStore.js';
import {
  fetchActiveHold,
  getActiveHold,
  getDropoffHub,
  pickupVehicle,
} from '../../services/reservationService.js';
import { getActiveTrip, refreshActiveTripSummary } from '../../services/tripService.js';

const CODE_FORMAT = /^[A-Z]{2}-\d{3,}$/;

const FAILURES = {
  conflict: {
    title: 'Vehicle is being held',
    body: (msg) => msg || 'Another student has an active reservation for this vehicle.',
    tone: 'reserved',
    badge: 'Reserved',
    alert: 'Reserved by another student',
    primary: 'Enter another code',
  },
  inUse: {
    title: 'Vehicle already in use',
    body: (msg) => msg || 'This vehicle is currently part of another active trip.',
    primary: 'Enter another code',
  },
  lowBattery: {
    title: 'Battery too low',
    body: (msg) => msg || 'This vehicle battery is too low and cannot be picked up.',
    alert: 'Battery below safe pickup threshold',
    primary: 'Choose another vehicle',
    toSearch: true,
  },
  incident: {
    title: 'Vehicle unavailable',
    body: (msg) => msg || 'This vehicle is currently under maintenance or unavailable.',
    alert: 'Reported for maintenance',
    primary: 'Choose another vehicle',
    toSearch: true,
  },
  expired: {
    title: 'Reservation expired',
    body: (msg) => msg || 'Your vehicle hold ended before the vehicle code was verified.',
    alert: 'Reservation expired',
    primary: 'Find another vehicle',
    toSearch: true,
  },
  activeTripOrHold: {
    title: 'Active trip or hold exists',
    body: (msg) => msg || 'Complete your current active trip before picking up another vehicle.',
    alert: 'One active ride per user',
    primary: 'View active trip',
    toTrip: true,
  },
};

function mapPickupError(error) {
  const code = error?.code;
  const msg = error?.message;
  if (code === ReservationErrorCode.VEHICLE_NOT_FOUND || error?.status === 404) {
    return { kind: 'notFound', message: msg };
  }
  if (code === ReservationErrorCode.VEHICLE_ALREADY_IN_USE) {
    return { kind: 'inUse', message: msg };
  }
  if (code === ReservationErrorCode.VEHICLE_LOW_BATTERY) {
    return { kind: 'lowBattery', message: msg };
  }
  if (code === ReservationErrorCode.VEHICLE_UNDER_MAINTENANCE) {
    return { kind: 'incident', message: msg };
  }
  if (code === ReservationErrorCode.RESERVATION_EXPIRED) {
    return { kind: 'expired', message: msg };
  }
  if (code === ReservationErrorCode.ACTIVE_RESERVATION_EXISTS) {
    return { kind: 'activeTripOrHold', message: msg };
  }
  if (code === ReservationErrorCode.VEHICLE_NOT_AVAILABLE || error?.status === 409) {
    return { kind: 'conflict', message: msg };
  }
  return { kind: 'error', message: msg };
}

function ErrorMark() {
  return (
    <div className="flex size-20 items-center justify-center rounded-full bg-hub-unavailable-bg font-display text-4xl font-semibold text-hub-unavailable">
      !
    </div>
  );
}

function TripStatusBar({ trip }) {
  // CHANGED: Sync trip timer with accelerated simulation clock
  const now = useNow(1000);
  const startedMs = trip?.startedAtMs ?? simNowMs();
  const seconds = Math.max(0, Math.floor((now - startedMs) / 1000));
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <div className="flex shrink-0 items-center gap-2.5 bg-hub-ink px-4 py-3 text-sm leading-[1.4] font-medium text-hub-surface">
      <span className="size-2.5 shrink-0 rounded-full bg-hub-available" />
      <span className="min-w-0 flex-1 truncate">Trip in progress · {trip?.vehicle?.code}</span>
      <span className="tabular-nums">{clock}</span>
    </div>
  );
}

export default function UI06PickupPage() {
  const navigate = useNavigate();
  const [activeHold, setActiveHold] = useState(() => getActiveHold());
  const [code, setCode] = useState(() => getActiveHold()?.vehicle?.code ?? '');
  const [formatError, setFormatError] = useState(false);
  const [result, setResult] = useState(null);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    fetchActiveHold()
      .then((hold) => {
        setActiveHold(hold);
        if (hold?.vehicle?.code) {
          setCode((prev) => prev || hold.vehicle.code);
        }
      })
      .catch(() => {});
  }, []);

  const verify = async () => {
    const normalized = code.trim().toUpperCase();
    if (!CODE_FORMAT.test(normalized)) {
      setFormatError(true);
      return;
    }
    setVerifying(true);
    try {
      const pickupRes = await pickupVehicle({
        vehicleCode: normalized,
        reservationId: activeHold?.id ?? null,
        destinationHubId: getDropoffHub()?.id ?? activeHold?.destinationHub?.id ?? null,
      });
      await refreshActiveTripSummary({ force: true });
      setResult({
        code: normalized,
        kind: pickupRes.mode === 'DIRECT_WALK_UP' ? 'directPickup' : 'reservedPickup',
        vehicle: pickupRes.vehicle,
        pickupHub: pickupRes.pickupHub,
        chargingInterrupted: pickupRes.chargingInterrupted,
      });
    } catch (error) {
      setResult({ code: normalized, ...mapPickupError(error) });
    } finally {
      setVerifying(false);
    }
  };

  const backToEntry = () => setResult(null);

  if (!result) {
    return (
      <>
        <StudentTopBar title="Enter vehicle code" onBack={() => navigate(-1)} />
        <form
          className="hub-scroll flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 pt-6 pb-4"
          onSubmit={(e) => {
            e.preventDefault();
            verify();
          }}
          noValidate
        >
          <h2 className="font-display text-xl font-semibold text-hub-ink">Enter the code printed on the vehicle</h2>
          <p className="text-[13px] text-hub-ink-muted">
            {formatError ? 'Check the code and try again.' : 'The code is printed on the label on the vehicle, for example EB-2041.'}
          </p>
          <TextField
            label="VEHICLE CODE"
            name="vehicleCode"
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="Enter code, e.g. EB-2041"
            value={code}
            error={formatError ? 'Use the complete code, for example EB-2041' : undefined}
            onChange={(e) => {
              setCode(e.target.value);
              setFormatError(false);
            }}
          />
          <Button type="submit" loading={verifying}>
            Verify vehicle
          </Button>
        </form>
      </>
    );
  }

  const { kind, vehicle, pickupHub, chargingInterrupted, message } = result;
  const label = vehicle ? `${vehicleType(vehicle).label} ${vehicle.code}` : result.code;
  const isSuccess = kind === 'reservedPickup' || kind === 'directPickup';
  const failure = FAILURES[kind];
  const trip = isSuccess ? getActiveTrip() : null;
  const batterySoc = vehicle?.currentBatterySoc ?? vehicle?.battery ?? 0;

  return (
    <>
      <StudentTopBar title="Pickup result" onBack={backToEntry} />
      {/* CHANGED: apply hub-scroll thin scrollbar */}
      <div className="hub-scroll flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto px-4 pt-5 pb-4 text-center">
        {kind === 'error' && <Toast>{message || 'Connection or server error'}</Toast>}

        {isSuccess ? (
          <>
            <div className="flex size-20 items-center justify-center rounded-full bg-hub-map font-display text-4xl font-semibold text-hub-available">
              ✓
            </div>
            <h2 className="font-display text-[22px] font-semibold text-hub-ink">
              {kind === 'reservedPickup' ? 'Vehicle unlocked' : 'Pickup successful'}
            </h2>
            <p className="px-3.5 text-sm text-hub-ink-muted">
              {kind === 'reservedPickup'
                ? `Your reservation was verified. ${label} is ready to ride.`
                : `${label} was available and your walk-up trip has started.`}
            </p>
            {vehicle && <VehicleSummary vehicle={vehicle} tone="available" badge="In use" />}
            {pickupHub && (
              <div className="flex w-full flex-col gap-2.5 rounded-[18px] border border-hub-border p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-hub-ink-muted">Pickup hub</span>
                  <span className="leading-[1.3] font-medium text-hub-ink">{pickupHub.name}</span>
                </div>
              </div>
            )}
            {chargingInterrupted && (
              <div className="flex w-full items-center gap-3 rounded-[20px] border border-hub-primary-deep p-4 text-left">
                <Icon name="charger" size={24} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="font-display text-base leading-[1.3] font-medium text-hub-ink">Charging stopped for pickup</p>
                  <p className="text-xs text-hub-ink-muted">Fleet charging was automatically unplugged cleanly for your ride.</p>
                </div>
              </div>
            )}
            <div className="flex w-full items-center gap-3 rounded-[20px] border border-hub-reserved p-4 text-left">
              <Icon name="charger" size={24} />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <p className="font-display text-base leading-[1.3] font-medium text-hub-ink">Battery status</p>
                <p className="text-xs text-hub-ink-muted">
                  {batterySoc}% battery. Return the vehicle to a hub when finished or stop by a charger if needed.
                </p>
              </div>
            </div>
            <div className="flex w-[300px] max-w-full flex-col gap-3">
              <Button onClick={() => navigate('/student/trip')}>View active trip</Button>
              <Button variant="secondary" className="!h-11" onClick={() => navigate('/student/search')}>
                Done
              </Button>
            </div>
          </>
        ) : failure ? (
          <>
            <ErrorMark />
            <h2 className="font-display text-[22px] font-semibold text-hub-unavailable">{failure.title}</h2>
            <p className="px-3.5 text-sm text-hub-ink-muted">{failure.body(message)}</p>
            {failure.alert && (
              <div className="flex w-full flex-col gap-1 rounded-[18px] bg-hub-unavailable-bg p-3.5 text-left">
                <p className="text-[13px] font-medium text-hub-unavailable">{failure.alert}</p>
                <p className="text-xs text-hub-ink-muted">Code entered: {result.code}</p>
              </div>
            )}
            <div className="flex w-[300px] max-w-full flex-col gap-3">
              <Button
                onClick={() => {
                  if (failure.toTrip) navigate('/student/trip');
                  else if (failure.toSearch) navigate('/student/search');
                  else backToEntry();
                }}
              >
                {failure.primary}
              </Button>
              <Button variant="secondary" className="!h-11" onClick={() => navigate('/student/search')}>
                Back to Explore
              </Button>
            </div>
          </>
        ) : (
          <>
            <ErrorMark />
            <h2 className="font-display text-[22px] font-semibold text-hub-unavailable">
              {kind === 'notFound' ? 'Vehicle code not found' : 'Couldn’t verify vehicle'}
            </h2>
            <p className="px-3.5 text-sm text-hub-ink-muted">
              {kind === 'notFound'
                ? 'Check the code on the vehicle label and enter it again.'
                : message || 'The server could not validate this code. Your reservation is unchanged.'}
            </p>
            <div className="flex w-full items-start gap-3 rounded-[18px] bg-hub-map p-3.5 text-left">
              <Icon name="help" size={24} />
              <p className="text-[13px] text-hub-ink-muted">
                {kind === 'notFound' ? 'No vehicle matches this code.' : `Code ${result.code} could not be validated.`}
              </p>
            </div>
            <div className="flex w-[300px] max-w-full flex-col gap-3">
              {kind === 'notFound' ? (
                <Button onClick={backToEntry}>Enter code again</Button>
              ) : (
                <>
                  <Button loading={verifying} onClick={verify}>
                    Try again
                  </Button>
                  <Button variant="secondary" className="!h-11" onClick={backToEntry}>
                    Enter code manually
                  </Button>
                </>
              )}
            </div>
          </>
        )}
      </div>
      {trip && <TripStatusBar trip={trip} />}
    </>
  );
}
