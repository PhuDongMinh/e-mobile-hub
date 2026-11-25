import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
// ADDED: Anchor default parking start time to accelerated simulation clock
import { simNowMs } from '../../services/clockService.js';
import { NoteCard, PageBody, PageHeading } from '../../components/student/Blocks.jsx';
import SchedulePopup from '../../components/student/SchedulePopup.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import Icon from '../../components/ui/Icon.jsx';
import SelectField from '../../components/ui/SelectField.jsx';
import TextField from '../../components/ui/TextField.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { distanceMeters, fetchHubs } from '../../services/hubService.js';
import {
  ARRIVE_GRACE,
  FREE_CANCEL_BEFORE,
  MIN_WINDOW,
  SlotTakenError,
  checkParkingAvailability,
  createBooking,
  createBundledParkingCharging,
  eligibleSlots,
  fetchParkingSlots,
  prepareChargingBooking,
  slotKind,
  slotTitle,
} from '../../services/parkingService.js';
import { DAY, HOUR, MINUTE, ceilTo, dayOffset, fmtTime, fmtWindow, fmtWindowArrow, setVnClock } from '../../utils/time.js';

const VEHICLE_CATEGORIES = [
  { value: 'E_MOTORCYCLE', label: 'E-motorcycle' },
  { value: 'E_BIKE', label: 'E-bike' },
  { value: 'E_MOPED', label: 'E-moped' },
];

const defaultWindow = () => {
  const start = ceilTo(simNowMs() + 10 * MINUTE, 15).getTime();
  return { start, end: start + 2 * HOUR };
};

function initialWindowFromParams(params) {
  const startRaw = Number(params.get('start'));
  const endRaw = Number(params.get('end'));
  if (Number.isFinite(startRaw) && Number.isFinite(endRaw) && endRaw > startRaw) {
    return { start: startRaw, end: endRaw };
  }
  return params.get('slotId') ? defaultWindow() : null;
}

function resolveTimeInWindow(hhmm, rangeStartMs) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? '').trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  let ts = setVnClock(rangeStartMs, h, m).getTime();
  if (ts < rangeStartMs) ts += DAY;
  return ts;
}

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

// UI-08 — Reserve Parking (PostgreSQL availability, auto-recommendation [0] + dropdown override, Use Case B bundling).
export default function UI08ParkingReservationPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [hubs, setHubs] = useState([]);
  const [slots, setSlots] = useState([]);
  const [status, setStatus] = useState('loading');
  const [hubId, setHubId] = useState(params.get('hubId') ?? '');
  const [slotId, setSlotId] = useState(params.get('slotId') ?? '');
  const [recommendedId, setRecommendedId] = useState('');
  const [window, setWindow] = useState(() => initialWindowFromParams(params));
  const [needCharging, setNeedCharging] = useState(params.get('charging') === '1');
  const [chgStartStr, setChgStartStr] = useState('');
  const [chgEndStr, setChgEndStr] = useState('');
  const [vehicleCategory, setVehicleCategory] = useState('E_MOTORCYCLE');
  const [vehicleLabel, setVehicleLabel] = useState('');
  const [availability, setAvailability] = useState({ status: 'idle', data: null, error: null });
  const [submitted, setSubmitted] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const list = await fetchHubs();
      setHubs(list);
      setHubId((current) => current || list[0]?.id || 'hub-1');
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Fetch plain parking slots metadata from PostgreSQL whenever hub changes.
  useEffect(() => {
    if (!hubId) return undefined;
    const controller = new AbortController();
    fetchParkingSlots(hubId, { includeCharging: false, signal: controller.signal })
      .then((list) => {
        if (!controller.signal.aborted) setSlots(list);
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setSlots([]);
      });
    return () => controller.abort();
  }, [hubId]);

  // Auto-fill Charging Window equal to Parking Window whenever window changes or Need Charging toggles on.
  useEffect(() => {
    if (!window) {
      setChgStartStr('');
      setChgEndStr('');
      return;
    }
    setChgStartStr(fmtTime(window.start));
    setChgEndStr(fmtTime(window.end));
  }, [window?.start, window?.end, needCharging]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live availability & auto-recommendation [0] when Hub, Window, or NeedCharging changes.
  useEffect(() => {
    if (!hubId || !window) {
      setAvailability({ status: 'idle', data: null, error: null });
      setRecommendedId('');
      return undefined;
    }
    const controller = new AbortController();
    setAvailability({ status: 'loading', data: null, error: null });

    const run = async () => {
      try {
        if (needCharging) {
          const data = await prepareChargingBooking(
            { hubId, start: window.start, end: window.end },
            { signal: controller.signal }
          );
          if (controller.signal.aborted) return;
          setAvailability({ status: 'ready', data, error: null });
          if (data?.isAvailable) {
            const firstId = data.availableCandidates?.[0]?.slot?.id ?? data.resolvedSlot?.id ?? '';
            setRecommendedId(firstId);
            setSlotId((current) => {
              const requestedStillFree =
                params.get('slotId') &&
                current === params.get('slotId') &&
                data.availableCandidates?.some((c) => c.slot?.id === current);
              return requestedStillFree ? current : firstId;
            });
          } else {
            setRecommendedId('');
            setSlotId('');
          }
        } else {
          const data = await checkParkingAvailability(
            { hubId, start: window.start, end: window.end },
            { signal: controller.signal }
          );
          if (controller.signal.aborted) return;
          setAvailability({ status: 'ready', data, error: null });
          if (data?.isAvailable) {
            const firstId = data.availableSlots?.[0]?.id ?? data.slot?.id ?? '';
            setRecommendedId(firstId);
            setSlotId((current) => {
              const requestedStillFree =
                params.get('slotId') &&
                current === params.get('slotId') &&
                data.availableSlots?.some((s) => s.id === current);
              return requestedStillFree ? current : firstId;
            });
          } else {
            setRecommendedId('');
            setSlotId('');
          }
        }
      } catch (err) {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        setAvailability({ status: 'error', data: null, error: err?.message || 'Failed to check availability' });
      }
    };

    run();
    return () => controller.abort();
  }, [hubId, window?.start, window?.end, needCharging]); // eslint-disable-line react-hooks/exhaustive-deps

  const hub = hubs.find((h) => h.id === hubId) ?? null;

  // Build dropdown options depending on whether window & needCharging are active.
  const spaceOptions = useMemo(() => {
    if (needCharging) {
      const candidates = availability.data?.isAvailable ? availability.data.availableCandidates ?? [] : [];
      return candidates.map((c, idx) => ({
        value: c.slot.id,
        label: `${c.slot.slotNumber} · ${c.charger.code} (${c.charger.maxPowerKw}kW)${idx === 0 ? ' (Recommended)' : ''}`,
        candidate: c,
      }));
    }
    if (window && availability.data?.isAvailable && Array.isArray(availability.data.availableSlots)) {
      return availability.data.availableSlots.map((s, idx) => ({
        value: s.id,
        label: slotTitle(s, { recommended: idx === 0 }),
        slot: s,
      }));
    }
    return eligibleSlots(slots).map((s) => ({
      value: s.id,
      label: slotTitle(s),
      slot: s,
    }));
  }, [needCharging, window, availability.data, slots]);

  const selectedCandidate = useMemo(() => {
    if (!needCharging) return null;
    const found = spaceOptions.find((opt) => opt.value === slotId)?.candidate;
    if (found) return found;
    if (availability.data?.isAvailable && availability.data.resolvedSlot) {
      return { slot: availability.data.resolvedSlot, charger: availability.data.resolvedCharger };
    }
    return null;
  }, [needCharging, spaceOptions, slotId, availability.data]);

  const selectedPlainSlot = useMemo(() => {
    if (needCharging) return null;
    return spaceOptions.find((opt) => opt.value === slotId)?.slot ?? null;
  }, [needCharging, spaceOptions, slotId]);

  const chargingWindow = useMemo(() => {
    if (!needCharging || !window) return null;
    const cs = resolveTimeInWindow(chgStartStr, window.start);
    const ce = resolveTimeInWindow(chgEndStr, window.start);
    return { start: cs, end: ce };
  }, [needCharging, window, chgStartStr, chgEndStr]);

  const chargingWindowError = useMemo(() => {
    if (!needCharging || !window) return null;
    if (!chargingWindow?.start || !chargingWindow?.end) return 'Enter HH:MM charging start and end times.';
    if (chargingWindow.end <= chargingWindow.start) return 'Charging end must be after start.';
    if (chargingWindow.end - chargingWindow.start < MIN_WINDOW) return 'Charging window must be at least 30 minutes.';
    if (chargingWindow.start < window.start || chargingWindow.end > window.end) {
      return 'Charging window must stay within your parking time.';
    }
    return null;
  }, [needCharging, window, chargingWindow]);

  // Nearest alternative hubs when current hub is full.
  const nearbyAlternatives = useMemo(() => {
    if (needCharging && availability.data?.isAvailable === false) {
      return availability.data.nearbyAlternatives ?? [];
    }
    if (!needCharging && availability.data?.isAvailable === false && hub) {
      return hubs
        .filter((h) => h.id !== hub.id)
        .map((h) => ({
          hubId: h.id,
          hubName: h.name,
          distance:
            typeof hub.latitude === 'number' && typeof h.latitude === 'number'
              ? distanceMeters({ lat: hub.latitude, lng: hub.longitude }, { lat: h.latitude, lng: h.longitude })
              : 0,
        }))
        .sort((a, b) => a.distance - b.distance);
    }
    return [];
  }, [needCharging, availability.data, hub, hubs]);

  const errors = {
    window: submitted && !window ? 'Select a start and an end time.' : null,
    slot: submitted && window && !slotId ? (needCharging ? 'No charging bay available.' : 'Parking space is required.') : null,
    charging: submitted && needCharging ? chargingWindowError : null,
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const availLoading = availability.status === 'loading';
  const availFailed = availability.status === 'ready' && availability.data?.isAvailable === false;
  const availOk = availability.status === 'ready' && availability.data?.isAvailable === true;

  const switchHub = (id) => {
    setHubId(id);
    setSlotId('');
    setRecommendedId('');
    setSubmitError(null);
  };

  const submit = async () => {
    setSubmitted(true);
    setSubmitError(null);
    if (!hub || !window || !slotId || !availOk || chargingWindowError) return;

    setSubmitting(true);
    try {
      if (needCharging) {
        const res = await createBundledParkingCharging({
          hubId: hub.id,
          slotId: selectedCandidate?.slot?.id ?? slotId,
          chargerId: selectedCandidate?.charger?.id,
          parkingStart: window.start,
          parkingEnd: window.end,
          chargingStart: chargingWindow.start,
          chargingEnd: chargingWindow.end,
          vehicleCategory,
          vehicleLabel,
        });
        navigate('/student/result', {
          replace: true,
          state: {
            kind: 'parking',
            outcome: 'success',
            heading: 'Parking & charging reserved',
            body: `Space ${res.slotNumber} + Charger ${res.chargerCode} at ${res.hubName} · ${fmtWindow(window.start, window.end).replace(/ \d+ \w+ ·/, ' ·')}.`,
            note: `Both ${res.parkingBookingCode} and charging ${res.sessionId} are confirmed. Arrive by ${fmtTime(res.arriveBy)}.`,
            primary: { label: 'View reservation', to: `/student/parking/${res.parkingBookingCode}` },
          },
        });
      } else {
        const booking = await createBooking({
          hubId: hub.id,
          slotId,
          start: window.start,
          end: window.end,
          vehicleCategory,
        });
        navigate('/student/result', {
          replace: true,
          state: {
            kind: 'parking',
            outcome: 'success',
            heading: 'Parking reserved',
            body: `Space ${booking.slotNumber} at ${booking.hubName} · ${fmtWindow(booking.start, booking.end).replace(/ \d+ \w+ ·/, ' ·')}.`,
            note: `Arrive by ${fmtTime(booking.arriveBy ?? booking.start + ARRIVE_GRACE)} — held for 15 minutes. Free cancellation until ${fmtTime(
              booking.freeCancellationUntil ?? booking.start - FREE_CANCEL_BEFORE
            )}.`,
            primary: { label: 'View reservation', to: `/student/parking/${booking.code}` },
          },
        });
      }
    } catch (error) {
      if (error instanceof SlotTakenError) {
        navigate('/student/result', {
          state: {
            kind: 'parking',
            outcome: 'failure',
            heading: needCharging ? 'Charging bay unavailable' : 'Space just taken',
            body: error.message || 'This bay was reserved by another student.',
            note: 'Choose another available time or space and try again.',
            primary: { label: 'Reserve another space', to: `/student/parking?hubId=${hubId}` },
          },
        });
      } else {
        setSubmitError(error?.message || 'Could not complete reservation. Please try again.');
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
              <Toast>Couldn’t load hubs</Toast>
              <Button onClick={load}>Try again</Button>
            </>
          ) : (
            <p className="text-sm text-hub-ink-muted">Loading hubs…</p>
          )}
        </PageBody>
      </>
    );
  }

  let summary;
  let actions;
  if (submitError) {
    summary = (
      <NoteCard tone="warning" title="Reservation not allowed">
        {submitError}
      </NoteCard>
    );
  } else if (availFailed) {
    summary = (
      <NoteCard tone="warning" title={needCharging ? 'No charging bay available' : 'Unavailable for this window'}>
        {availability.data?.message}
      </NoteCard>
    );
    if (nearbyAlternatives.length > 0) {
      actions = (
        <>
          {nearbyAlternatives.slice(0, 2).map((alt) => (
            <Button key={alt.hubId} variant="secondary" className="!h-10" onClick={() => switchHub(alt.hubId)}>
              Try {alt.hubName}
              {alt.availablePorts ? ` (${alt.availablePorts} free)` : ''}
            </Button>
          ))}
        </>
      );
    }
  } else if (availOk && window && !chargingWindowError) {
    const tomorrow = dayOffset(window.start) === 1;
    if (needCharging && selectedCandidate) {
      summary = (
        <NoteCard title={`EV Bay ${selectedCandidate.slot.slotNumber} + ${selectedCandidate.charger.code}`}>
          {`${hub?.name} · ${fmtWindow(window.start, window.end)}\nCharging ${chgStartStr}–${chgEndStr} · ${selectedCandidate.charger.maxPowerKw}kW\nBoth parking and charging confirm immediately when you reserve.`}
        </NoteCard>
      );
    } else if (selectedPlainSlot) {
      summary = (
        <NoteCard title={tomorrow ? `Advance booking · ${hub?.name}` : `${hub?.name} · Space ${selectedPlainSlot.slotNumber}`}>
          {`${fmtWindow(window.start, window.end)} · arrive by ${fmtTime(window.start + ARRIVE_GRACE)}\nFree cancellation until ${fmtTime(
            window.start - FREE_CANCEL_BEFORE
          )}`}
        </NoteCard>
      );
    }
  } else if (submitted && hasErrors) {
    summary = (
      <NoteCard title="Complete required fields">
        {errors.charging || errors.window || errors.slot}
      </NoteCard>
    );
  }

  return (
    <>
      <StudentTopBar title="Reserve parking" onBack={() => navigate(-1)} />
      <PageBody>
        <PageHeading
          title="Reserve a parking space"
          subtitle={
            submitted && hasErrors
              ? 'Fix the highlighted fields before reserving.'
              : 'Choose a hub and time window. The best free bay is picked for you.'
          }
          subtitleTone={submitted && hasErrors ? 'danger' : 'muted'}
        />

        <SelectField
          label="HUB"
          value={hubId}
          onChange={(e) => switchHub(e.target.value)}
          options={hubs.map((h) => ({ value: h.id, label: h.name }))}
        />

        <div className="flex flex-col gap-1.5">
          <span className="text-xs leading-[1.3] font-medium text-hub-ink-muted">DATE &amp; TIME</span>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl bg-hub-surface px-3.5 py-3.5 text-left ${
              errors.window || availFailed ? 'border-2 border-hub-reserved' : 'border border-hub-border'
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
          {window && (
            <p
              className={`flex items-center gap-1.5 text-xs ${
                availLoading ? 'text-hub-ink-muted' : availOk ? 'text-hub-ink-muted' : 'text-hub-unavailable'
              }`}
              role="status"
            >
              <span
                className={`size-1.5 shrink-0 rounded-full ${
                  availLoading ? 'bg-hub-reserved' : availOk ? 'bg-hub-available' : 'bg-hub-unavailable'
                }`}
              />
              {availLoading
                ? 'Checking live availability…'
                : availability.data?.message || availability.error || ''}
            </p>
          )}
        </div>

        <SelectField
          label={needCharging ? 'CHARGING BAY (AUTO-RECOMMENDED)' : 'PARKING SPACE (AUTO-RECOMMENDED)'}
          placeholder={
            !window && needCharging
              ? 'Select Date & Time first'
              : spaceOptions.length
                ? 'Select a space'
                : 'No spaces available for this window'
          }
          value={slotId}
          disabled={!spaceOptions.length || availLoading}
          error={errors.slot}
          onChange={(e) => setSlotId(e.target.value)}
          options={spaceOptions.map((o) => ({ value: o.value, label: o.label }))}
        />
        {recommendedId && slotId && slotId !== recommendedId && (
          <p className="-mt-2 text-xs text-hub-ink-muted">
            Switched from default recommendation · {needCharging ? `Charger ${selectedCandidate?.charger?.code}` : slotKind(selectedPlainSlot)}.
          </p>
        )}

        <section className="flex flex-col gap-3 rounded-[20px] border border-hub-border p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-hub-ink">Need charging</p>
              <p className="text-xs text-hub-ink-muted">
                Reserves an EV charging bay and confirms your charger immediately.
              </p>
            </div>
            <Switch checked={needCharging} onChange={setNeedCharging} label="Need charging" />
          </div>

          {needCharging && (
            <div className="flex flex-col gap-3 pt-1">
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  label="CHARGING START"
                  type="time"
                  value={chgStartStr}
                  disabled={!window}
                  onChange={(e) => setChgStartStr(e.target.value)}
                />
                <TextField
                  label="CHARGING END"
                  type="time"
                  value={chgEndStr}
                  disabled={!window}
                  onChange={(e) => setChgEndStr(e.target.value)}
                />
              </div>
              {chargingWindowError && (
                <p className="-mt-1 text-xs font-medium text-hub-unavailable">{chargingWindowError}</p>
              )}
              <div className="grid grid-cols-2 gap-3">
                <SelectField
                  label="VEHICLE TYPE"
                  value={vehicleCategory}
                  onChange={(e) => setVehicleCategory(e.target.value)}
                  options={VEHICLE_CATEGORIES}
                />
                <TextField
                  label="VEHICLE LABEL (OPT.)"
                  placeholder="e.g. 59-X1 123.45"
                  value={vehicleLabel}
                  onChange={(e) => setVehicleLabel(e.target.value)}
                />
              </div>
            </div>
          )}
        </section>

        {summary}
        {actions ?? (
          <Button
            className="!h-10"
            loading={submitting}
            disabled={availLoading || availFailed || Boolean(chargingWindowError)}
            onClick={submit}
          >
            {needCharging ? 'Reserve parking & charging' : 'Reserve parking'}
          </Button>
        )}
      </PageBody>

      <SchedulePopup
        open={pickerOpen}
        title={needCharging ? 'Schedule parking & charging' : 'Schedule parking'}
        hubName={hub?.name ?? ''}
        initial={window ?? defaultWindow()}
        checkAsync={async (start, end, { signal }) => {
          if (needCharging) {
            const res = await prepareChargingBooking({ hubId, start, end }, { signal });
            return { ok: Boolean(res?.isAvailable), message: res?.message };
          }
          const res = await checkParkingAvailability({ hubId, start, end }, { signal });
          return { ok: Boolean(res?.isAvailable), message: res?.message };
        }}
        onCancel={() => setPickerOpen(false)}
        onConfirm={(start, end) => {
          setWindow({ start, end });
          setPickerOpen(false);
        }}
      />
    </>
  );
}
