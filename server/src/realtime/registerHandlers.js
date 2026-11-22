import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import roomNames from './rooms.js';

const FLEET_REALTIME_EVENTS = [
  SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED,
  SOCKET_EVENTS.CHARGING_FLEET_COMPLETED,
  SOCKET_EVENTS.CHARGING_BAY_FAULT_ALERT,
];

/**
 * Bridges internal EventBus notifications to hub/network Socket.IO rooms.
 * Returns an unsubscribe cleanup callback so test servers can dispose cleanly.
 */
export function registerRealtimeHandlers(io, eventBus) {
  if (!io || !eventBus || typeof eventBus.on !== 'function') {
    return () => {};
  }

  const unsubscribers = FLEET_REALTIME_EVENTS.map((eventName) =>
    eventBus.on(eventName, (envelope) => {
      const hubId = envelope?.hubId ? String(envelope.hubId).trim() : '';
      const payload = envelope?.payload ?? envelope;
      if (hubId) {
        io.to(`${roomNames.HUB}:${hubId}`).to(roomNames.NETWORK).emit(eventName, payload);
      } else {
        io.to(roomNames.NETWORK).emit(eventName, payload);
      }
    })
  );

  return () => {
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}

export default registerRealtimeHandlers;
