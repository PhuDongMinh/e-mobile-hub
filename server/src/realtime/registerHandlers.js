import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import roomNames from './rooms.js';

// CHANGED: Bridge ALL operational domain events (not just 3 fleet charging events) to Socket.IO rooms
const BRIDGED_REALTIME_EVENTS = [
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
  SOCKET_EVENTS.CHARGING_FLEET_COMPLETED,
  SOCKET_EVENTS.CHARGING_BAY_FAULT_ALERT,
  SOCKET_EVENTS.CHARGING_POLICY_UPDATED,
  SOCKET_EVENTS.INCIDENT_REPORTED,
  SOCKET_EVENTS.INCIDENT_UPDATED,
  SOCKET_EVENTS.MAINTENANCE_TASK_UPDATED,
  SOCKET_EVENTS.DISPATCH_ASSIGNMENT_CHANGED,
  SOCKET_EVENTS.DASHBOARD_STATISTICS_UPDATED,
];

// ADDED: Backward-compatible alias map in case any legacy emitter still uses colon notation
const LEGACY_EVENT_ALIASES = {
  'reservation:created': SOCKET_EVENTS.RESERVATION_CREATED,
  'reservation:cancelled': SOCKET_EVENTS.RESERVATION_CANCELLED,
  'incident:created': SOCKET_EVENTS.INCIDENT_REPORTED,
  'incident:updated': SOCKET_EVENTS.INCIDENT_UPDATED,
  'trip:started': SOCKET_EVENTS.TRIP_STARTED,
  'trip:completed': SOCKET_EVENTS.TRIP_COMPLETED,
  'vehicle:updated': SOCKET_EVENTS.VEHICLE_STATUS_CHANGED,
};

function extractHubIds(envelope) {
  const payload = envelope?.payload ?? envelope;
  const candidates = [
    envelope?.hubId,
    payload?.hubId,
    payload?.pickupHubId,
    payload?.returnHubId,
    payload?.fromHubId,
    payload?.toHubId,
    payload?.currentHubId,
    payload?.pickupHub?.id,
    payload?.returnHub?.id,
  ];
  return [...new Set(candidates.map((id) => (id ? String(id).trim() : '')).filter(Boolean))];
}

const PUBLIC_AVAILABILITY_EVENTS = new Set([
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
]);

function forwardToRooms(io, canonicalEvent, envelope) {
  const payload = envelope?.payload ?? envelope ?? {};
  const hubIds = extractHubIds(envelope);
  if (hubIds.length > 0) {
    let target = io.to(roomNames.NETWORK);
    for (const hubId of hubIds) {
      target = target.to(`${roomNames.HUB}:${hubId}`);
    }
    target.emit(canonicalEvent, payload);
  } else {
    io.to(roomNames.NETWORK).emit(canonicalEvent, payload);
  }
  if (PUBLIC_AVAILABILITY_EVENTS.has(canonicalEvent)) {
    io.to(roomNames.AVAILABILITY).emit(canonicalEvent, { hubIds });
  }
}

/**
 * Bridges internal EventBus notifications to hub/network Socket.IO rooms.
 * Returns an unsubscribe cleanup callback so test servers can dispose cleanly.
 */
export function registerRealtimeHandlers(io, eventBus) {
  if (!io || !eventBus || typeof eventBus.on !== 'function') {
    return () => {};
  }

  const unsubscribers = [
    // ADDED: Broadcast system clock speed changes to ALL connected sockets (Student, HO, SO, MT)
    eventBus.on(SOCKET_EVENTS.CLOCK_UPDATED, (envelope) => {
      io.emit(SOCKET_EVENTS.CLOCK_UPDATED, envelope?.payload ?? envelope ?? {});
    }),
    ...BRIDGED_REALTIME_EVENTS.map((eventName) =>
      eventBus.on(eventName, (envelope) => forwardToRooms(io, eventName, envelope))
    ),
    ...Object.entries(LEGACY_EVENT_ALIASES).map(([legacyName, canonicalName]) =>
      eventBus.on(legacyName, (envelope) => forwardToRooms(io, canonicalName, envelope))
    ),
  ];

  return () => {
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}

export default registerRealtimeHandlers;
