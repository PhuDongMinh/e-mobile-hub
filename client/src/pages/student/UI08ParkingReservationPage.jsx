import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { NoteCard, PageBody, PageHeading } from '../../components/student/Blocks.jsx';
import SchedulePopup from '../../components/student/SchedulePopup.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import Icon from '../../components/ui/Icon.jsx';
import SelectField from '../../components/ui/SelectField.jsx';
import TextField from '../../components/ui/TextField.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { distanceMeters, fetchHubParking, fetchHubResources } from '../../services/hubService.js';
import {
  ARRIVE_GRACE,
  FREE_CANCEL_BEFORE,
  SlotTakenError,
  checkWindow,
  createBooking,
  eligibleSlots,
  slotTitle,
  suggestAlternatives,
} from '../../services/parkingService.js';
import { ceilTo, dayOffset, fmtDayMonth, fmtTime, fmtWindow, fmtWindowArrow, HOUR, MINUTE, timeToday } from '../../utils/time.js';

const defaultWindow = () => {
  const start = ceilTo(Date.now() + 5 * MINUTE, 15).getTime();
  return { start, end: start + 2 * HOUR };
};

function Switch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-10 shrink-0 cursor-pointer rounded-full transition-colors ${checked ? 'bg-hub-primary-active' : 'bg-hub-border'}`}
    >
      <span className={`absolute top-0.5 size-5 rounded-full bg-hub-surface shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
    </button>
  );
}

// 23 — Reserve Parking (Default · Validation Error · Time Slot Full · Tomorrow · Need Charging · Cannot Book).
export default function UI08ParkingReservationPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [data, setData] = useState(null); // { hubs, chargers, parking (all bays, raw) }
  const [slots, setSlots] = useState([]); // bookable bays of the selected hub (with descriptions)
  const [status, setStatus] = useState('loading');
  const [hubId, setHubId] = useState(params.get('hubId') ?? '');
  const [slotId, setSlotId] = useState(params.get('slotId') ?? '');
  // A window is suggested when the student arrives from a specific bay; otherwise they pick one.
  const [window, setWindow] = useState(() => (params.get('slotId') ? defaultWindow() : null));
  const [needCharging, setNeedCharging] = useState(params.get('charging') === '1');
  const [battery, setBattery] = useState('');
  const [leaveBy, setLeaveBy] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [connectionError, setConnectionError] = useState(false);

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const resources = await fetchHubResources();
      setData({ hubs: resources.hubs, chargers: resources.charging, parking: resources.parking });
      setHubId((current) => current || resources.hubs[0]?.id || '');
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Bays of the selected hub.
  useEffect(() => {
    if (!hubId) return undefined;
    let alive = true;
    fetchHubParking(hubId)
      .then((list) => {
        if (!alive) return;
        setSlots(list);
        setSlotId((current) => (eligibleSlots(list).some((s) => s.id === current) ? current : ''));
      })
      .catch(() => alive && setStatus('error'));
    return () => {
      alive = false;
    };
  }, [hubId]);

  const hub = data?.hubs.find((h) => h.id === hubId) ?? null;
  const bookable = eligibleSlots(slots);
  const slot = bookable.find((s) => s.id === slotId) ?? null;
  const hubHasChargers = Boolean(data?.chargers.some((c) => c.hubId === hubId));
  const check = useMemo(
    () => (slot && window ? checkWindow({ hubId, slot, slots, start: window.start, end: window.end }) : null),
    [hubId, slot, slots, window],
  );

  // The nearest other hub with a bookable bay ("Try Dorm B Hub" / "Try another hub").
  const otherHub = useMemo(() => {
    if (!data || !hub) return null;
    return (
      data.hubs
        .filter((h) => h.id !== hub.id && data.parking.some((p) => p.hubId === h.id && p.status === 'AVAILABLE' && p.allocationType !== 'SHARED_ONLY'))
        .map((h) => ({ h, d: distanceMeters({ lat: hub.latitude, lng: hub.longitude }, { lat: h.latitude, lng: h.longitude }) }))
        .sort((a, b) => a.d - b.d)[0]?.h ?? null
    );
  }, [data, hub]);

  const batteryValue = battery === '' ? null : Number(battery);
  const errors = {
    slot: submitted && !slot ? 'Parking space is required.' : null,
    window: submitted && !window ? 'Select a start and an end time.' : null,
    battery:
      submitted && needCharging && (batteryValue == null || !Number.isInteger(batteryValue) || batteryValue < 0 || batteryValue > 100)
        ? 'Enter your battery level (0–100%).'
        : null,
    leaveBy: submitted && needCharging && !timeToday(leaveBy) ? 'Enter a time like 17:30.' : null,
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const conflict = check?.kind === 'conflict';
  const advanceFull = check?.kind === 'advanceFull' || check?.kind === 'paused';
  const suggestions = conflict ? suggestAlternatives({ hubId, slot, slots, start: window.start, end: window.end }) : null;

  const switchHub = (id) => {
    setHubId(id);
    setSlotId('');
  };

  const submit = async () => {
    setSubmitted(true);
    setConnectionError(false);
    const missing =
      !slot ||
      !window ||
      (needCharging && (batteryValue == null || !Number.isInteger(batteryValue) || batteryValue < 0 || batteryValue > 100 || !timeToday(leaveBy)));
    if (missing || !check?.ok) return;
    setSubmitting(true);
    try {
      const booking = await createBooking({
        hub,
        slot,
        slots,
        start: window.start,
        end: window.end,
        needCharging: needCharging && hubHasChargers,
        batteryNow: needCharging ? batteryValue : null,
        leaveBy: needCharging ? leaveBy : null,
      });
      navigate('/student/result', {
        replace: true,
        state: {
          kind: 'parking',
          outcome: 'success',
          heading: 'Parking reserved',
          body: `Space ${booking.slotNumber} at ${booking.hubName} · ${fmtWindow(booking.start, booking.end).replace(/ \d+ \w+ ·/, ' ·')}.`,
          note: `Arrive by ${fmtTime(booking.start + ARRIVE_GRACE)} — the space is held for 15 minutes. Free cancellation until ${fmtTime(
            booking.start - FREE_CANCEL_BEFORE,
          )}.`,
          primary: { label: 'View reservation', to: `/student/parking/${booking.code}` },
        },
      });
    } catch (error) {
      if (error instanceof SlotTakenError) {
        navigate('/student/result', {
          state: {
            kind: 'parking',
            outcome: 'failure',
            heading: 'Space just taken',
            body: 'This parking space was reserved by another student.',
            note: 'Refresh availability and choose another option.',
            primary: { label: 'View available spaces', to: `/student/hub/${hubId}?tab=parking` },
          },
        });
      } else {
        setConnectionError(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (status === 'error' || status === 'loading') {
    return (
      <>
        <StudentTopBar title="Reserve parking" onBack={() => navigate(-1)} />
        <PageBody>
          <PageHeading title="Reserve a parking space" />
          {status === 'error' ? (
            <>
              <Toast>Couldn’t load hubs and parking spaces</Toast>
              <Button onClick={load}>Try again</Button>
            </>
          ) : (
            <p className="text-sm text-hub-ink-muted">Loading hubs…</p>
          )}
        </PageBody>
      </>
    );
  }

  // Summary card + actions below the form, by state.
  let summary;
  let actions;
  if (hasErrors || (submitted && (!slot || !window))) {
    summary = (
      <NoteCard title="Complete required fields">
        {!slot || !window ? 'Choose a parking space and a time window.' : 'Enter your battery level and leave-by time.'}
      </NoteCard>
    );
  } else if (conflict) {
    const lines = [];
    if (suggestions.otherSlot) lines.push(`${suggestions.otherSlot.slotNumber} is free for ${fmtTime(window.start)}–${fmtTime(window.end)}.`);
    if (suggestions.shorter) lines.push(`Or keep ${slot.slotNumber} for ${fmtTime(suggestions.shorter.start)}–${fmtTime(suggestions.shorter.end)}.`);
    if (!lines.length) lines.push('No other space here is free for this window.');
    summary = (
      <NoteCard tone="warning" title={`${slot.slotNumber} isn’t free for this window`}>
        {lines.join('\n')}
      </NoteCard>
    );
    actions = (
      <>
        {suggestions.otherSlot && (
          <Button className="!h-10" onClick={() => setSlotId(suggestions.otherSlot.id)}>
            Switch to {suggestions.otherSlot.slotNumber}
          </Button>
        )}
        {suggestions.shorter && (
          <Button variant={suggestions.otherSlot ? 'secondary' : 'primary'} className="!h-10" onClick={() => setWindow(suggestions.shorter)}>
            Keep {slot.slotNumber} for {fmtTime(suggestions.shorter.start)}–{fmtTime(suggestions.shorter.end)}
          </Button>
        )}
        {otherHub && (
          <Button variant="secondary" className="!h-10" onClick={() => switchHub(otherHub.id)}>
            Try {otherHub.name}
          </Button>
        )}
      </>
    );
  } else if (advanceFull) {
    const toToday = () => {
      const w = defaultWindow();
      setWindow({ start: w.start, end: w.start + (window.end - window.start) });
    };
    summary = (
      <NoteCard tone="warning" title="Can’t book tomorrow here">
        {check.kind === 'paused'
          ? check.message
          : `All advance spaces at ${hub.name} for ${fmtDayMonth(window.start)} are taken. Half the spaces are kept for same-day parking.`}
      </NoteCard>
    );
    actions = (
      <>
        <Button className="!h-10" onClick={toToday}>
          Book for today instead
        </Button>
        {otherHub && check.kind === 'advanceFull' && (
          <Button variant="secondary" className="!h-10" onClick={() => switchHub(otherHub.id)}>
            Try another hub
          </Button>
        )}
      </>
    );
  } else if (check?.ok) {
    const tomorrow = dayOffset(window.start) === 1;
    summary = (
      <NoteCard title={tomorrow ? `Advance booking · ${hub.name}` : `${hub.name} · Space ${slot.slotNumber}`}>
        {`${fmtWindow(window.start, window.end)} · arrive by ${fmtTime(window.start + ARRIVE_GRACE)}\nFree cancellation until ${fmtTime(
          window.start - FREE_CANCEL_BEFORE,
        )}`}
        {needCharging && hubHasChargers ? `\nCharging request is created when your vehicle checks in.` : ''}
      </NoteCard>
    );
  }

  const helper = check && (
    <p className={`flex items-center gap-1.5 text-xs ${check.ok ? 'text-hub-ink-muted' : 'text-hub-unavailable'}`} role="status">
      <span className={`size-1.5 shrink-0 rounded-full ${check.ok ? 'bg-hub-available' : 'bg-hub-unavailable'}`} />
      {check.message}
    </p>
  );

  return (
    <>
      <StudentTopBar title="Reserve parking" onBack={() => navigate(-1)} />
      <PageBody>
        <PageHeading
          title="Reserve a parking space"
          subtitle={
            submitted && hasErrors
              ? 'Fix the highlighted fields before reserving.'
              : hubHasChargers
                ? 'Choose a hub, a space and a time. EV spaces can add charging.'
                : 'Choose a hub, a space and a time. You can book up to 1 day ahead.'
          }
          subtitleTone={submitted && hasErrors ? 'danger' : 'muted'}
        />
        {connectionError && <Toast>Connection error. Your choices are kept — try again.</Toast>}

        <SelectField label="HUB" value={hubId} onChange={(e) => switchHub(e.target.value)} options={data.hubs.map((h) => ({ value: h.id, label: h.name }))} />

        <SelectField
          label="PARKING SPACE"
          placeholder={bookable.length ? 'Select a parking space' : 'No bookable spaces at this hub'}
          value={slotId}
          disabled={!bookable.length}
          error={errors.slot}
          onChange={(e) => setSlotId(e.target.value)}
          options={bookable.map((s) => ({ value: s.id, label: slotTitle(s) }))}
        />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs leading-[1.3] font-medium text-hub-ink-muted">DATE &amp; TIME</span>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl bg-hub-surface px-3.5 py-3.5 text-left ${
              errors.window || (check && !check.ok) ? 'border-2 border-hub-reserved' : 'border border-hub-border'
            }`}
          >
            <Icon name="reservations" size={18} className="shrink-0" />
            <span className={`min-w-0 flex-1 truncate text-base ${window ? 'text-hub-ink' : 'text-hub-ink-muted'}`}>
              {window ? fmtWindowArrow(window.start, window.end) : 'Choose a start and end time'}
            </span>
            <span className="text-lg text-hub-ink-muted" aria-hidden="true">
              ›
            </span>
          </button>
          {errors.window && <p className="text-xs font-medium text-hub-unavailable">{errors.window}</p>}
          {helper}
          {conflict && <p className="text-xs text-hub-reserved">Pick another space or another window.</p>}
        </div>

        {hubHasChargers && (
          <section className="flex flex-col gap-3 rounded-[20px] border border-hub-border p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium text-hub-ink">Need charging</p>
                <p className="text-xs text-hub-ink-muted">We create your charging request when the vehicle checks in.</p>
              </div>
              <Switch checked={needCharging} onChange={setNeedCharging} label="Need charging" />
            </div>
            {needCharging && (
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  label="BATTERY NOW"
                  inputMode="numeric"
                  placeholder="Battery %"
                  value={battery}
                  error={errors.battery}
                  onChange={(e) => setBattery(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                />
                <TextField
                  label="LEAVE BY"
                  type="time"
                  value={leaveBy}
                  error={errors.leaveBy}
                  onChange={(e) => setLeaveBy(e.target.value)}
                />
              </div>
            )}
          </section>
        )}

        {summary}
        {actions ?? (
          <Button className="!h-10" loading={submitting} disabled={Boolean(check && !check.ok)} onClick={submit}>
            Reserve parking
          </Button>
        )}
      </PageBody>

      <SchedulePopup
        open={pickerOpen}
        hubName={hub?.name ?? ''}
        initial={window ?? defaultWindow()}
        check={(start, end) =>
          slot
            ? checkWindow({ hubId, slot, slots, start, end })
            : { ok: end > start, message: 'Choose a parking space to check availability.' }
        }
        onCancel={() => setPickerOpen(false)}
        onConfirm={(start, end) => {
          setWindow({ start, end });
          setPickerOpen(false);
        }}
      />
    </>
  );
}
