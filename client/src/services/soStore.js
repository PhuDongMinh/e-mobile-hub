import { useSyncExternalStore } from 'react';
// ADDED: Import apiClient & getSession for PostgreSQL sync and dynamic actor name
import apiClient from './apiClient.js';
import { getSession } from './authService.js';

// Operations state that has no backend endpoint yet (dispatch orders, incident triage, charging
// policies, hub edits, hub-operator stock, maintenance task progress). One store shared by the SO, HO
// and MT workspaces so each side sees the others' actions; kept in localStorage and synced across tabs.
// Every mutation also appends an audit entry, which is what SO-07 Audit log lists.
// CHANGED: Bump store version to v5 so stale cached demo entries (mtHistory, Trần Quốc Minh, HUB-05) are cleared automatically
const KEY = 'emh:so:store:v5';
const currentActor = (fallback = 'System Operator') => getSession()?.user?.fullName || fallback;

const BATTERY = [92, 88, 85, 84, 81, 79, 77, 76, 74, 72, 70, 68, 66, 64, 61, 58, 55, 43, 24, 18];

const SEED = {
  hubEdits: {}, // hubId -> partial hub fields (name, address, status, settings…)
  addedHubs: [],
  addedCharging: [], // charging points created in SO-02C
  chargingEdits: {}, // charging point id -> { status, note }
  // CHANGED: Start with empty orders array so live PostgreSQL orders load without flashing fake RDO-319/318/311
  orders: [],
  // Offline fallback stock when API is unreachable
  ho: {
    available: 0, reserved: 0, charging: 0, repair: 0, parkingUsed: 0, portsOnline: 0, seen: [],
    vehicles: BATTERY.map((battery, i) => ({ id: `V-01${String(i + 1).padStart(2, '0')}`, battery })),
  },
  // CHANGED: Remove hardcoded demo tasks/mtHistory/incidents (hydrated from live PostgreSQL APIs)
  tasks: {},
  mtSeen: [],
  // ADDED: Track read notification IDs for System Operator header notification panel
  soSeen: [],
  mtHistory: [],
  incidents: {},
  // CHANGED: Use real seeded hubs (HUB-02, HUB-03) and generic System Operator instead of hardcoded Trần Quốc Minh / HUB-05
  policies: [
    { id: 'balanced', name: 'Balanced', version: 2, status: 'active', isDefault: true, hubs: [], start: 0, end: 24, days: 'Every day', rules: [{ key: 'battery', value: 20 }, { key: 'reservation' }, { key: 'fifo' }], editedAt: '2026-09-02T10:00:00', editedBy: 'System Operator' },
    { id: 'evening-peak', name: 'Evening peak priority', version: 3, status: 'active', hubs: ['HUB-02', 'HUB-03'], start: 16, end: 20, days: 'Mon–Fri', rules: [{ key: 'reservation', value: 60 }, { key: 'battery', value: 15 }, { key: 'private' }], editedAt: '2026-09-12T09:30:00', editedBy: 'System Operator' },
    { id: 'night-fill', name: 'Night fill', version: 1, status: 'draft', hubs: [], start: 22, end: 6, days: 'Every day', rules: [{ key: 'fleet', value: 90 }, { key: 'defer', value: 5 }], editedAt: '2026-09-18T21:05:00', editedBy: 'System Operator' },
  ],
  audit: [],
  seq: { order: 319, audit: 1 },
};

let state = load();
const listeners = new Set();

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return saved ? { ...SEED, ...saved, seq: { ...SEED.seq, ...saved.seq } } : structuredClone(SEED);
  } catch {
    return structuredClone(SEED);
  }
}

function commit(next) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the change still applies for this session.
  }
  listeners.forEach((fn) => fn());
}

// Another tab (e.g. the HO or MT workspace) changed the store: pick it up here too.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    state = load();
    listeners.forEach((fn) => fn());
  });
}

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const getSoState = () => state;
export const useSoStore = (select = (s) => s) => select(useSyncExternalStore(subscribe, getSoState, getSoState));

/** Applies `change(draft)` and records it in the audit log; HO and MT pass their own actor and role. */
export function act({ action, target, detail, module, actor = currentActor(), role = 'System Operator' }, change) {
  const draft = structuredClone(state);
  change?.(draft);
  draft.audit.unshift({
    id: `AUD-${String(draft.seq.audit).padStart(5, '0')}`,
    at: new Date().toISOString(),
    actor,
    role,
    module,
    action,
    target,
    detail,
  });
  draft.seq.audit += 1;
  commit(draft);
}

/** Applies `change(draft)` without an audit entry — for per-user UI state such as read notifications. */
export function patch(change) {
  const draft = structuredClone(state);
  change(draft);
  commit(draft);
}

export function nextOrderCode() {
  return `RDO-${state.seq.order + 1}`;
}

export function resetSoStore() {
  commit(structuredClone(SEED));
}

// ADDED: Map Backend DispatchOrderDetailDto -> UI order shape for UI-11 & UI-13 (SO + HO)
export function mapApiOrderToUi(o) {
  const hm = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : undefined);
  const status = o.uiStatus || { PENDING: 'awaiting', IN_TRANSIT: 'transit', COMPLETED: o.isPartial ? 'partial' : 'completed', CANCELLED: 'cancelled' }[o.status] || 'awaiting';
  const history = [
    { at: o.createdAt, text: `Sent to ${o.hubOperatorName ?? o.fromHubCode ?? o.fromHubId} for acceptance`, who: 'System Operator' },
  ];
  if (o.actualDeparture) {
    history.push({ at: o.actualDeparture, text: `${o.requestedCount ?? o.vehicleCount} ${o.vehicleKind ?? 'vehicles'} dispatched`, who: o.hubOperatorName ?? 'Hub Operator' });
  }
  if (o.completedAt) {
    history.push({
      at: o.completedAt,
      text: o.isPartial
        ? `Only ${o.deliveredCount} of ${o.requestedCount} arrived${o.shortReason ? ` — ${o.shortReason}` : ''}`
        : `All ${o.deliveredCount ?? o.vehicleCount} vehicles arrived`,
      who: o.hubOperatorName ?? 'Hub Operator',
    });
  }
  if (status === 'rejected' || status === 'cancelled') {
    // CHANGED: Split event title and reason into 2-line timeline item (`text` + `detail`)
    const cleanNote = o.notes ? o.notes.replace(/^Other\s*\((.+)\)$/i, '$1').trim() : '';
    const operatorLabel = o.hubOperatorName ?? o.fromHubCode ?? 'hub operator';
    history.push({
      at: o.updatedAt,
      text: status === 'rejected' ? `Rejected by ${operatorLabel}` : 'Cancelled by System Operator',
      detail: cleanNote || undefined,
      who: 'Operator',
    });
  }

  return {
    id: o.id,
    code: o.code,
    fromId: o.fromHubId,
    toId: o.toHubId,
    fromHubName: o.fromHubName,
    toHubName: o.toHubName,
    kind: o.vehicleKind || 'E-bike',
    qty: o.requestedCount ?? o.vehicleCount ?? 1,
    moved: o.deliveredCount ?? 0,
    status,
    operator: o.hubOperatorName ?? o.assignedToName ?? null,
    note: o.notes ?? '',
    shortReason: o.shortReason ?? null,
    rejectReason: status === 'rejected' ? o.notes : null,
    picked: (o.vehicles ?? []).map((v) => v.code || v.id),
    acceptedAt: hm(o.actualDeparture),
    dispatchedAt: hm(o.actualDeparture),
    deliveredAt: hm(o.completedAt),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    history,
    fromApi: true,
  };
}

// ADDED: Hydrate orders in soStore from live PostgreSQL API
export function hydrateOrdersFromApi(apiOrders) {
  if (!Array.isArray(apiOrders)) return;
  const mapped = apiOrders.map(mapApiOrderToUi);
  patch((s) => {
    s.orders = mapped;
    s.ordersLive = true;
  });
}

// ADDED: Sync dispatch orders from GET /api/v1/dispatch-orders
export async function syncDispatchOrders() {
  const res = await apiClient('/api/v1/dispatch-orders');
  const items = res?.data?.items ?? [];
  hydrateOrdersFromApi(items);
  return res?.data ?? { items: [], hubBalances: [], suggestedPairs: [] };
}

// ADDED: Real API actions for UI-13 Dispatch / Rebalance orders
export async function createDispatchOrderApi(payload) {
  const res = await apiClient('/api/v1/dispatch-orders', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const mapped = mapApiOrderToUi(res.data);
  act(
    { module: 'Redistribution', action: 'Sent redistribution order', target: mapped.code, detail: `${mapped.fromHubName ?? mapped.fromId} → ${mapped.toHubName ?? mapped.toId} · ${mapped.qty} ${mapped.kind}` },
    (s) => {
      s.orders = [mapped, ...s.orders.filter((x) => x.code !== mapped.code)];
    }
  );
  return mapped;
}

export async function dispatchOrderActionApi(orderIdOrCode, action, body = {}) {
  const endpointMap = {
    accept: { url: `/api/v1/dispatch-orders/${encodeURIComponent(orderIdOrCode)}/accept`, method: 'POST' },
    dispatch: { url: `/api/v1/dispatch-orders/${encodeURIComponent(orderIdOrCode)}/dispatch`, method: 'POST' },
    complete: { url: `/api/v1/dispatch-orders/${encodeURIComponent(orderIdOrCode)}/complete`, method: 'POST' },
    reject: { url: `/api/v1/dispatch-orders/${encodeURIComponent(orderIdOrCode)}/reject`, method: 'POST' },
    cancel: { url: `/api/v1/dispatch-orders/${encodeURIComponent(orderIdOrCode)}/cancel`, method: 'PATCH' },
  };
  const spec = endpointMap[action];
  const res = await apiClient(spec.url, {
    method: spec.method,
    body: JSON.stringify(body),
  });
  const mapped = mapApiOrderToUi(res.data);
  act(
    { module: 'Redistribution', action: `Order ${action}`, target: mapped.code, detail: `${mapped.fromHubName ?? mapped.fromId} → ${mapped.toHubName ?? mapped.toId}` },
    (s) => {
      const idx = s.orders.findIndex((x) => x.code === mapped.code || x.id === mapped.id);
      if (idx >= 0) s.orders[idx] = mapped;
      else s.orders.unshift(mapped);
    }
  );
  return mapped;
}

// ADDED: Real API actions for UI-12 Hub & Charging Point management
export async function createHubApi(payload) {
  const res = await apiClient('/api/v1/hubs', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function updateHubApi(hubId, payload) {
  const res = await apiClient(`/api/v1/hubs/${encodeURIComponent(hubId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function createChargingPointApi(hubId, payload) {
  const res = await apiClient(`/api/v1/hubs/${encodeURIComponent(hubId)}/resources/charging-points`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function updateChargingPointApi(hubId, pointId, payload) {
  const res = await apiClient(
    `/api/v1/hubs/${encodeURIComponent(hubId)}/resources/charging-points/${encodeURIComponent(pointId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  );
  return res.data;
}

// ADDED: Real API actions for UI-14 Incident triage, dispatch to maintenance, and dismiss
export async function updateIncidentApi(incidentId, payload) {
  const res = await apiClient(`/api/v1/incidents/${encodeURIComponent(incidentId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function dispatchIncidentApi(incidentId, payload) {
  const res = await apiClient(`/api/v1/incidents/${encodeURIComponent(incidentId)}/dispatch`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function dismissIncidentApi(incidentId, payload) {
  const res = await apiClient(`/api/v1/incidents/${encodeURIComponent(incidentId)}/dismiss`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

// ADDED: Real API actions for UI-16 What-if Simulation persistence
export async function fetchSimulationsApi() {
  const res = await apiClient('/api/v1/simulations');
  return res?.data ?? [];
}

export async function createSimulationApi(payload) {
  const res = await apiClient('/api/v1/simulations', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res?.data ?? null;
}
