import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import chevronDown from '../../assets/figma/chevron-down.svg';
import SearchBar from '../../components/SearchBar';
import HubCard from '../../components/student/HubCard.jsx';
import HubMap from '../../components/student/HubMap.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import FilterChip from '../../components/ui/FilterChip.jsx';
import Icon from '../../components/ui/Icon.jsx';
import Toast from '../../components/ui/Toast.jsx';
import {
  countLabel,
  distanceMeters,
  formatDistance,
  formatUpdated,
  isHubOpen,
  searchHubs,
} from '../../services/hubService.js';
import { getDestination, saveDestination } from '../../services/reservationService.js';

// detailTab: which tab of the hub information view the CTA opens (docs/ui03-05.md §1.2, §2.2, §3).
const MODES = {
  ride: { chip: 'Ride', title: 'Hubs near', cta: 'Reserve', detailTab: 'vehicles' },
  park: { chip: 'Park', title: 'Free spaces near', cta: 'Book space', detailTab: 'parking' },
  charge: { chip: 'Charge', title: 'Chargers near', cta: 'Request charging', detailTab: 'charging' },
};

const HOUR = 60 * 60 * 1000;
const DURATIONS = [1, 2, 3, 4];

// Next half hour → +2h, the default parking window (docs/ui03-05.md §2.1: "theo giờ hiện tại").
function defaultParkWindow(now = new Date()) {
  const start = new Date(now);
  start.setMinutes(Math.ceil(start.getMinutes() / 30) * 30, 0, 0);
  return { start, end: new Date(start.getTime() + 2 * HOUR) };
}

// Half-hour start times left today, from the next half hour until 23:00.
function startOptions(now = new Date()) {
  const first = defaultParkWindow(now).start;
  const last = new Date(now);
  last.setHours(23, 0, 0, 0);
  const options = [];
  for (let t = first.getTime(); t <= last.getTime(); t += HOUR / 2) options.push(new Date(t));
  return options.length ? options : [first];
}

const fmtTime = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function timeWindowLabel({ start, end }) {
  return `Today · ${fmtTime(start)}–${fmtTime(end)}`;
}

// Each hub from GET /hubs?service=… carries resources.vehicles, parking and charging blocks.
function resourcesFor(mode, hub) {
  if (mode === 'ride') {
    const v = hub.resources?.vehicles ?? {};
    return [
      { icon: 'bike', label: countLabel(v['e-bike'] ?? 0, 'e-bike') },
      // The server sends both the misspelt "e-motocycle" and "e-motorcycle" with the same count.
      { icon: 'bike', label: countLabel(v['e-motorcycle'] ?? v['e-motocycle'] ?? 0, 'e-motorcycle') },
      { icon: 'bike', label: countLabel(v['e-moped'] ?? 0, 'e-moped') },
    ];
  }
  if (mode === 'park') {
    return [
      { icon: 'parking', label: `${hub.parking?.availSpace ?? 0} free` },
      { icon: 'parking', label: `${hub.parking?.totalSpace ?? hub.totalParkingCapacity ?? 0} total` },
      { icon: 'reservations', label: isHubOpen(hub) ? 'Open' : 'Closed' },
    ];
  }
  const charging = hub.charging ?? {};
  return [
    { icon: 'charger', label: countLabel(charging.availablePorts ?? 0, 'port') },
    { icon: 'activity', label: `${charging.powerKw ?? 0} kW` },
    charging.queueLength > 0
      ? { icon: 'reservations', label: `Queue ${charging.queueLength}` }
      : { icon: 'reservations', label: charging.status === 'available' ? 'Available' : 'Unavailable' },
  ];
}

function ParkWindowPicker({ value, onChange, onClose }) {
  const duration = Math.round((value.end - value.start) / HOUR);
  const apply = (start, hours) => onChange({ start, end: new Date(start.getTime() + hours * HOUR) });

  return (
    <div className="absolute top-14 left-4 flex w-56 flex-col gap-3 rounded-2xl border border-hub-border bg-hub-surface p-3 text-sm text-hub-ink shadow-hub-pill">
      <label className="flex flex-col gap-1 font-medium">
        Start
        <select
          className="rounded-lg border border-hub-border bg-hub-surface px-2 py-1.5"
          value={value.start.getTime()}
          onChange={(e) => apply(new Date(Number(e.target.value)), duration)}
        >
          {startOptions().map((d) => (
            <option key={d.getTime()} value={d.getTime()}>
              {fmtTime(d)}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-col gap-1 font-medium">
        Duration
        <div className="flex gap-1.5">
          {DURATIONS.map((h) => (
            <FilterChip key={h} active={h === duration} onClick={() => apply(value.start, h)}>
              {h}h
            </FilterChip>
          ))}
        </div>
      </div>
      <Button size="sm" onClick={onClose}>
        Done
      </Button>
    </div>
  );
}

export default function UI03SearchVehicleHubPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState('ride');
  const [destination, setDestination] = useState(getDestination);
  const [parkWindow, setParkWindow] = useState(defaultParkWindow);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [hubs, setHubs] = useState([]);
  const [status, setStatus] = useState('loading');
  const [selectedHubId, setSelectedHubId] = useState(null);
  const requestId = useRef(0);
  const cardRefs = useRef(new Map());

  // §0 "When entering" + §1.1/§2.1/§3: one call per chip / destination / parking window.
  const load = useCallback(async () => {
    const id = ++requestId.current;
    setStatus('loading');
    try {
      const result = await searchHubs({ mode, destination, window: parkWindow });
      if (id !== requestId.current) return; // a newer chip/destination request already started
      setHubs(result);
      setStatus('ready');
    } catch {
      if (id === requestId.current) setStatus('error');
    }
  }, [mode, destination, parkWindow]);

  useEffect(() => {
    load();
  }, [load]);

  // The server already sorts by distance when lat/lng are sent; the local
  // haversine is only a fallback if a hub comes back without distanceM.
  const nearbyHubs = useMemo(() => {
    if (!destination) return [];
    return hubs.map((hub) => ({
      hub,
      meters: hub.distanceM ?? hub.distance ?? distanceMeters(destination, { lat: hub.latitude, lng: hub.longitude }),
    }));
  }, [hubs, destination]);

  const handleLocationSelect = (loc) => {
    const next = { ...loc, shortLabel: loc.label.split(',')[0] };
    setDestination(next);
    saveDestination(next);
    setSelectedHubId(null);
  };

  const activeHubId = selectedHubId ?? nearbyHubs[0]?.hub.id ?? null;
  const pickedHub = hubs.find((h) => h.id === selectedHubId) ?? null;

  // Tapping a pin brings its card into view in the list.
  const selectFromMap = (hubId) => {
    setSelectedHubId(hubId);
    requestAnimationFrame(() => cardRefs.current.get(hubId)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };

  const openHub = (hub, meters) =>
    navigate(`/student/hub/${hub.id}?tab=${MODES[mode].detailTab}`, { state: { distance: meters } });

  const renderCard = (hub, meters) => (
    <div key={hub.id} ref={(el) => (el ? cardRefs.current.set(hub.id, el) : cardRefs.current.delete(hub.id))}>
      <HubCard
        name={hub.name}
        distance={meters != null ? formatDistance(meters) : null}
        resources={resourcesFor(mode, hub)}
        updated={formatUpdated(hub.updatedAt)}
        ctaLabel={MODES[mode].cta}
        selected={hub.id === activeHubId}
        onSelect={() => setSelectedHubId(hub.id)}
        onCta={() => openHub(hub, meters)}
      />
    </div>
  );

  return (
    <>
      <StudentTopBar />
      <div className="relative z-20 bg-hub-surface px-4 py-2.5">
        <SearchBar onLocationSelect={handleLocationSelect} hubs={hubs} />
      </div>
      <div className="flex gap-2 bg-hub-surface px-4 pt-2 pb-3">
        {Object.entries(MODES).map(([key, m]) => (
          <FilterChip
            key={key}
            active={mode === key}
            onClick={() => {
              setMode(key);
              setPickerOpen(false);
            }}
          >
            {m.chip}
          </FilterChip>
        ))}
      </div>

      <div className="relative min-h-0 flex-1">
        <HubMap mode={mode} hubs={hubs} selectedHubId={activeHubId} onSelectHub={selectFromMap} destination={destination}>
          {mode === 'park' && (
            <>
              <button
                type="button"
                onClick={() => setPickerOpen((open) => !open)}
                aria-expanded={pickerOpen}
                className="absolute top-3 left-4 flex items-center gap-2 rounded-full border border-hub-border bg-hub-surface px-3 py-2 text-sm leading-[1.4] font-medium text-hub-ink shadow-hub-pill"
              >
                <Icon name="activity" size={16} />
                {timeWindowLabel(parkWindow)}
                <img src={chevronDown} alt="" width="12" height="12" className={pickerOpen ? 'rotate-180' : ''} />
              </button>
              {pickerOpen && (
                <ParkWindowPicker value={parkWindow} onChange={setParkWindow} onClose={() => setPickerOpen(false)} />
              )}
            </>
          )}
          {mode === 'charge' && (
            <div className="absolute top-3 left-4 flex items-center gap-2 rounded-full border border-hub-border bg-hub-surface px-3 py-2 text-sm leading-[1.4] font-medium text-hub-ink shadow-hub-pill">
              <Icon name="charger" size={16} />
              Request once your vehicle is at the hub
            </div>
          )}
        </HubMap>

        <section className="absolute inset-x-0 bottom-0 z-10 flex max-h-[320px] flex-col items-center gap-3 rounded-t-[20px] bg-hub-surface px-4 pt-2.5 pb-4 shadow-hub-sheet">
          <span className="h-1 w-9 shrink-0 rounded-full bg-hub-border" />
          {status === 'error' ? (
            // §4 "Couldn't load resources" → retry the same request.
            <div className="flex w-full flex-col gap-3 pb-2">
              <Toast>Couldn’t load live hub data</Toast>
              <Button onClick={load}>Try again</Button>
            </div>
          ) : !destination ? (
            <div className="flex w-full min-h-0 flex-col gap-3 pb-2">
              {pickedHub ? (
                <>
                  <div className="flex w-full items-center justify-between gap-2">
                    <h2 className="font-display text-base leading-[1.3] font-medium text-hub-ink">Selected hub</h2>
                    <button type="button" className="text-xs text-hub-ink-subtle" onClick={() => setSelectedHubId(null)}>
                      Close
                    </button>
                  </div>
                  {renderCard(pickedHub, null)}
                </>
              ) : (
                <>
                  <h2 className="font-display text-base leading-[1.3] font-medium text-hub-ink">Where are you going?</h2>
                  <p className="text-sm text-hub-offline">
                    Search a destination to see hubs nearby, or tap one of the {hubs.length} hubs on the map.
                  </p>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="flex w-full items-center justify-between gap-2">
                <h2 className="truncate font-display text-base leading-[1.3] font-medium text-hub-ink">
                  {MODES[mode].title} {destination.shortLabel}
                </h2>
                <span className="shrink-0 text-xs text-hub-ink-subtle">
                  {status === 'loading' ? 'Updating…' : 'Updated just now'}
                </span>
              </div>
              <div className="flex w-full min-h-0 flex-col gap-3 overflow-y-auto">
                {nearbyHubs.length === 0 && status === 'ready' && (
                  <p className="text-sm text-hub-offline">No hubs found near this destination.</p>
                )}
                {nearbyHubs.map(({ hub, meters }) => renderCard(hub, meters))}
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
