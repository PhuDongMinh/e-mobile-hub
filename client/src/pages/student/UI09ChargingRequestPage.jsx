import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
// ADDED: Anchor default charging start time to accelerated simulation clock
import { simNowMs } from '../../services/clockService.js';
import { NoteCard, PageBody, PageHeading } from '../../components/student/Blocks.jsx';
import SchedulePopup from '../../components/student/SchedulePopup.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import Icon from '../../components/ui/Icon.jsx';
import SelectField from '../../components/ui/SelectField.jsx';
import TextField from '../../components/ui/TextField.jsx';
import Toast from '../../components/ui/Toast.jsx';
import useSocketRefresh from '../../hooks/useSocketRefresh.js';
import {
  PORT_HOLD_MINUTES,
  PortTakenError,
  checkChargingAvailability,
  submitCharging,
} from '../../services/chargingService.js';
import { fetchHubs } from '../../services/hubService.js';
import { HOUR, MINUTE, ceilTo, fmtTime, fmtWindow, fmtWindowArrow } from '../../utils/time.js';

const VEHICLE_CATEGORIES = [
  { value: 'E_MOTORCYCLE', label: 'E-motorcycle' },
  { value: 'E_BIKE', label: 'E-bike' },
  { value: 'E_MOPED', label: 'E-moped' },
];

const defaultWindow = () => {
  const start = ceilTo(simNowMs() + 10 * MINUTE, 15).getTime();
  return { start, end: start + 2 * HOUR };
};

// UI-09 — Charging Request (Pure Use Case A CHARGING_BUNDLE: Hub -> Window -> Charger [0] recommendation + override).
export default function UI09ChargingRequestPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [hubs, setHubs] = useState([]);
  const [status, setStatus] = useState('loading');
  const [hubId, setHubId] = useState(params.get('hubId') ?? '');
  const [chargerId, setChargerId] = useState(params.get('chargerId') ?? '');
  const [recommendedChargerId, setRecommendedChargerId] = useState('');
  const [window, setWindow] = useState(() => {
    const startRaw = Number(params.get('start'));
    const endRaw = Number(params.get('end'));
    if (Number.isFinite(startRaw) && Number.isFinite(endRaw) && endRaw > startRaw) {
      return { start: startRaw, end: endRaw };
    }
    return defaultWindow();
  });
  const [vehicleCategory, setVehicleCategory] = useState('E_MOTORCYCLE');
  const [vehicleLabel, setVehicleLabel] = useState('');
  const [availability, setAvailability] = useState({ status: 'idle', data: null, error: null });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [realtimeTick, setRealtimeTick] = useState(0);

  useSocketRefresh(
    [
      SOCKET_EVENTS.CHARGING_UPDATED,
      SOCKET_EVENTS.CHARGING_STATION_STATUS_CHANGED,
      SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED,
      SOCKET_EVENTS.PARKING_UPDATED,
      SOCKET_EVENTS.HUB_RESOURCES_UPDATED,
    ],
    () => setRealtimeTick((t) => t + 1)
  );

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

  // Live Postgres availability & auto-select [0] as Recommendation whenever hubId or window changes.
  useEffect(() => {
    if (!hubId || !window) {
      setAvailability({ status: 'idle', data: null, error: null });
      setRecommendedChargerId('');
      return undefined;
    }

    const controller = new AbortController();
    setAvailability((prev) => (prev.status === 'ready' ? prev : { status: 'loading', data: null, error: null }));

    checkChargingAvailability(
      { hubId, start: window.start, end: window.end },
      { signal: controller.signal }
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        setAvailability({ status: 'ready', data, error: null });
        if (data?.isAvailable) {
          const firstId = data.availableChargers?.[0]?.id ?? data.charger?.id ?? '';
          setRecommendedChargerId(firstId);
          setChargerId((current) => {
            const requestedId = params.get('chargerId');
            const keepParam =
              requestedId &&
              current === requestedId &&
              data.availableChargers?.some((c) => c.id === current);
            return keepParam ? current : firstId;
          });
        } else {
          setRecommendedChargerId('');
          setChargerId('');
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        setAvailability({
          status: 'error',
          data: null,
          error: err?.message || 'Could not check charger availability.',
        });
      });

    return () => controller.abort();
  }, [hubId, window?.start, window?.end, realtimeTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const hub = hubs.find((h) => h.id === hubId) ?? null;

  const chargerOptions = useMemo(() => {
    if (!availability.data?.isAvailable) return [];
    const list = availability.data.availableChargers ?? (availability.data.charger ? [availability.data.charger] : []);
    return list.map((c, idx) => ({
      value: c.id,
      label: `${c.code} · Bay ${c.slotNumber} (${c.maxPowerKw}kW)${idx === 0 ? ' (Recommended)' : ''}`,
      charger: c,
    }));
  }, [availability.data]);

  const selectedCharger = useMemo(
    () => chargerOptions.find((o) => o.value === chargerId)?.charger ?? null,
    [chargerOptions, chargerId]
  );

  const availLoading = availability.status === 'loading';
  const availFailed = availability.status === 'ready' && availability.data?.isAvailable === false;
  const availOk = availability.status === 'ready' && availability.data?.isAvailable === true;
  const nearbyHubs = availFailed ? availability.data?.alternatives?.nearbyHubs ?? [] : [];

  const switchHub = (nextHubId) => {
    setHubId(nextHubId);
    setChargerId('');
    setRecommendedChargerId('');
    setSubmitError(null);
  };

  const submit = async () => {
    setSubmitted(true);
    setSubmitError(null);
    if (!hub || !window || !availOk || !chargerId) return;

    setSubmitting(true);
    try {
      const res = await submitCharging({
        hubId: hub.id,
        start: window.start,
        end: window.end,
        chargerId,
        vehicleCategory,
        vehicleLabel,
      });
      navigate('/student/result', {
        replace: true,
        state: {
          kind: 'charging',
          outcome: 'success',
          heading: 'Charging reserved',
          body: `Charger ${res.chargerCode} (Bay ${res.slotNumber}) at ${res.hubName} · ${fmtWindow(window.start, window.end).replace(/ \d+ \w+ ·/, ' ·')}.`,
          note: `Companion parking bay ${res.slotNumber} (${res.parkingBookingCode}) is included automatically. Plug in by ${fmtTime(res.arriveBy)}.`,
          primary: { label: 'View charging session', to: `/student/charging/${res.sessionId}` },
        },
      });
    } catch (error) {
      if (error instanceof PortTakenError) {
        navigate('/student/result', {
          state: {
            kind: 'charging',
            outcome: 'failure',
            heading: 'Charging port unavailable',
            body: error.message || 'Another student reserved this charger at the same time.',
            note: 'Choose another charger or time window and try again.',
            primary: { label: 'Try another charger', to: `/student/charging?hubId=${hubId}` },
          },
        });
      } else {
        setSubmitError(error?.message || 'Connection error. Your request wasn’t sent — try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (status === 'error' || status === 'loading') {
    return (
      <>
        <StudentTopBar title="Request charging" onBack={() => navigate(-1)} />
        <PageBody>
          <PageHeading title="Reserve EV charging" />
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

  return (
    <>
      <StudentTopBar title="Request charging" onBack={() => navigate(-1)} />
      <PageBody>
        <PageHeading
          title="Reserve EV charging"
          subtitle="Pick a hub and schedule. Your companion EV parking bay is bundled automatically."
        />

        {submitError && (
          <NoteCard tone="warning" title="Could not submit request">
            {submitError}
          </NoteCard>
        )}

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
              availFailed ? 'border-2 border-hub-reserved' : 'border border-hub-border'
            }`}
          >
            <Icon name="reservations" size={18} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate text-base text-hub-ink">
              {window ? fmtWindowArrow(window.start, window.end) : 'Choose a start and end time'}
            </span>
            <span className="text-lg text-hub-ink-muted" aria-hidden="true">
              ›
            </span>
          </button>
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
              ? 'Checking charger availability…'
              : availability.data?.message || availability.error || ''}
          </p>
        </div>

        <SelectField
          label="CHARGER (AUTO-RECOMMENDED)"
          placeholder={chargerOptions.length ? 'Select a charger' : 'No chargers free for this window'}
          value={chargerId}
          disabled={!chargerOptions.length || availLoading}
          error={submitted && !chargerId ? 'Select an available charger.' : undefined}
          onChange={(e) => setChargerId(e.target.value)}
          options={chargerOptions.map((o) => ({ value: o.value, label: o.label }))}
        />
        {recommendedChargerId && chargerId && chargerId !== recommendedChargerId && selectedCharger && (
          <p className="-mt-2 text-xs text-hub-ink-muted">
            Selected {selectedCharger.code} · Bay {selectedCharger.slotNumber} ({selectedCharger.maxPowerKw}kW).
          </p>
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

        {availOk && selectedCharger && (
          <NoteCard tone="success" title={`Charger ${selectedCharger.code} · Bay ${selectedCharger.slotNumber}`}>
            {`${selectedCharger.maxPowerKw}kW port at ${hub?.name}.\nCompanion EV parking bay is included. Plug in within ${PORT_HOLD_MINUTES} minutes of ${fmtTime(window.start)}.`}
          </NoteCard>
        )}

        {availFailed && (
          <NoteCard tone="warning" title="No charging ports free here">
            {availability.data?.message}
          </NoteCard>
        )}

        {availFailed && nearbyHubs.length > 0 ? (
          <div className="flex flex-col gap-2">
            {nearbyHubs.map((alt) => (
              <Button key={alt.hubId} variant="secondary" className="!h-10" onClick={() => switchHub(alt.hubId)}>
                Switch to {alt.hubName} ({alt.details})
              </Button>
            ))}
          </div>
        ) : (
          <Button
            className="!h-10"
            loading={submitting}
            disabled={availLoading || !availOk || !chargerId}
            onClick={submit}
          >
            Confirm charging
          </Button>
        )}
      </PageBody>

      <SchedulePopup
        open={pickerOpen}
        title="Schedule charging"
        hubName={hub?.name ?? ''}
        initial={window}
        checkAsync={async (start, end, { signal }) => {
          const res = await checkChargingAvailability({ hubId, start, end }, { signal });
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
