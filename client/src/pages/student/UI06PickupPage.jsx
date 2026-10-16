import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import VehicleSummary from '../../components/student/VehicleSummary.jsx';
import Button from '../../components/ui/Button.jsx';
import Icon from '../../components/ui/Icon.jsx';
import TextField from '../../components/ui/TextField.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { fetchHubs, fetchVehicles, vehicleType } from '../../services/hubService.js';
import { getActiveHold, getActiveTrip, startTrip } from '../../services/reservationService.js';

const CODE_FORMAT = /^[A-Z]{2}-\d{3,}$/;
const MIN_BATTERY = 20;

async function verifyCode(code) {
  const [vehicles, hubs] = await Promise.all([fetchVehicles(), fetchHubs()]);
  const vehicle = vehicles.find((v) => v.code.toUpperCase() === code);
  if (!vehicle) return { kind: 'notFound' };

  const pickupHub = hubs.find((h) => h.id === vehicle.currentHubId) ?? { id: vehicle.currentHubId, name: 'Hub' };
  const hold = getActiveHold();
  const myHold = hold?.vehicle.id === vehicle.id ? hold : null;

  if (myHold && myHold.expiresAt <= Date.now()) return { kind: 'expired', vehicle, pickupHub };
  if (vehicle.status === 'RESERVED' && !myHold) return { kind: 'conflict', vehicle, pickupHub };
  if (vehicle.status === 'IN_USE') return { kind: 'inUse', vehicle, pickupHub };
  if (vehicle.status === 'MAINTENANCE') return { kind: 'incident', vehicle, pickupHub };
  if (vehicle.currentBatterySoc < MIN_BATTERY) return { kind: 'lowBattery', vehicle, pickupHub };
  if (!myHold && vehicle.status !== 'AVAILABLE') return { kind: 'incident', vehicle, pickupHub };

  startTrip({ vehicle, pickupHub });
  return { kind: myHold ? 'reservedPickup' : 'directPickup', vehicle, pickupHub };
}

const FAILURES = {
  conflict: {
    title: 'Vehicle is being held',
    body: () => 'Another student has an active reservation for this vehicle.',
    detail: () => 'Reserved by another student',
    tone: 'reserved',
    badge: 'Reserved',
    alert: 'Reserved by another student',
    primary: 'Enter another code',
  },
  inUse: {
    title: 'Vehicle already in use',
    body: () => 'This vehicle is currently part of another active trip.',
    detail: () => 'Currently in use',
    primary: 'Enter another code',
  },
  lowBattery: {
    title: 'Battery too low',
    body: (v) => `This vehicle has only ${v.currentBatterySoc}% battery and cannot be picked up.`,
    detail: (v) => `${v.currentBatterySoc}% battery · charging required`,
    alert: `Battery below ${MIN_BATTERY}%`,
    primary: 'Choose another vehicle',
    toHub: true,
  },
  incident: {
    title: 'Vehicle unavailable',
    body: () => 'A fault has been reported for this vehicle.',
    detail: () => 'Equipment incident reported',
    alert: 'Reported for repair',
    primary: 'Choose another vehicle',
    toHub: true,
  },
  expired: {
    title: 'Reservation expired',
    body: () => 'Your vehicle hold ended before the vehicle code was verified.',
    detail: () => 'Reservation no longer valid',
    alert: 'Reservation expired',
    primary: 'View available vehicles',
    toHub: true,
  },
};

function ErrorMark() {
  return (
    <div className="flex size-20 items-center justify-center rounded-full bg-hub-unavailable-bg font-display text-4xl font-semibold text-hub-unavailable">
      !
    </div>
  );
}

function TripStatusBar({ trip }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - trip.startedAt) / 1000));
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <div className="flex shrink-0 items-center gap-2.5 bg-hub-ink px-4 py-3 text-sm leading-[1.4] font-medium text-hub-surface">
      <span className="size-2.5 shrink-0 rounded-full bg-hub-available" />
      <span className="min-w-0 flex-1 truncate">Trip in progress · {trip.vehicle.code}</span>
      <span className="tabular-nums">{clock}</span>
    </div>
  );
}

export default function UI06PickupPage() {
  const navigate = useNavigate();
  const [code, setCode] = useState(() => getActiveHold()?.vehicle.code ?? '');
  const [formatError, setFormatError] = useState(false);
  const [result, setResult] = useState(null);
  const [verifying, setVerifying] = useState(false);

  const verify = async () => {
    const normalized = code.trim().toUpperCase();
    if (!CODE_FORMAT.test(normalized)) {
      setFormatError(true);
      return;
    }
    setVerifying(true);
    try {
      setResult({ code: normalized, ...(await verifyCode(normalized)) });
    } catch {
      setResult({ code: normalized, kind: 'error' });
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
          className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 pt-6 pb-4"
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

  const { kind, vehicle, pickupHub } = result;
  const label = vehicle ? `${vehicleType(vehicle).label} ${vehicle.code}` : '';
  const isSuccess = kind === 'reservedPickup' || kind === 'directPickup';
  const failure = FAILURES[kind];
  const trip = isSuccess ? getActiveTrip() : null;

  return (
    <>
      <StudentTopBar title="Pickup result" onBack={backToEntry} />
      <div className="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto px-4 pt-5 pb-4 text-center">
        {kind === 'error' && <Toast>Connection or server error</Toast>}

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
                : 'The vehicle was available and your trip has started.'}
            </p>
            <VehicleSummary vehicle={vehicle} tone="available" badge="Available" />
            <div className="flex w-full flex-col gap-2.5 rounded-[18px] border border-hub-border p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-hub-ink-muted">Pickup hub</span>
                <span className="leading-[1.3] font-medium text-hub-ink">{pickupHub.name}</span>
              </div>
            </div>
            <div className="flex w-full items-center gap-3 rounded-[20px] border border-hub-reserved p-4 text-left">
              <Icon name="charger" size={24} />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <p className="font-display text-base leading-[1.3] font-medium text-hub-ink">Charge if needed</p>
                <p className="text-xs text-hub-ink-muted">
                  {vehicle.currentBatterySoc}% battery. For a longer trip, request charging at a hub before the battery runs low.
                </p>
              </div>
            </div>
            {kind === 'directPickup' && (
              <div className="flex w-full items-center gap-3 rounded-[20px] border border-hub-primary-deep p-4 text-left">
                <Icon name="activity" size={24} />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <p className="font-display text-base leading-[1.3] font-medium text-hub-ink">Notifications on</p>
                  <p className="text-xs text-hub-ink-muted">We’ll notify you if battery drops below {MIN_BATTERY}%.</p>
                </div>
              </div>
            )}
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
            <p className="px-3.5 text-sm text-hub-ink-muted">{failure.body(vehicle)}</p>
            <VehicleSummary
              vehicle={vehicle}
              tone={failure.tone ?? 'unavailable'}
              badge={failure.badge ?? 'Unavailable'}
              detail={failure.detail(vehicle)}
            />
            {failure.alert && (
              <div className="flex w-full flex-col gap-1 rounded-[18px] bg-hub-unavailable-bg p-3.5 text-left">
                <p className="text-[13px] font-medium text-hub-unavailable">{failure.alert}</p>
                <p className="text-xs text-hub-ink-muted">Choose a different vehicle or enter another code.</p>
              </div>
            )}
            <div className="flex w-[300px] max-w-full flex-col gap-3">
              <Button onClick={() => (failure.toHub ? navigate(`/student/hub/${pickupHub.id}`) : backToEntry())}>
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
                : 'The server could not validate this code. Your reservation is unchanged.'}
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
