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
import {
  getDestination,
  getDropoffHub,
  getStartPoint,
  saveDestination,
  saveDropoffHub,
  saveStartPoint,
} from '../../services/reservationService.js';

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

// Small inline icons for the route planner rail and the swap button.
function PinGlyph() {
  return (
    <svg width="12" height="15" viewBox="0 0 24 30" aria-hidden="true" className="text-hub-ink">
      <path
        fill="currentColor"
        d="M12 0C5.4 0 0 5.2 0 11.7 0 20.5 12 30 12 30s12-9.5 12-18.3C24 5.2 18.6 0 12 0Zm0 16a4.3 4.3 0 1 1 0-8.6 4.3 4.3 0 0 1 0 8.6Z"
      />
    </svg>
  );
}

function SwapGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 2v12M2 5l3-3 3 3M11 14V2M8 11l3 3 3-3" />
    </svg>
  );
}

// Google-Maps-style pair of inputs (Figma 00A — Homepage / Đặt xe): start point → pickup hubs,
// destination → drop-off hubs (FR-03, UC-02 "search by location").
function RoutePlanner({ start, destination, hubs, onStart, onDestination, onClearStart, onClearDestination, onSwap }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex flex-col items-center gap-[5px] py-0.5" aria-hidden="true">
        <span className="size-3 rounded-full border-[3px] border-hub-primary-deep bg-hub-surface" />
        <span className="size-[3px] rounded-full bg-hub-ink-subtle" />
        <span className="size-[3px] rounded-full bg-hub-ink-subtle" />
        <span className="size-[3px] rounded-full bg-hub-ink-subtle" />
        <PinGlyph />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <SearchBar
          compact
          value={start?.label}
          ariaLabel="Start point"
          placeholder="Choose start point"
          listClassName="-left-[22px] -right-[42px]"
          hubs={hubs}
          onLocationSelect={onStart}
          onClear={onClearStart}
        />
        <SearchBar
          compact
          showLocate={false}
          showSubmit
          origin={start}
          listClassName="-left-[22px] -right-[42px]"
          value={destination?.label}
          ariaLabel="Destination"
          placeholder="Search your destination"
          hubs={hubs}
          onLocationSelect={onDestination}
          onClear={onClearDestination}
        />
      </div>
      <button
        type="button"
        onClick={onSwap}
        disabled={!start && !destination}
        aria-label="Swap start point and destination"
        className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-hub-map text-hub-ink active:bg-hub-border disabled:cursor-not-allowed disabled:opacity-50"
      >
        <SwapGlyph />
      </button>
    </div>
  );
}

const ROUTE_TABS = {
  pickup: { label: 'Hubs near start point', missing: 'Choose a start point to see hubs near it.' },
  dropoff: { label: 'Drop off hubs', missing: 'Search a destination to see drop-off hubs near it.' },
};

const withShortLabel = (loc) => ({ ...loc, shortLabel: loc.label.split(',')[0] });

export default function UI03SearchVehicleHubPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState('ride');
  const [start, setStart] = useState(getStartPoint);
  const [destination, setDestination] = useState(getDestination);
  const [routeTab, setRouteTab] = useState(() => (getStartPoint() || !getDestination() ? 'pickup' : 'dropoff'));
  const [dropoffHubId, setDropoffHubId] = useState(() => getDropoffHub()?.id ?? null);
  const [parkWindow, setParkWindow] = useState(defaultParkWindow);
  const [pickerOpen, setPickerOpen] = useState(false);
  // One response carries both lists (docs/ui03-05.md): hubs near the start, dropoffHubs near the destination.
  const [found, setFound] = useState({ hubs: [], dropoffHubs: [] });
  const [status, setStatus] = useState('loading');
  const [selectedHubId, setSelectedHubId] = useState(null);
  const requestId = useRef(0);
  const cardRefs = useRef(new Map());

  const isRide = mode === 'ride';
  const onDropoffTab = isRide && routeTab === 'dropoff';
  const hubs = onDropoffTab ? found.dropoffHubs : found.hubs;
  const origin = isRide ? start : null;
  const knownHubs = useMemo(
    () => [...new Map([...found.hubs, ...found.dropoffHubs].map((h) => [h.id, h])).values()],
    [found],
  );
  // The point the hub list is sorted around: Ride uses the tab's own point, Park/Charge the destination.
  const anchor = isRide ? (routeTab === 'pickup' ? start : destination) : destination;

  // One GET /hubs?service=…&lat&lng(&destLat&destLng) per chip / start / destination / parking window
  // (sequence 8.2.2: findNearbyHubs(location)). Switching the Pick up / Drop off tab does not refetch.
  const load = useCallback(async () => {
    const id = ++requestId.current;
    setStatus('loading');
    try {
      const result = await searchHubs({ mode, origin, destination, window: parkWindow });
      if (id !== requestId.current) return; // a newer request already started
      setFound(result);
      setStatus('ready');
    } catch {
      if (id === requestId.current) setStatus('error');
    }
  }, [mode, origin, destination, parkWindow]);

  useEffect(() => {
    load();
  }, [load]);

  // The server already sorts by distance when lat/lng are sent; the local
  // haversine is only a fallback if a hub comes back without distanceM.
  const nearbyHubs = useMemo(() => {
    if (!anchor) return [];
    return hubs.map((hub) => ({
      hub,
      meters: hub.distanceM ?? hub.distance ?? distanceMeters(anchor, { lat: hub.latitude, lng: hub.longitude }),
    }));
  }, [hubs, anchor]);

  const pickDropoff = (hub) => {
    setDropoffHubId(hub?.id ?? null);
    saveDropoffHub(hub ? { id: hub.id, name: hub.name } : null);
  };

  const setStartPoint = (loc) => {
    const next = loc ? withShortLabel(loc) : null;
    setStart(next);
    saveStartPoint(next);
    setSelectedHubId(null);
    if (next) setRouteTab('pickup');
  };

  const setDestinationPoint = (loc) => {
    const next = loc ? withShortLabel(loc) : null;
    setDestination(next);
    saveDestination(next);
    setSelectedHubId(null);
    pickDropoff(null); // a new destination means a new drop-off hub
    if (next && isRide) setRouteTab('dropoff');
  };

  const swapRoute = () => {
    const [nextStart, nextDestination] = [destination, start];
    setStart(nextStart);
    saveStartPoint(nextStart);
    setDestination(nextDestination);
    saveDestination(nextDestination);
    setSelectedHubId(null);
    pickDropoff(null);
  };

  // Until the student picks one, the hub nearest the destination is the drop-off (same default as UI-04).
  const dropoffId = onDropoffTab ? (dropoffHubId ?? nearbyHubs[0]?.hub.id ?? null) : dropoffHubId;
  const activeHubId = selectedHubId ?? (onDropoffTab ? dropoffId : nearbyHubs[0]?.hub.id) ?? null;
  const pickedHub = hubs.find((h) => h.id === selectedHubId) ?? null;

  // Tapping a pin brings its card into view in the list.
  const selectFromMap = (hubId) => {
    setSelectedHubId(hubId);
    requestAnimationFrame(() => cardRefs.current.get(hubId)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };

  const openHub = (hub, meters) =>
    navigate(`/student/hub/${hub.id}?tab=${MODES[mode].detailTab}`, { state: { distance: meters } });

  const renderCard = (hub, meters) => {
    const isDropoff = onDropoffTab && hub.id === dropoffId;
    return (
      <div key={hub.id} ref={(el) => (el ? cardRefs.current.set(hub.id, el) : cardRefs.current.delete(hub.id))}>
        <HubCard
          name={hub.name}
          distance={meters != null ? formatDistance(meters) : null}
          resources={resourcesFor(mode, hub)}
          updated={formatUpdated(hub.updatedAt)}
          ctaLabel={onDropoffTab ? (isDropoff ? 'Drop off here ✓' : 'Drop off here') : MODES[mode].cta}
          selected={onDropoffTab ? isDropoff : hub.id === activeHubId}
          onSelect={() => setSelectedHubId(hub.id)}
          onCta={() => (onDropoffTab ? pickDropoff(hub) : openHub(hub, meters))}
        />
      </div>
    );
  };

  const listTitle = isRide
    ? routeTab === 'pickup'
      ? `Hubs near ${start?.shortLabel}`
      : `Drop-off hubs near ${destination?.shortLabel}`
    : `${MODES[mode].title} ${destination?.shortLabel}`;

  return (
    <>
      <StudentTopBar />
      <div className="relative z-20 bg-hub-surface px-4 py-2.5">
        {isRide ? (
          <RoutePlanner
            start={start}
            destination={destination}
            hubs={knownHubs}
            onStart={setStartPoint}
            onDestination={setDestinationPoint}
            onClearStart={() => setStartPoint(null)}
            onClearDestination={() => setDestinationPoint(null)}
            onSwap={swapRoute}
          />
        ) : (
          <SearchBar
            value={destination?.label}
            onLocationSelect={setDestinationPoint}
            onClear={() => setDestinationPoint(null)}
            hubs={knownHubs}
          />
        )}
      </div>
      <div className="flex gap-2 bg-hub-surface px-4 pt-2 pb-3">
        {Object.entries(MODES).map(([key, m]) => (
          <FilterChip
            key={key}
            active={mode === key}
            onClick={() => {
              setMode(key);
              setPickerOpen(false);
              setSelectedHubId(null);
            }}
          >
            {m.chip}
          </FilterChip>
        ))}
      </div>

      <div className="relative min-h-0 flex-1">
        <HubMap
          mode={mode}
          hubs={hubs}
          selectedHubId={activeHubId}
          onSelectHub={selectFromMap}
          destination={destination}
          origin={isRide ? start : null}
          focus={anchor}
        >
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
          {isRide && (start || destination) && status !== 'error' && (
            <div className="flex w-full gap-2" role="tablist" aria-label="Route hubs">
              {Object.entries(ROUTE_TABS).map(([key, t]) => (
                <FilterChip
                  key={key}
                  active={routeTab === key}
                  onClick={() => {
                    setRouteTab(key);
                    setSelectedHubId(null);
                  }}
                >
                  {t.label}
                </FilterChip>
              ))}
            </div>
          )}
          {status === 'error' ? (
            // §4 "Couldn't load resources" → retry the same request.
            <div className="flex w-full flex-col gap-3 pb-2">
              <Toast>Couldn’t load live hub data</Toast>
              <Button onClick={load}>Try again</Button>
            </div>
          ) : !anchor ? (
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
              ) : isRide && (start || destination) ? (
                <p className="text-sm text-hub-offline">{ROUTE_TABS[routeTab].missing}</p>
              ) : (
                <>
                  <h2 className="font-display text-base leading-[1.3] font-medium text-hub-ink">Where are you going?</h2>
                  <p className="text-sm text-hub-offline">
                    {isRide
                      ? 'Set a start point and a destination to see pickup and drop-off hubs.'
                      : `Search a destination to see hubs nearby, or tap one of the ${hubs.length} hubs on the map.`}
                  </p>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="flex w-full items-center justify-between gap-2">
                <h2 className="truncate font-display text-base leading-[1.3] font-medium text-hub-ink">{listTitle}</h2>
                <span className="shrink-0 text-xs text-hub-ink-subtle">
                  {status === 'loading' ? 'Updating…' : 'Updated just now'}
                </span>
              </div>
              <div className="hub-scroll -mr-2 flex w-full min-h-0 flex-col gap-3 overflow-y-auto pr-2">
                {nearbyHubs.length === 0 && status === 'ready' && (
                  <p className="text-sm text-hub-offline">No hubs found near this point.</p>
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
