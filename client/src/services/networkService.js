import { useEffect, useMemo, useState } from 'react';
import { isChargerOnline } from '@e-mobile-hub/shared/charging/policy';
import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import apiClient from './apiClient.js';
import { fetchHubResources } from './hubService.js';
// CHANGED: Import hydrateOrdersFromApi so live dispatch orders from PostgreSQL populate soStore automatically
import { getSoState, hydrateOrdersFromApi, useSoStore } from './soStore.js';

const fetchIncidents = async (options) => {
  const data = (await apiClient(API_V1_ROUTES.INCIDENTS, options)).data ?? [];
  return Array.isArray(data) ? data : data.items ?? [];
};

// ADDED: Fetch live dispatch orders, hubBalances, and suggestedPairs from PostgreSQL
const fetchDispatchData = async (options) => {
  const res = await apiClient('/api/v1/dispatch-orders', options);
  return res?.data ?? null;
};

// The 8 hubs of the Figma SO screens. Used when the API is unreachable so the SO pages still
// have a network to show; coordinates are approximate, resources are generated from the counts.
const DEMO_HUBS = [
  { id: 'HUB-01', name: 'Dĩ An Campus', address: 'Dormitory Zone B gate', operator: 'Phạm Hoàng Nam', lat: 10.8805, lng: 106.8054, fleet: 30, available: 24, parking: [40, 25], ports: [8, 8] },
  { id: 'HUB-02', name: 'Suối Tiên Metro', address: 'Metro Line 1 · exit 2', operator: 'Lê Quang Huy', lat: 10.8662, lng: 106.8013, fleet: 38, available: 6, parking: [48, 34], ports: [6, 6] },
  { id: 'HUB-03', name: 'Dormitory Zone A', address: 'Block A · ground floor', operator: 'Lê Văn Tài', lat: 10.8752, lng: 106.8115, fleet: 36, available: 31, parking: [56, 30], ports: [10, 10] },
  { id: 'HUB-04', name: 'Thủ Đức Market', address: 'Võ Văn Ngân · car park', operator: 'Võ Minh Khang', lat: 10.8495, lng: 106.7718, fleet: 28, available: 18, parking: [36, 29], ports: [6, 5], incidents: 1 },
  { id: 'HUB-05', name: 'Library & Learning Centre', address: 'Central Library, west side', operator: 'Đỗ Thu Trang', lat: 10.8712, lng: 106.7962, fleet: 24, available: 17, parking: [48, 46], ports: [12, 3], incidents: 1 },
  { id: 'HUB-06', name: 'Lý Thường Kiệt', address: '268 Lý Thường Kiệt · Q.10', operator: 'Ngô Thị Hạnh', lat: 10.7721, lng: 106.6578, fleet: 40, available: 22, parking: [52, 35], ports: [8, 8] },
  { id: 'HUB-07', name: 'Bến Thành Interchange', address: 'Metro hub · level B1', operator: 'Trịnh Bảo An', lat: 10.7725, lng: 106.698, fleet: 34, available: 9, parking: [44, 39], ports: [10, 0], incidents: 3 },
  { id: 'HUB-08', name: 'Thảo Điền Metro', address: 'Metro Line 1 · exit 1', operator: 'Võ Minh Khang', lat: 10.8025, lng: 106.735, fleet: 34, available: 14, parking: [36, 27], ports: [6, 6] },
];

const DEMO_INCIDENTS = [
  { id: 'INC-2041', hubId: 'HUB-07', title: 'All charging ports offline', targetType: 'CHARGING_POINT', targetCode: 'CP-07-01', reporter: 'Hub sensor', description: 'Every port at the hub stopped reporting at 14:05; sessions in progress were cut.', reportedAt: '2026-11-01T14:06:00' },
  { id: 'INC-2040', hubId: 'HUB-05', title: 'Charging point won’t start sessions', targetType: 'CHARGING_POINT', targetCode: 'CP-05-07', reporter: 'Nguyễn An (student)', description: 'Tapped card three times, the point beeps and shows E-21.', reportedAt: '2026-11-01T13:58:00' },
  { id: 'INC-2039', hubId: 'HUB-07', title: 'Brake fault reported on return', targetType: 'VEHICLE', targetCode: 'V-0712', reporter: 'Trần Bình (student)', description: 'Rear brake very weak after a downhill ride.', reportedAt: '2026-11-01T11:20:00' },
  { id: 'INC-2038', hubId: 'HUB-07', title: 'Damaged charging cable', targetType: 'CONNECTOR', targetCode: 'CP-07-04', reporter: 'Hub operator', description: 'Cable sheath split near the plug.', reportedAt: '2026-11-01T09:45:00' },
  { id: 'INC-2036', hubId: 'HUB-04', title: 'Bay sensor stuck on occupied', targetType: 'PARKING_SPACE', targetCode: 'P-04-12', reporter: 'Hub sensor', description: 'Bay shows occupied for 6 h with no vehicle.', reportedAt: '2026-10-31T22:10:00' },
];

const upper = (s) => String(s ?? '').toUpperCase();
const pad = (n) => String(n).padStart(2, '0');
const VEHICLE_KINDS = { 'type-1': 'E-bike', 'type-2': 'E-motorcycle', 'type-3': 'E-moped' };
const OPEN_INCIDENT = ['REPORTED', 'ASSIGNED', 'IN_PROGRESS'];

function demoResources() {
  const vehicles = [];
  const parking = [];
  const charging = [];
  DEMO_HUBS.forEach((h, hi) => {
    const n = hi + 1;
    for (let i = 0; i < h.fleet; i++) {
      const status = i < h.available ? 'AVAILABLE' : ['IN_USE', 'CHARGING', 'RESERVED', 'MAINTENANCE'][i % 4];
      vehicles.push({ id: `V-${pad(n)}${pad(i + 1)}`, code: `V-0${n}${pad(i + 1)}`, hubId: h.id, kind: i % 5 === 4 ? 'E-scooter' : 'E-bike', status, battery: 35 + ((i * 37 + n * 11) % 64) });
    }
    for (let i = 0; i < h.parking[0]; i++) {
      parking.push({ id: `P-${pad(n)}-${pad(i + 1)}`, code: `P-${pad(n)}-${pad(i + 1)}`, hubId: h.id, status: i < h.parking[1] ? (i % 6 === 5 ? 'RESERVED' : 'OCCUPIED') : 'AVAILABLE', allowed: i % 4 === 3 ? 'E-motorcycle' : 'E-bike' });
    }
    for (let i = 0; i < h.ports[0]; i++) {
      const online = i < h.ports[1];
      const code = `CP-${pad(n)}-${pad(i + 1)}`;
      // Offline ports are planned works, except those an incident points at (all of HUB-07, CP-05-07).
      const faulted = h.id === 'HUB-07' || DEMO_INCIDENTS.some((x) => x.targetCode === code);
      charging.push({ id: code, code, hubId: h.id, power: 22, connector: 'Type 2', status: online && !faulted ? 'AVAILABLE' : faulted ? 'FAULTED' : 'MAINTENANCE', busy: online && i % 3 !== 2 });
    }
  });
  const incidents = DEMO_INCIDENTS.map((i) => ({ ...i, status: 'REPORTED' }));
  return { vehicles, parking, charging, incidents };
}

async function loadBase(signal) {
  const reqOpts = signal ? { signal } : undefined;
  try {
    // CHANGED: Fetch dispatch orders + live hubBalances/suggestedPairs alongside hub resources & incidents with AbortSignal support
    const [raw, incidents, dispatchData] = await Promise.all([
      fetchHubResources(reqOpts),
      fetchIncidents(reqOpts).catch(() => []),
      fetchDispatchData(reqOpts).catch(() => null),
    ]);
    if (dispatchData?.items) {
      hydrateOrdersFromApi(dispatchData.items);
    }
    const balanceByHub = Object.fromEntries((dispatchData?.hubBalances ?? []).map((b) => [b.hubId, b]));
    const hubs = raw.hubs
      .map((hub, i) => ({
        id: hub.id ?? hub.hubId,
        name: hub.name,
        address: hub.address ?? '',
        operator: balanceByHub[hub.id ?? hub.hubId]?.hubOperatorName ?? hub.hubOperatorName ?? null,
        totalParkingCapacity: hub.totalParkingCapacity ?? 20,
        balance: balanceByHub[hub.id ?? hub.hubId] ?? null,
        lat: Number(hub.location?.latitude ?? hub.latitude),
        lng: Number(hub.location?.longitude ?? hub.longitude),
        status: upper(hub.status) === 'INACTIVE' ? 'DEACTIVATED' : 'ACTIVE',
        createdAt: hub.createdAt ?? null,
        order: i,
      }))
      .filter((h) => Number.isFinite(h.lat) && Number.isFinite(h.lng));
    if (!hubs.length) throw new Error('No hubs');
    return {
      source: 'live',
      hubs,
      hubBalances: dispatchData?.hubBalances ?? [],
      suggestedPairs: dispatchData?.suggestedPairs ?? [],
      vehicles: raw.vehicles.map((v) => ({ id: v.id, code: v.code ?? v.id, hubId: v.currentHubId ?? null, kind: VEHICLE_KINDS[v.vehicleTypeId] ?? 'Vehicle', status: upper(v.status), battery: v.currentBatterySoc ?? null })),
      parking: raw.parking.map((p) => ({ id: p.id, code: p.slotNumber ?? p.id, hubId: p.hubId, status: upper(p.status), allowed: p.allowedVehicleType ?? '' })),
      // CHANGED: Read live `busy` status from Backend active charging sessions/reservations instead of hardcoding false
      charging: raw.charging.map((c) => ({ id: c.id, code: c.code ?? c.id, hubId: c.hubId, power: c.maxPowerKw ?? null, connector: c.model ?? '', status: upper(c.status), busy: Boolean(c.busy ?? c.isBusy ?? false) })),
      incidents: incidents.map((i) => ({ id: i.code ?? i.id, uuid: i.id, hubId: i.hubId, title: i.title, targetType: i.targetType, targetCode: i.equipmentCode ?? i.targetId ?? '', reporter: i.reporterId ?? '', description: i.description ?? '', severity: upper(i.severity || 'MEDIUM'), reportedAt: i.reportedAt ?? i.createdAt, status: upper(i.status ?? i.incidentStatus) })),
    };
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    return {
      source: 'demo',
      hubBalances: [],
      suggestedPairs: [],
      hubs: DEMO_HUBS.map((h, i) => ({ id: h.id, name: h.name, address: h.address, operator: h.operator, lat: h.lat, lng: h.lng, status: 'ACTIVE', createdAt: '2026-03-03', order: i })),
      ...demoResources(),
    };
  }
}

export const DEFAULT_SETTINGS = { openingHours: '06:00 – 23:00', capacityAlert: 85, redirectAt: 90, shortageBelow: 15 };

/** Merges the fetched network with SO edits from soStore and derives the per-hub summary. */
export function buildNetwork(base, store) {
  const charging = [...base.charging, ...store.addedCharging].map((c) => ({ ...c, ...store.chargingEdits[c.id] }));
  const incidents = base.incidents.map((i) => ({ ...i, ...store.incidents[i.id] }));
  const hubs = [...base.hubs, ...store.addedHubs].map((h, i) => {
    const hub = { ...h, ...store.hubEdits[h.id] };
    const settings = { ...DEFAULT_SETTINGS, ...hub.settings };
    const vehicles = base.vehicles.filter((v) => v.hubId === h.id);
    const parking = base.parking.filter((p) => p.hubId === h.id);
    const points = charging.filter((c) => c.hubId === h.id);
    const open = incidents.filter((x) => x.hubId === h.id && OPEN_INCIDENT.includes(x.status));
    const summary = {
      ...hub,
      settings,
      code: hub.code ?? (/^HUB-\d+$/.test(h.id) ? h.id : `HUB-${pad(i + 1)}`),
      fleet: vehicles.length,
      vehiclesAvailable: vehicles.filter((v) => v.status === 'AVAILABLE').length,
      parkingTotal: parking.length,
      parkingUsed: parking.filter((p) => p.status === 'OCCUPIED' || p.status === 'RESERVED').length,
      portsTotal: points.length,
      portsOnline: points.filter((c) => isChargerOnline(c.status)).length,
      openIncidents: open.length,
    };
    return { ...summary, health: hubHealth(summary) };
  });
  const sum = (key) => hubs.reduce((a, h) => a + h[key], 0);
  // CHANGED: Count full shared fleet including vehicles currently IN_USE (currentHubId === null)
  const totalFleet = base.vehicles.length;
  const atHubs = base.vehicles.filter((v) => Boolean(v.hubId)).length;
  const inUse = base.vehicles.filter((v) => v.status === 'IN_USE' || !v.hubId).length;
  const portsBusy = charging.filter((c) => c.busy).length;
  return {
    source: base.source,
    hubs,
    hubBalances: base.hubBalances ?? [],
    suggestedPairs: base.suggestedPairs ?? [],
    vehicles: base.vehicles,
    parking: base.parking,
    charging,
    incidents,
    totals: {
      hubs: hubs.length,
      fleet: totalFleet,
      atHubs,
      inUse,
      available: sum('vehiclesAvailable'),
      parkingUsed: sum('parkingUsed'),
      parkingTotal: sum('parkingTotal'),
      portsTotal: sum('portsTotal'),
      portsBusy,
      openIncidents: sum('openIncidents'),
    },
  };
}

export const isShort = (hub) => hub.fleet > 0 && (hub.vehiclesAvailable / hub.fleet) * 100 < (hub.settings?.shortageBelow ?? 15);
export const isParkingTight = (hub) => hub.parkingTotal > 0 && (hub.parkingUsed / hub.parkingTotal) * 100 >= (hub.settings?.capacityAlert ?? 85);
export const isChargingLow = (hub) => hub.portsTotal > 0 && hub.portsOnline < hub.portsTotal / 2;

/** SO-02 status column: Normal, Limited (a threshold crossed) or Deactivated. */
export function hubHealth(hub) {
  if (hub.status === 'DEACTIVATED') return 'deactivated';
  return isShort(hub) || isParkingTight(hub) || isChargingLow(hub) || hub.openIncidents >= 3 ? 'limited' : 'normal';
}

// CHANGED: Shared reactive cache with TTL, AbortController cancellation, subscription notification,
// invalidation debounce, periodic polling, and tab-visibility / focus / online re-sync.
const CACHE_TTL_MS = 15_000;
const POLL_INTERVAL_MS = 20_000;
const INVALIDATE_DEBOUNCE_MS = 250;

const networkCache = {
  base: null,
  loading: false,
  error: null,
  stale: true,
  updatedAt: 0,
};

let inFlightPromise = null;
let activeController = null;
let invalidateTimer = null;
let pollTimer = null;
let autoRefreshActive = false;
const listeners = new Set();

function notifyListeners() {
  const snapshotState = { ...networkCache };
  listeners.forEach((fn) => fn(snapshotState));
}

function isCacheFresh() {
  return Boolean(networkCache.base) && !networkCache.stale && Date.now() - networkCache.updatedAt < CACHE_TTL_MS;
}

export function refreshNetwork({ force = true } = {}) {
  if (!force && isCacheFresh()) {
    return Promise.resolve(networkCache.base);
  }
  if (!force && inFlightPromise) {
    return inFlightPromise;
  }
  if (activeController) {
    activeController.abort();
  }
  const controller = new AbortController();
  activeController = controller;
  networkCache.loading = true;
  networkCache.error = null;
  notifyListeners();

  const req = loadBase(controller.signal)
    .then((b) => {
      if (activeController === controller) {
        activeController = null;
      }
      networkCache.base = b;
      networkCache.loading = false;
      networkCache.error = null;
      networkCache.stale = false;
      networkCache.updatedAt = Date.now();
      inFlightPromise = null;
      notifyListeners();
      return b;
    })
    .catch((err) => {
      if (err?.name === 'AbortError') {
        return networkCache.base;
      }
      if (activeController === controller) {
        activeController = null;
      }
      networkCache.loading = false;
      networkCache.error = err?.message || 'Failed to load network';
      inFlightPromise = null;
      notifyListeners();
      return networkCache.base;
    });

  inFlightPromise = req;
  return req;
}

export function invalidateNetwork({ debounced = true } = {}) {
  networkCache.stale = true;
  notifyListeners();
  if (listeners.size === 0) return;

  if (!debounced) {
    if (invalidateTimer) {
      clearTimeout(invalidateTimer);
      invalidateTimer = null;
    }
    refreshNetwork({ force: true });
    return;
  }

  if (invalidateTimer) clearTimeout(invalidateTimer);
  invalidateTimer = setTimeout(() => {
    invalidateTimer = null;
    if (listeners.size > 0) {
      refreshNetwork({ force: true });
    }
  }, INVALIDATE_DEBOUNCE_MS);
}

function handleVisibilityOrFocus() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  if (listeners.size > 0 && !isCacheFresh()) {
    refreshNetwork({ force: true });
  }
}

function handleOnline() {
  if (listeners.size > 0) {
    refreshNetwork({ force: true });
  }
}

function startAutoRefresh() {
  if (autoRefreshActive || typeof window === 'undefined') return;
  autoRefreshActive = true;
  document.addEventListener('visibilitychange', handleVisibilityOrFocus);
  window.addEventListener('focus', handleVisibilityOrFocus);
  window.addEventListener('online', handleOnline);
  pollTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (listeners.size > 0) {
      refreshNetwork({ force: true });
    }
  }, POLL_INTERVAL_MS);
}

function stopAutoRefresh() {
  if (!autoRefreshActive || typeof window === 'undefined') return;
  autoRefreshActive = false;
  document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
  window.removeEventListener('focus', handleVisibilityOrFocus);
  window.removeEventListener('online', handleOnline);
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (invalidateTimer) {
    clearTimeout(invalidateTimer);
    invalidateTimer = null;
  }
  if (activeController) {
    activeController.abort();
    activeController = null;
    inFlightPromise = null;
  }
}

/** React hook: reactive merged network, auto-updated on refreshNetwork(), Socket.IO invalidation, polling & tab focus. */
export function useNetwork() {
  const [cacheState, setCacheState] = useState(() => ({ ...networkCache }));
  const store = useSoStore();

  useEffect(() => {
    const listener = (next) => setCacheState(next);
    listeners.add(listener);
    if (listeners.size === 1) startAutoRefresh();

    if (!isCacheFresh()) {
      refreshNetwork({ force: false });
    } else {
      setCacheState({ ...networkCache });
    }

    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) stopAutoRefresh();
    };
  }, []);

  return useMemo(() => {
    if (!cacheState.base) return null;
    return {
      ...buildNetwork(cacheState.base, store),
      loading: cacheState.loading,
      error: cacheState.error,
      stale: cacheState.stale,
      updatedAt: cacheState.updatedAt ? new Date(cacheState.updatedAt) : null,
    };
  }, [cacheState, store]);
}

/** One-shot snapshot for the simulation engine (UI-16) — same shape as useNetwork().hubs. */
export async function fetchNetworkSnapshot() {
  const base = await refreshNetwork({ force: !isCacheFresh() });
  return buildNetwork(base, getSoState());
}
