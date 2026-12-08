import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import { getStoredToken } from '../../services/apiClient.js';
import { AUTH_SESSION_EVENT } from '../../services/authService.js';
// ADDED: Sync accelerated simulation clock with server via REST + Socket.IO
import { applyRemoteClockState, syncClockFromServer } from '../../services/clockService.js';
import { refreshMaintenanceTasks } from '../../services/mtStore.js';
import { invalidateNetwork, refreshNetwork } from '../../services/networkService.js';
import { createSocketClient } from '../../services/socketClient.js';

const SocketContext = createContext(null);

// ADDED: Domain socket events that invalidate the shared network dashboard cache
const NETWORK_INVALIDATING_EVENTS = [
  SOCKET_EVENTS.HUB_RESOURCES_UPDATED,
  SOCKET_EVENTS.VEHICLE_STATUS_CHANGED,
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
  SOCKET_EVENTS.INCIDENT_REPORTED,
  SOCKET_EVENTS.INCIDENT_UPDATED,
  SOCKET_EVENTS.MAINTENANCE_TASK_UPDATED,
  SOCKET_EVENTS.DISPATCH_ASSIGNMENT_CHANGED,
  SOCKET_EVENTS.DASHBOARD_STATISTICS_UPDATED,
];

export function SocketProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const syncToken = (event) => {
      const nextToken = event?.detail?.session?.token ?? getStoredToken();
      setToken(nextToken || null);
    };
    // The session is per-tab (sessionStorage), so only this tab's own login/logout matters;
    // other tabs' storage events must not swap this tab's socket identity.
    window.addEventListener(AUTH_SESSION_EVENT, syncToken);
    return () => {
      window.removeEventListener(AUTH_SESSION_EVENT, syncToken);
    };
  }, []);

  useEffect(() => {
    if (!token) {
      setSocket(null);
      setConnected(false);
      return undefined;
    }
    const client = createSocketClient(token);
    setSocket(client);

    // ADDED: Subscribe to all real-time domain events & reconnect catch-up
    let hadConnectedOnce = false;
    const onConnect = () => {
      setConnected(true);
      syncClockFromServer().catch(() => {});
      if (hadConnectedOnce) {
        refreshNetwork({ force: true });
      }
      hadConnectedOnce = true;
    };
    const onDisconnect = () => setConnected(false);
    const onClockUpdate = (payload) => {
      applyRemoteClockState(payload);
    };
    const onDomainUpdate = () => {
      invalidateNetwork({ debounced: true });
    };
    const onMaintenanceUpdate = () => {
      invalidateNetwork({ debounced: true });
      refreshMaintenanceTasks().catch(() => {});
    };

    syncClockFromServer().catch(() => {});
    client.on('connect', onConnect);
    client.on('disconnect', onDisconnect);
    client.on(SOCKET_EVENTS.CLOCK_UPDATED, onClockUpdate);
    client.io?.on?.('reconnect', onConnect);

    for (const eventName of NETWORK_INVALIDATING_EVENTS) {
      if (
        eventName === SOCKET_EVENTS.MAINTENANCE_TASK_UPDATED ||
        eventName === SOCKET_EVENTS.INCIDENT_REPORTED ||
        eventName === SOCKET_EVENTS.INCIDENT_UPDATED
      ) {
        client.on(eventName, onMaintenanceUpdate);
      } else {
        client.on(eventName, onDomainUpdate);
      }
    }

    return () => {
      client.off('connect', onConnect);
      client.off('disconnect', onDisconnect);
      client.off(SOCKET_EVENTS.CLOCK_UPDATED, onClockUpdate);
      client.io?.off?.('reconnect', onConnect);
      for (const eventName of NETWORK_INVALIDATING_EVENTS) {
        client.off(eventName, onDomainUpdate);
        client.off(eventName, onMaintenanceUpdate);
      }
      client.disconnect();
    };
  }, [token]);

  const value = useMemo(() => ({ socket, connected }), [socket, connected]);

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

export function useSocket() {
  const context = useContext(SocketContext);
  return context?.socket ?? null;
}

export function useSocketConnected() {
  const context = useContext(SocketContext);
  return Boolean(context?.connected);
}

export default SocketProvider;
