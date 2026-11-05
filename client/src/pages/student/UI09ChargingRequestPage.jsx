import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { NoteCard, PageBody, PageHeading } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import FilterChip from '../../components/ui/FilterChip.jsx';
import Icon from '../../components/ui/Icon.jsx';
import SelectField from '../../components/ui/SelectField.jsx';
import TextField from '../../components/ui/TextField.jsx';
import Toast from '../../components/ui/Toast.jsx';
import {
  PortTakenError,
  TARGET_BATTERY,
  chargingContext,
  openSessions,
  previewCharging,
  submitCharging,
} from '../../services/chargingService.js';
import { fetchHubResources } from '../../services/hubService.js';
import { bookingStatus, getBooking } from '../../services/parkingService.js';
import { useNow } from '../../services/studentStore.js';
import { tripBattery, vehicleLabel } from '../../services/tripService.js';
import { fmtTime, timeToday } from '../../utils/time.js';

function NotAtHub({ onBack }) {
  const navigate = useNavigate();
  return (
    <>
      <StudentTopBar title="Request charging" onBack={onBack} />
      <PageBody>
        <PageHeading title="Request charging" />
        <div className="flex flex-col items-center gap-3 rounded-[20px] bg-hub-map px-5 py-8 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-hub-surface text-hub-ink">
            <Icon name="charger" size={26} />
          </span>
          <p className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">Your vehicle isn’t at a hub yet</p>
          <p className="text-[13px] leading-[1.5] text-hub-ink-muted">
            Charging requests open once your vehicle checks in, so the queue uses your real battery level. Planning ahead? Book an EV space with
            charging.
          </p>
        </div>
        <Button className="!h-[42px]" onClick={() => navigate('/student/parking?charging=1')}>
          Book an EV space with charging
        </Button>
        <Button variant="secondary" className="!h-[42px]" onClick={() => navigate('/student/search')}>
          Back to Explore
        </Button>
      </PageBody>
    </>
  );
}

// 24 — Charging Request (Default · Validation Error · From Booking · Not At Hub).
export default function UI09ChargingRequestPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const now = useNow(30 * 1000);
  const [openedAt] = useState(Date.now);

  // The vehicle that can charge: a parked private EV (booking checked in) or the shared vehicle of the trip.
  const context = useMemo(() => {
    const ctx = chargingContext();
    const fromParam = params.get('booking') ? getBooking(params.get('booking')) : null;
    const booking = fromParam && bookingStatus(fromParam) === 'PARKED' ? fromParam : ctx.booking;
    return { booking, trip: ctx.trip };
  }, [params]);

  const [source, setSource] = useState(context.booking ? 'MY_EV' : 'HUB_VEHICLE');
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [hubId, setHubId] = useState(
    params.get('hubId') ?? context.trip?.destinationHub?.id ?? context.trip?.pickupHub.id ?? context.booking?.hubId ?? '',
  );
  const [battery, setBattery] = useState(context.booking?.batteryNow != null ? String(context.booking.batteryNow) : '');
  const [leaveBy, setLeaveBy] = useState(context.booking?.leaveBy ?? '');
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [connectionError, setConnectionError] = useState(false);

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const resources = await fetchHubResources();
      setData({ hubs: resources.hubs, chargers: resources.charging });
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!context.booking && !context.trip) return <NotAtHub onBack={() => navigate(-1)} />;

  const isMyEv = source === 'MY_EV';
  const activeHubId = isMyEv ? context.booking.hubId : hubId || data?.hubs[0]?.id;
  const hub = data?.hubs.find((h) => h.id === activeHubId) ?? null;
  const vehicleText = isMyEv ? `Your EV · space ${context.booking.slotNumber}` : vehicleLabel(context.trip.vehicle);
  const batteryValue = isMyEv ? (battery === '' ? null : Number(battery)) : tripBattery(context.trip, now);
  const leave = timeToday(leaveBy, now);

  const batteryError =
    batteryValue == null || !Number.isInteger(batteryValue) || batteryValue < 0 || batteryValue > 100
      ? 'Enter your battery level (0–100%).'
      : batteryValue >= TARGET_BATTERY
        ? `Charging is offered below ${TARGET_BATTERY}%.`
        : null;
  const leaveError = !leave ? 'Enter the time you plan to leave.' : leave <= now ? 'Choose a leave-by time later than now.' : null;
  const errors = submitted ? { battery: batteryError, leaveBy: leaveError } : {};
  const valid = !batteryError && !leaveError;

  // One open request per vehicle.
  const existing = openSessions(now).find((s) => (isMyEv ? s.bookingCode === context.booking.code : s.vehicleLabel === vehicleText && !s.bookingCode));
  const preview =
    hub && valid ? previewCharging({ hub, chargers: data.chargers, battery: batteryValue, leaveBy, preferredChargerId: params.get('chargerId'), now }) : null;
  const fromBooking = isMyEv && context.booking.needCharging;

  const submit = async () => {
    setSubmitted(true);
    setConnectionError(false);
    if (!valid || !hub || existing) return;
    setSubmitting(true);
    try {
      const session = await submitCharging({
        hub,
        hubs: data.hubs,
        chargers: data.chargers,
        source,
        vehicleLabel: vehicleText,
        bookingCode: isMyEv ? context.booking.code : null,
        battery: batteryValue,
        leaveBy,
        preferredChargerId: params.get('chargerId'),
      });
      if (session.status === 'REJECTED') {
        navigate(`/student/charging/${session.id}`, { replace: true });
        return;
      }
      navigate('/student/result', {
        replace: true,
        state: {
          kind: 'charging',
          outcome: 'success',
          heading: 'Charging request submitted',
          body:
            session.status === 'CONFIRMED'
              ? `Charger ${session.chargerCode} is confirmed for ${fmtTime(session.assignedAt)}.`
              : `You are number ${session.queuePosition} at Charger ${session.chargerCode} · estimated start ${fmtTime(session.queuedUntil)}.`,
          note: 'You can review the details at any time.',
          primary: { label: 'View charging session', to: `/student/charging/${session.id}` },
        },
      });
    } catch (error) {
      if (error instanceof PortTakenError) {
        navigate('/student/result', {
          state: {
            kind: 'charging',
            outcome: 'failure',
            heading: 'Charging port unavailable',
            body: 'Another student selected this port at the same time.',
            note: 'Refresh availability and choose another option.',
            primary: { label: 'Choose another port', to: `/student/hub/${hub.id}?tab=charging` },
          },
        });
      } else {
        setConnectionError(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <StudentTopBar title="Request charging" onBack={() => navigate(-1)} />
      <PageBody>
        <PageHeading
          title="Request charging"
          subtitle="Your vehicle is at the hub. We assign the port by battery level and leave time."
        />
        {connectionError && <Toast>Connection error. Your request wasn’t sent — try again.</Toast>}
        {status === 'error' && (
          <>
            <Toast>Couldn’t load charging ports</Toast>
            <Button size="sm" onClick={load}>
              Try again
            </Button>
          </>
        )}

        <div className="flex flex-col gap-1 rounded-[20px] border border-hub-primary-deep bg-[#eefbec] px-4 py-3">
          <p className="text-sm font-medium text-hub-primary-deep">
            {isMyEv
              ? `From booking ${context.booking.code} · checked in ${fmtTime(context.booking.checkedInAt)}`
              : `Checked in at ${hub?.name ?? 'the hub'} · ${fmtTime(openedAt)}`}
          </p>
          <p className="text-xs text-hub-ink-muted">
            {isMyEv
              ? `Space ${context.booking.slotNumber} at ${context.booking.hubName}${fromBooking ? ' · you asked for charging.' : '.'}`
              : `${vehicleText} is at the hub.`}
          </p>
        </div>

        {data && (
          <SelectField
            label="HUB"
            value={activeHubId}
            disabled={isMyEv}
            onChange={(e) => setHubId(e.target.value)}
            options={data.hubs.map((h) => ({ value: h.id, label: h.id === activeHubId ? `${h.name} · you’re here` : h.name }))}
          />
        )}

        <div className="flex flex-col gap-1.5">
          <span className="text-xs leading-[1.3] font-medium text-hub-ink-muted">VEHICLE SOURCE</span>
          <div className="flex gap-2">
            <FilterChip active={!isMyEv} disabled={!context.trip} className="disabled:cursor-not-allowed disabled:opacity-50" onClick={() => setSource('HUB_VEHICLE')}>
              Hub vehicle
            </FilterChip>
            <FilterChip active={isMyEv} disabled={!context.booking} className="disabled:cursor-not-allowed disabled:opacity-50" onClick={() => setSource('MY_EV')}>
              My EV
            </FilterChip>
          </div>
        </div>

        {isMyEv ? (
          <TextField
            label="BATTERY NOW"
            inputMode="numeric"
            placeholder="Battery %"
            value={battery}
            error={errors.battery}
            onChange={(e) => setBattery(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
          />
        ) : (
          <TextField label="VEHICLE" readOnly value={`${context.trip.vehicle.code} · battery ${batteryValue}% (auto)`} error={errors.battery} />
        )}
        {isMyEv && context.booking.batteryNow != null && !errors.battery && (
          <p className="-mt-2 text-xs text-hub-ink-muted">Filled in from your booking — update it if it has changed.</p>
        )}

        <TextField label="LEAVE BY" type="time" value={leaveBy} error={errors.leaveBy} onChange={(e) => setLeaveBy(e.target.value)} />

        {existing ? (
          <>
            <NoteCard tone="warning" title="You already have a charging request">
              {`Charger ${existing.chargerCode} at ${existing.hubName}. Cancel it before sending a new one.`}
            </NoteCard>
            <Button className="!h-10" onClick={() => navigate(`/student/charging/${existing.id}`)}>
              View charging session
            </Button>
          </>
        ) : (
          <>
            {submitted && !valid ? (
              <NoteCard title="Complete required fields">
                {batteryError ? 'Enter your battery level so we can rank your request.' : 'Enter the time you plan to leave.'}
              </NoteCard>
            ) : (
              preview && (
                <NoteCard tone={preview.state === 'REJECTED' ? 'danger' : 'neutral'} title={preview.title}>
                  {preview.description}
                </NoteCard>
              )
            )}
            <Button className="!h-10" loading={submitting} disabled={status !== 'ready'} onClick={submit}>
              {fromBooking ? 'Confirm charging' : 'Submit charging request'}
            </Button>
          </>
        )}
      </PageBody>
    </>
  );
}
