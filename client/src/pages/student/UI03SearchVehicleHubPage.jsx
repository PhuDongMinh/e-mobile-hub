import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
// ADDED: Anchor default schedule window to accelerated simulation clock
import { simNowMs } from '../../services/clockService.js';
import { HubServiceMode } from '@e-mobile-hub/shared/domain/enum';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import SearchBar from '../../components/SearchBar';
import HubCard from '../../components/student/HubCard.jsx';
import HubMap from '../../components/student/HubMap.jsx';
import SchedulePopup from '../../components/student/SchedulePopup.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import FilterChip from '../../components/ui/FilterChip.jsx';
import Icon from '../../components/ui/Icon.jsx';
import Toast from '../../components/ui/Toast.jsx';
import useSocketRefresh from '../../hooks/useSocketRefresh.js';
import {
  countLabel,
  distanceMeters,
  formatDistance,
  isHubOpen,
  searchParkingChargingHubs,
  searchVehicleHubs,
} from '../../services/hubService.js';
import {
  getDestination,
  getDropoffHub,
  getStartPoint,
  saveDestination,
  saveDropoffHub,
  saveStartPoint,
} from '../../services/reservationService.js';
import { HOUR, MINUTE, ceilTo, fmtWindow } from '../../utils/time.js';

const MODES = {
  [HubServiceMode.VEHICLE]: { chip: 'Vehicle', title: 'Hubs near', cta: 'Reserve' },
  [HubServiceMode.PARK]: { chip: 'Park', title: 'Free spaces near', cta: 'Book' },
  [HubServiceMode.CHARGE]: { chip: 'Charge', title: 'Chargers near', cta: 'Request' },
};

const ROUTE_TABS = {
  pickup: { label: 'Hubs near start point', missing: 'Choose a start point to see hubs near it.' },
  dropoff: { label: 'Hubs near destination', missing: 'Search a destination to see drop-off hubs near it.' },
};

function defaultScheduleWindow(now = simNowMs()) {
  const start = ceilTo(now + 10 * MINUTE, 15).getTime();
  return { start, end: start + 2 * HOUR };
}

function resourcesFor(mode, hub) {
  if (mode === HubServiceMode.VEHICLE) {
    const v = hub.vehicles ?? {};
    return [
      { icon: 'bike', label: countLabel(v.eBike ?? 0, 'e-bike') },
      { icon: 'bike', label: countLabel(v.eMotorcycle ?? 0, 'e-motorcycle') },
      { icon: 'bike', label: countLabel(v.eMoped ?? 0, 'e-moped') },
    ];
  }
  if (mode === HubServiceMode.PARK) {
    const p = hub.parking ?? {};
    return [
      { icon: 'parking', label: `${p.availableWithoutCharger ?? 0} regular free` },
      { icon: 'charger', label: `${p.availableWithCharger ?? 0} w/ charger` },
      { icon: 'reservations', label: `${p.totalSpaces ?? hub.totalParkingCapacity ?? 0} total` },
    ];
  }
  const c = hub.charging ?? {};
  return [
    { icon: 'charger', label: countLabel(c.availableChargers ?? 0, 'charger free', 'chargers free') },
    { icon: 'activity', label: `${c.maxPowerKw ?? 0} kW max` },
    { icon: 'reservations', label: isHubOpen(hub) ? 'Open' : 'Closed' },
  ];
}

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

function RoutePlanner({ start, destination, hubs, onStart, onDestination, onClearStart, onClearDestination, onSwap }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex w-5 shrink-0 flex-col items-center gap-[5px] py-0.5" aria-hidden="true">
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
          placeholder="Choose your start point"
          hubs={hubs}
          onLocationSelect={onStart}
          onClear={onClearStart}
        />
        <SearchBar
          compact
          showLocate={false}
          showSubmit
          origin={start}
          value={destination?.label}
          ariaLabel="Destination"
          placeholder="Choose your destination"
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

function ServiceSearchPlanner({ mode, destination, scheduleWindow, hubs, onDestination, onClearDestination, onOpenSchedule, onResetSchedule }) {
  const placeholder = mode === HubServiceMode.CHARGE ? 'Where do you want to charge?' : 'Where do you want to park?';
  const scheduleLabel = scheduleWindow ? fmtWindow(scheduleWindow.start, scheduleWindow.end) : 'Now · Tap to pick schedule';

  return (
    <div className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-center gap-x-2.5 gap-y-2">
      <div className="flex items-center justify-center" aria-hidden="true">
        <Icon name="location" size={16} className="text-hub-ink" />
      </div>
      <SearchBar
        compact
        showLocate
        showSubmit={false}
        value={destination?.label}
        ariaLabel="Destination"
        placeholder={placeholder}
        hubs={hubs}
        onLocationSelect={onDestination}
        onClear={onClearDestination}
      />

      <div className="flex items-center justify-center" aria-hidden="true">
        <Icon name="activity" size={16} className="text-hub-primary-deep" />
      </div>
      <div className="flex min-h-10 min-w-0 items-center justify-between gap-2 rounded-full border border-hub-border bg-hub-surface pl-3.5 pr-2 py-1.5">
        <button
          type="button"
          onClick={onOpenSchedule}
          className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left text-[15px] font-medium"
        >
          <span className={`truncate ${scheduleWindow ? 'text-hub-ink' : 'text-hub-offline'}`}>{scheduleLabel}</span>
          <span className="shrink-0 text-xs font-medium text-hub-primary-deep"></span>
        </button>
        {scheduleWindow && (
          <button
            type="button"
            onClick={onResetSchedule}
            aria-label="Reset schedule to now"
            className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-xs text-hub-ink-muted hover:bg-hub-map"
          >
            ×
          </button>
        )}
      </div>
    </div>
  );
}

const withShortLabel = (loc) => ({ ...loc, shortLabel: loc.label.split(',')[0] });

function sortHubsByPoint(hubs, point) {
  if (!point) return [];
  return [...hubs]
    .map((hub) => ({
      hub,
      meters: distanceMeters(point, { lat: hub.latitude, lng: hub.longitude }),
    }))
    .sort((a, b) => a.meters - b.meters);
}

export default function UI03SearchVehicleHubPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState(HubServiceMode.VEHICLE);
  const [start, setStart] = useState(getStartPoint);
  const [destination, setDestination] = useState(getDestination);
  const [routeTab, setRouteTab] = useState(() => (getStartPoint() || !getDestination() ? 'pickup' : 'dropoff'));
  const [dropoffHubId, setDropoffHubId] = useState(() => getDropoffHub()?.id ?? null);
  const [parkChargeWindow, setParkChargeWindow] = useState(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [hubs, setHubs] = useState([]);
  const [status, setStatus] = useState('loading');
  const [selectedHubId, setSelectedHubId] = useState(null);
  const [collapsedIds, setCollapsedIds] = useState(() => new Set());
  const [sheetExpanded, setSheetExpanded] = useState(true);
  const [routeHint, setRouteHint] = useState('');
  const requestId = useRef(0);
  const cardRefs = useRef(new Map());

  const isVehicle = mode === HubServiceMode.VEHICLE;
  const onDropoffTab = isVehicle && routeTab === 'dropoff';

  // Fetch hubs only on mode change (vehicle uses now) or park/charge schedule change;
  // all point-to-hub distance calculations happen instantaneously on the client via Haversine.
  const load = useCallback(async ({ silent = false } = {}) => {
    const id = ++requestId.current;
    if (!silent) setStatus('loading');
    try {
      const result = isVehicle
        ? await searchVehicleHubs()
        : await searchParkingChargingHubs({ mode, window: parkChargeWindow });
      if (id !== requestId.current) return;
      setHubs(result.hubs ?? []);
      setStatus('ready');
    } catch {
      if (id === requestId.current && !silent) setStatus('error');
    }
  }, [isVehicle, mode, parkChargeWindow]);

  useEffect(() => {
    load();
  }, [load]);

  useSocketRefresh(
    [
      SOCKET_EVENTS.VEHICLE_STATUS_CHANGED,
      SOCKET_EVENTS.HUB_RESOURCES_UPDATED,
      SOCKET_EVENTS.RESERVATION_CREATED,
      SOCKET_EVENTS.RESERVATION_CANCELLED,
      SOCKET_EVENTS.TRIP_STARTED,
      SOCKET_EVENTS.TRIP_COMPLETED,
      SOCKET_EVENTS.PARKING_UPDATED,
      SOCKET_EVENTS.CHARGING_UPDATED,
      SOCKET_EVENTS.CHARGING_STATION_STATUS_CHANGED,
      SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED,
      SOCKET_EVENTS.CHARGING_POLICY_UPDATED,
    ],
    () => load({ silent: true })
  );

  const hubsNearStart = useMemo(() => sortHubsByPoint(hubs, start), [hubs, start]);
  const hubsNearDest = useMemo(() => sortHubsByPoint(hubs, destination), [hubs, destination]);

  // Keep drop-off hub synchronized with destination (nearest hub by default if user hasn't overridden)
  useEffect(() => {
    if (!isVehicle || !destination) return;
    if (hubsNearDest.length === 0) return;
    const exists = dropoffHubId && hubs.some((h) => h.id === dropoffHubId);
    if (!exists) {
      const nearest = hubsNearDest[0].hub;
      setDropoffHubId(nearest.id);
      saveDropoffHub({ id: nearest.id, name: nearest.name });
    }
  }, [isVehicle, destination, hubs, hubsNearDest, dropoffHubId]);

  const nearbyHubs = isVehicle ? (onDropoffTab ? hubsNearDest : hubsNearStart) : hubsNearDest;
  const anchor = isVehicle ? (routeTab === 'pickup' ? start : destination) : destination;

  const pickDropoff = (hub) => {
    setDropoffHubId(hub?.id ?? null);
    saveDropoffHub(hub ? { id: hub.id, name: hub.name } : null);
    setRouteHint('');
  };

  const setStartPoint = (loc) => {
    const next = loc ? withShortLabel(loc) : null;
    setStart(next);
    saveStartPoint(next);
    setSelectedHubId(null);
    setRouteHint('');
    if (next) setRouteTab('pickup');
  };

  const setDestinationPoint = (loc) => {
    const next = loc ? withShortLabel(loc) : null;
    setDestination(next);
    saveDestination(next);
    setSelectedHubId(null);
    setRouteHint('');
    pickDropoff(null);
    if (next && isVehicle) setRouteTab('dropoff');
  };

  const swapRoute = () => {
    const [nextStart, nextDestination] = [destination, start];
    setStart(nextStart);
    saveStartPoint(nextStart);
    setDestination(nextDestination);
    saveDestination(nextDestination);
    setSelectedHubId(null);
    setRouteHint('');
    pickDropoff(null);
  };

  const effectiveDropoffId = dropoffHubId ?? hubsNearDest[0]?.hub.id ?? null;
  const focusHubId = selectedHubId ?? (onDropoffTab ? effectiveDropoffId : nearbyHubs[0]?.hub.id) ?? null;
  const pickedHub = hubs.find((h) => h.id === selectedHubId) ?? null;

  const selectFromMap = (hubId) => {
    setSelectedHubId(hubId);
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      next.delete(hubId);
      return next;
    });
    setSheetExpanded(true);
    requestAnimationFrame(() => cardRefs.current.get(hubId)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };

  const toggleCard = (hubId) => {
    if (focusHubId === hubId) {
      setSelectedHubId(hubId);
      setCollapsedIds((prev) => {
        const next = new Set(prev);
        if (next.has(hubId)) next.delete(hubId);
        else next.add(hubId);
        return next;
      });
      return;
    }
    setSelectedHubId(hubId);
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      next.delete(hubId);
      return next;
    });
  };

  const openHub = (hub, meters) => {
    if (isVehicle) {
      if (!start || !destination || !effectiveDropoffId) {
        setSelectedHubId(hub.id);
        const selector = !destination ? 'input[aria-label="Destination"]' : 'input[aria-label="Start point"]';
        document.querySelector(selector)?.focus();
        return;
      }
      navigate(`/student/hub/${hub.id}/vehicle`, { state: { distance: meters } });
      return;
    }

    const query = new URLSearchParams({ mode });
    if (parkChargeWindow?.start && parkChargeWindow?.end) {
      query.set('start', String(parkChargeWindow.start));
      query.set('end', String(parkChargeWindow.end));
    }
    navigate(`/student/hub/${hub.id}/parking-charging?${query}`, { state: { distance: meters } });
  };

  const renderCard = (hub, meters) => {
    const isDropoff = onDropoffTab && hub.id === effectiveDropoffId;
    const isSelected = onDropoffTab ? isDropoff : hub.id === focusHubId;
    const isExpanded = hub.id === focusHubId && !collapsedIds.has(hub.id);

    return (
      <div key={hub.id} ref={(el) => (el ? cardRefs.current.set(hub.id, el) : cardRefs.current.delete(hub.id))}>
        <HubCard
          name={hub.name}
          distance={meters != null ? formatDistance(meters) : null}
          resources={resourcesFor(mode, hub)}
          updated="Updated just now"
          ctaLabel={onDropoffTab ? (isDropoff ? 'Chosen ✓' : 'Choose') : MODES[mode].cta}
          selected={isSelected}
          expanded={isExpanded}
          onSelect={() => toggleCard(hub.id)}
          onCta={() => (onDropoffTab ? pickDropoff(hub) : openHub(hub, meters))}
        />
      </div>
    );
  };

  const listTitle = isVehicle
    ? routeTab === 'pickup'
      ? `Hubs near ${start?.shortLabel}`
      : `Drop-off hubs near ${destination?.shortLabel}`
    : `${MODES[mode].title} ${destination?.shortLabel}`;

  return (
    <>
      <StudentTopBar />
      <div className="relative z-20 bg-hub-surface px-4 py-2.5">
        {isVehicle ? (
          <RoutePlanner
            start={start}
            destination={destination}
            hubs={hubs}
            onStart={setStartPoint}
            onDestination={setDestinationPoint}
            onClearStart={() => setStartPoint(null)}
            onClearDestination={() => setDestinationPoint(null)}
            onSwap={swapRoute}
          />
        ) : (
          <ServiceSearchPlanner
            mode={mode}
            destination={destination}
            scheduleWindow={parkChargeWindow}
            hubs={hubs}
            onDestination={setDestinationPoint}
            onClearDestination={() => setDestinationPoint(null)}
            onOpenSchedule={() => setScheduleOpen(true)}
            onResetSchedule={() => setParkChargeWindow(null)}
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
              setScheduleOpen(false);
              setSelectedHubId(null);
              setRouteHint('');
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
          selectedHubId={focusHubId}
          onSelectHub={selectFromMap}
          destination={destination}
          origin={isVehicle ? start : null}
          focus={anchor}
        />

        <section
          className={`absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-3 rounded-t-[20px] bg-hub-surface px-4 pt-2.5 pb-4 shadow-hub-sheet transition-[max-height] duration-300 ease-out ${
            sheetExpanded ? 'max-h-[340px]' : 'max-h-[72px] overflow-hidden'
          }`}
        >
          <button
            type="button"
            onClick={() => setSheetExpanded((open) => !open)}
            aria-label={sheetExpanded ? 'Collapse hub list' : 'Expand hub list'}
            aria-expanded={sheetExpanded}
            className="flex w-full cursor-pointer flex-col items-center py-0.5"
          >
            <span className="h-1 w-9 shrink-0 rounded-full bg-hub-border" />
          </button>

          {routeHint && (
            <div className="w-full shrink-0">
              <Toast>{routeHint}</Toast>
            </div>
          )}

          {isVehicle && (start || destination) && status !== 'error' && (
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
              ) : isVehicle && (start || destination) ? (
                <p className="text-sm text-hub-offline">{ROUTE_TABS[routeTab].missing}</p>
              ) : (
                <>
                  <h2 className="font-display text-base leading-[1.3] font-medium text-hub-ink">Where are you going?</h2>
                  <p className="text-sm text-hub-offline">
                    {isVehicle
                      ? 'Set a start point and a destination to see pickup and drop-off hubs.'
                      : `Search a location to see hubs nearby, or tap one of the ${hubs.length} hubs on the map.`}
                  </p>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="flex w-full items-center justify-between gap-2">
                <h2 className="truncate font-display text-base leading-[1.3] font-medium text-hub-ink">{listTitle}</h2>
                {status === 'loading' && <span className="shrink-0 text-xs text-hub-ink-subtle">Updating…</span>}
              </div>
              <div className="hub-scroll -mr-2 flex w-full min-h-0 flex-col gap-3 overflow-y-auto pr-2 pb-12">
                {nearbyHubs.length === 0 && status === 'ready' && (
                  <p className="text-sm text-hub-offline">No hubs found near this point.</p>
                )}
                {nearbyHubs.map(({ hub, meters }) => renderCard(hub, meters))}
              </div>
            </>
          )}
        </section>
      </div>

      <SchedulePopup
        open={scheduleOpen}
        title={mode === HubServiceMode.CHARGE ? 'Schedule charging' : 'Schedule parking'}
        hubName="University Village hubs"
        initial={parkChargeWindow ?? defaultScheduleWindow()}
        onCancel={() => setScheduleOpen(false)}
        onConfirm={(startMs, endMs) => {
          setParkChargeWindow({ start: startMs, end: endMs });
          setScheduleOpen(false);
        }}
      />
    </>
  );
}
