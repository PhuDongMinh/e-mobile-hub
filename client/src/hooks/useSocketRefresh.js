import { useEffect, useRef } from 'react';
import { useSocket } from '../app/providers/SocketProvider.jsx';

/**
 * Subscribes to one or more Socket.IO domain events and invokes `onRefresh` with debouncing.
 * Prevents full-page flickers by invoking callers' silent refresh callbacks when domain state mutates.
 */
export function useSocketRefresh(eventNames, onRefresh, delayMs = 250) {
  const socket = useSocket();
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;

  const eventsKey = Array.isArray(eventNames) ? eventNames.join('|') : '';

  useEffect(() => {
    if (!socket || !eventsKey) return undefined;
    const names = eventsKey.split('|').filter(Boolean);
    let timerId = null;

    const trigger = () => {
      if (timerId) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        timerId = null;
        refreshRef.current?.();
      }, delayMs);
    };

    for (const name of names) {
      socket.on(name, trigger);
    }

    return () => {
      if (timerId) window.clearTimeout(timerId);
      for (const name of names) {
        socket.off(name, trigger);
      }
    };
  }, [socket, eventsKey, delayMs]);
}

export default useSocketRefresh;
