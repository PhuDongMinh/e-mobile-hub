import { useMemo } from 'react';
import { nowHM } from './localStore.js';
// CHANGED: Import refreshNetwork, dispatchOrderActionApi, and getSession to wire Hub Operator workspace to live PostgreSQL APIs
import { getSession } from './authService.js';
import { refreshNetwork, useNetwork } from './networkService.js';
import { act, dispatchOrderActionApi, patch, useSoStore } from './soStore.js';

// Hub Operator workspace (HO-01, HO-02): dynamically matches logged-in operator's managedHubId (fallback HUB-03 in offline demo).
// CHANGED: Fallback hub metadata uses actual seeded hub name instead of obsolete "Campus Core Hub"
export const HUB = { id: 'hub-1', code: 'HUB-01', name: 'Hub Bách Khoa – CS2', detail: 'Assigned Hub', fleet: 0, parkingTotal: 0, portsTotal: 0 };
export const MIN_BATTERY = 30;
// CHANGED: Use "Transport truck unavailable" instead of "Service van unavailable" for clearer wording
export const REJECT_REASONS = ['Transport truck unavailable', 'Not enough charged e-bikes', 'No staff on shift', 'Other'];
const currentOperatorName = () => getSession()?.user?.fullName || 'Hub Operator';

const hm = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const addMin = (iso, min) => hm(new Date(new Date(iso).getTime() + min * 60000).toISOString());
const shortName = (name = '') => name.replace(/ (Metro|Campus|Centre|Interchange|Market)$/, '').split(' &')[0];

function toView(o, hubs) {
  const out = o.fromId === HUB.id;
  const peerId = out ? o.toId : o.fromId;
  const peer = hubs[peerId];
  const done = o.status === 'completed' || o.status === 'partial';
  const short = o.qty - (o.moved ?? 0);
  return {
    ...o,
    direction: out ? 'out' : 'in',
    peer: peer?.code ?? peerId,
    peerName: shortName(peer?.name ?? peerId),
    peerFull: peer?.name ?? peerId,
    requestedAt: hm(o.createdAt),
    requestedBy: o.requestedBy ?? 'System Operator',
    due: o.due ?? addMin(o.createdAt, 36),
    // ADDED: Fallback ETA, van label, rejectedAt & cancelledAt for orders loaded fresh from PostgreSQL
    eta: o.eta ?? addMin(o.updatedAt || o.createdAt, 18),
    van: o.van ?? 'Assigned transport truck',
    rejectedAt: o.rejectedAt ?? (o.status === 'rejected' ? hm(o.updatedAt) : undefined),
    cancelledAt: o.status === 'cancelled' ? hm(o.updatedAt) : undefined,
    distance: o.distance ?? '—',
    travel: o.travel ?? 'Transport truck',
    delivered: o.moved,
    vehicles: o.picked?.length ? (o.picked.length > 1 ? `${o.picked[0]} … ${o.picked[o.picked.length - 1]}` : o.picked[0]) : '',
    summary: done && `${o.moved} of ${o.qty} ${out ? 'delivered' : 'checked in'} at ${o.deliveredAt}${short ? ` · ${short} failed on the way` : ''}`,
    took: done && `${Math.round((new Date(o.updatedAt) - new Date(o.createdAt)) / 60000)} min from request to ${out ? 'delivery' : 'arrival'}`,
    log: o.history.map((h) => ({ at: hm(h.at), text: h.text, who: h.who ?? 'System' })),
  };
}

const NOTE = {
  awaiting: (o) => [`New order ${o.code}`, `Send ${o.qty} e-bikes to ${o.peer} ${o.peerFull} · by ${o.due}`],
  accepted: (o) => [`${o.code} accepted`, `Pick ${o.qty} e-bikes and dispatch`],
  transit: (o) => (o.direction === 'out' ? [`${o.code} left ${HUB.id}`, `${o.qty} e-bikes to ${o.peer} ${o.peerName} · ETA ${o.eta}`] : [`${o.code} on its way`, `${o.qty} e-bikes from ${o.peer} ${o.peerName}`]),
  completed: (o) => [`${o.code} closed`, o.summary],
  partial: (o) => [`${o.code} closed as partial`, o.summary],
  rejected: (o) => [`${o.code} rejected`, o.rejectReason ?? ''],
  cancelled: (o) => [`${o.code} cancelled`, 'Cancelled by the System Operator'],
  closed: (o) => [`${o.code} closed`, 'Closed by the System Operator'],
};

/** Hub Operator's live stock + orders + notifications synced from PostgreSQL (fallback to local store if offline). */
export function useHo(select = (s) => s) {
  const store = useSoStore();
  const network = useNetwork();
  const view = useMemo(() => {
    const session = getSession();
    const hubs = Object.fromEntries((network?.hubs ?? []).map((h) => [h.id, h]));
    const managedId = session?.user?.managedHubId || (hubs['hub-1'] ? 'hub-1' : HUB.id);
    const activeHub = hubs[managedId] ?? network?.hubs?.[0] ?? HUB;
    const activeHubId = activeHub.id;
    const isSameHub = (id) => id === activeHubId || id === activeHub.code;

    const orders = store.orders
      .filter((o) => isSameHub(o.fromId) || isSameHub(o.toId))
      .map((o) => toView({ ...o, fromId: isSameHub(o.fromId) ? HUB.id : o.fromId, toId: isSameHub(o.toId) ? HUB.id : o.toId }, hubs));

    const notifications = [...orders]
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      .map((o) => {
        const [title, body] = (NOTE[o.status] ?? NOTE.closed)(o);
        return { id: `${o.code}:${o.status}`, order: o.code, title, body, at: hm(o.updatedAt), unread: !store.ho.seen.includes(`${o.code}:${o.status}`) };
      });

    // CHANGED: Compute live available, reserved, charging, repair & demandNeed from PostgreSQL vehicles (no hardcoded mock counts)
    const hubVehicles = (network?.vehicles ?? []).filter((v) => v.hubId === activeHubId);
    const liveAvailableVehicles = hubVehicles.filter((v) => v.status === 'AVAILABLE');
    const isLive = network?.source === 'live';
    const available = isLive ? activeHub.vehiclesAvailable ?? liveAvailableVehicles.length : store.ho.available;
    const reserved = isLive ? hubVehicles.filter((v) => v.status === 'RESERVED').length : store.ho.reserved;
    const charging = isLive ? hubVehicles.filter((v) => v.status === 'CHARGING').length : store.ho.charging;
    const repair = isLive ? hubVehicles.filter((v) => v.status === 'MAINTENANCE' || v.status === 'INACTIVE').length : store.ho.repair;
    const parkingUsed = isLive ? activeHub.parkingUsed ?? 0 : store.ho.parkingUsed;
    const portsOnline = isLive ? activeHub.portsOnline ?? 0 : store.ho.portsOnline;
    const fleetCount = activeHub.fleet ?? hubVehicles.length;
    const demandNeed = activeHub.balance?.targetVehicles ?? Math.ceil(fleetCount * 0.4);
    const spare = Math.max(0, available - demandNeed);
    const vehicles = isLive
      ? liveAvailableVehicles.map((v) => ({ id: v.code || v.id, vehicleId: v.id, battery: v.battery ?? 80 }))
      : store.ho.vehicles;

    return { ...store.ho, available, reserved, charging, repair, parkingUsed, portsOnline, demandNeed, spare, vehicles, activeHub, orders, notifications };
  }, [store, network]);
  return select(view);
}

function hoAct(code, action, change) {
  act({ module: 'Redistribution', action, target: code, detail: 'Hub Operator', actor: currentOperatorName(), role: 'Hub Operator' }, (s) => {
    const o = s.orders.find((x) => x.code === code);
    if (!o) return;
    o.updatedAt = new Date().toISOString();
    change(o, s);
  });
}
const log = (o, text) => o.history.push({ at: new Date().toISOString(), text, who: 'You' });

export function acceptOrder(code) {
  hoAct(code, 'Order accepted by hub', (o) => {
    o.status = 'accepted';
    o.acceptedAt = nowHM();
    log(o, `Accepted by ${currentOperatorName()}`);
  });
  // ADDED: Sync accept action to Backend PostgreSQL API
  dispatchOrderActionApi(code, 'accept').then(() => refreshNetwork()).catch(() => {});
}

export function rejectOrder(code, reason, detail) {
  // CHANGED: When "Other" is chosen, store the clean custom reason directly instead of awkward "Other ( ... )"
  const finalReason = reason === 'Other' && detail?.trim() ? detail.trim() : `${reason}${detail?.trim() ? ` — ${detail.trim()}` : ''}`;
  hoAct(code, 'Order rejected by hub', (o) => {
    o.status = 'rejected';
    o.rejectedAt = nowHM();
    o.rejectReason = finalReason;
    o.rejectDetail = detail;
    o.note = finalReason;
    log(o, `Rejected by hub operator — ${finalReason}`);
  });
  // ADDED: Sync reject action to Backend PostgreSQL API
  dispatchOrderActionApi(code, 'reject', { reason: finalReason }).then(() => refreshNetwork()).catch(() => {});
}

export function dispatchOrder(code, ids) {
  hoAct(code, 'Order dispatched', (o, s) => {
    o.status = 'transit';
    o.dispatchedAt = nowHM();
    o.picked = ids;
    o.van = `Transport truck · ${currentOperatorName()}`;
    o.eta = addMin(new Date().toISOString(), 18);
    s.ho.available = Math.max(0, s.ho.available - ids.length);
    s.ho.vehicles = s.ho.vehicles.filter((v) => !ids.includes(v.id));
    log(o, `${ids.length} vehicles dispatched`);
  });
  // ADDED: Sync dispatch/transit action to Backend PostgreSQL API
  dispatchOrderActionApi(code, 'dispatch', { vehicleIds: ids }).then(() => refreshNetwork()).catch(() => {});
}

/** Confirms delivery; fewer than ordered closes the order as partial and brings the missing e-bikes back for repair. */
export function confirmDelivery(code, delivered, reason, note) {
  hoAct(code, 'Delivery confirmed', (o, s) => {
    const short = o.qty - delivered;
    o.status = short ? 'partial' : 'completed';
    o.moved = delivered;
    o.deliveredAt = nowHM();
    o.shortReason = reason;
    o.shortNote = note;
    s.ho.repair += short;
    log(o, short ? `Only ${delivered} of ${o.qty} arrived — ${reason}${note ? `: ${note}` : ''}` : `All ${o.qty} vehicles arrived`);
  });
  // ADDED: Sync full or partial delivery completion to Backend PostgreSQL API
  dispatchOrderActionApi(code, 'complete', { deliveredCount: delivered, reason, notes: note }).then(() => refreshNetwork()).catch(() => {});
}

export function markAllRead(notifications) {
  patch((s) => {
    s.ho.seen = [...new Set([...s.ho.seen, ...notifications.map((n) => n.id)])];
  });
}
