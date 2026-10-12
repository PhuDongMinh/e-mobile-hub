import { useCallback, useEffect, useMemo, useState } from 'react';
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
  VEHICLE_TYPES,
  countLabel,
  distanceMeters,
  fetchHubResources,
  formatDistance,
  formatUpdated,
} from '../../services/hubService.js';
import { getDestination, saveDestination } from '../../services/reservationService.js';

const MODES = {
  ride: { chip: 'Ride', title: 'Hubs near', cta: 'Reserve' },
  park: { chip: 'Park', title: 'Free spaces near', cta: 'Book space' },
  charge: { chip: 'Charge', title: 'Chargers near', cta: 'Request charging' },
};

function timeWindowLabel(now = new Date()) {
  const fmt = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const start = new Date(now);
  start.setMinutes(Math.ceil(start.getMinutes() / 30) * 30, 0, 0);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  return `Today · ${fmt(start)}–${fmt(end)}`;
}

function resourcesFor(mode, hub, data) {
  if (mode === 'ride') {
    const available = data.vehicles.filter((v) => v.currentHubId === hub.id && v.status === 'AVAILABLE');
    return Object.entries(VEHICLE_TYPES).map(([typeId, type]) => ({
      icon: 'bike',
      label: countLabel(available.filter((v) => v.vehicleTypeId === typeId).length, type.label.toLowerCase(), type.plural),
    }));
  }
  if (mode === 'park') {
    const free = data.parking.filter((p) => p.hubId === hub.id && p.status === 'AVAILABLE').length;
    return [
      { icon: 'parking', label: `${free} free` },
      { icon: 'parking', label: `${hub.totalParkingCapacity} total` },
      { icon: 'reservations', label: hub.status === 'ACTIVE' ? 'Open' : 'Closed' },
    ];
  }
  const points = data.charging.filter((c) => c.hubId === hub.id);
  const working = points.filter((c) => c.status === 'OPERATIONAL');
  const maxKw = Math.max(0, ...points.map((c) => c.maxPowerKw ?? 0));
  return [
    { icon: 'charger', label: countLabel(points.length, 'port') },
    { icon: 'activity', label: `${maxKw} kW` },
    { icon: 'reservations', label: working.length > 0 ? 'Available' : 'Unavailable' },
  ];
}

export default function UI03SearchVehicleHubPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState('ride');
  const [destination, setDestination] = useState(getDestination);
  const [data, setData] = useState({ hubs: [], vehicles: [], parking: [], charging: [] });
  const [status, setStatus] = useState('loading');
  const [selectedHubId, setSelectedHubId] = useState(null);

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      setData(await fetchHubResources());
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const nearbyHubs = useMemo(() => {
    if (!destination) return [];
    return data.hubs
      .map((hub) => ({ hub, meters: distanceMeters(destination, { lat: hub.latitude, lng: hub.longitude }) }))
      .sort((a, b) => a.meters - b.meters);
  }, [data.hubs, destination]);

  const handleLocationSelect = (loc) => {
    const next = { ...loc, shortLabel: loc.label.split(',')[0] };
    setDestination(next);
    saveDestination(next);
    setSelectedHubId(null);
  };

  const activeHubId = selectedHubId ?? nearbyHubs[0]?.hub.id ?? null;

  const openHub = (hub, meters) => {
    if (mode === 'park') navigate(`/student/parking?hubId=${hub.id}`);
    else if (mode === 'charge') navigate(`/student/charging?hubId=${hub.id}`);
    else navigate(`/student/hub/${hub.id}`, { state: { distance: meters } });
  };

  return (
    <>
      <StudentTopBar />
      <div className="relative z-20 bg-hub-surface px-4 py-2.5">
        <SearchBar onLocationSelect={handleLocationSelect} />
      </div>
      <div className="flex gap-2 bg-hub-surface px-4 pt-2 pb-3">
        {Object.entries(MODES).map(([key, m]) => (
          <FilterChip key={key} active={mode === key} onClick={() => setMode(key)}>
            {m.chip}
          </FilterChip>
        ))}
      </div>

      <div className="relative min-h-0 flex-1">
        <HubMap
          mode={mode}
          hubs={data.hubs}
          selectedHubId={activeHubId}
          onSelectHub={setSelectedHubId}
          destination={destination}
        >
          {mode === 'park' && (
            <div className="absolute top-3 left-4 flex items-center gap-2 rounded-full border border-hub-border bg-hub-surface px-3 py-2 text-sm leading-[1.4] font-medium text-hub-ink shadow-hub-pill">
              <Icon name="activity" size={16} />
              {timeWindowLabel()}
              <img src={chevronDown} alt="" width="12" height="12" />
            </div>
          )}
          {mode === 'charge' && (
            <div className="absolute top-3 left-4 flex items-center gap-2 rounded-full border border-hub-border bg-hub-surface px-3 py-2 text-sm leading-[1.4] font-medium text-hub-ink shadow-hub-pill">
              <Icon name="charger" size={16} />
              Request once your vehicle is at the hub
            </div>
          )}
        </HubMap>

        <section className="absolute inset-x-0 bottom-0 flex max-h-[320px] flex-col items-center gap-3 rounded-t-[20px] bg-hub-surface px-4 pt-2.5 pb-4 shadow-hub-sheet">
          <span className="h-1 w-9 shrink-0 rounded-full bg-hub-border" />
          {status === 'error' ? (
            <div className="flex w-full flex-col gap-3 pb-2">
              <Toast>Couldn’t load live hub data</Toast>
              <Button onClick={load}>Try again</Button>
            </div>
          ) : !destination ? (
            <div className="flex w-full flex-col gap-3 pb-2">
              <h2 className="font-display text-base leading-[1.3] font-medium text-hub-ink">Where are you going?</h2>
              <p className="text-sm text-hub-offline">Search a destination to see hubs nearby.</p>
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
                {nearbyHubs.map(({ hub, meters }) => (
                  <HubCard
                    key={hub.id}
                    name={hub.name}
                    distance={formatDistance(meters)}
                    resources={resourcesFor(mode, hub, data)}
                    updated={formatUpdated(hub.updatedAt)}
                    ctaLabel={MODES[mode].cta}
                    selected={hub.id === activeHubId}
                    onSelect={() => setSelectedHubId(hub.id)}
                    onCta={() => openHub(hub, meters)}
                  />
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
