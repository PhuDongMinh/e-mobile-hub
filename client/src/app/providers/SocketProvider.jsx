import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { getStoredToken } from '../../services/apiClient.js';
import { AUTH_SESSION_EVENT } from '../../services/authService.js';
import { createSocketClient } from '../../services/socketClient.js';

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [socket, setSocket] = useState(null);

  useEffect(() => {
    const syncToken = (event) => {
      const nextToken = event?.detail?.session?.token ?? getStoredToken();
      setToken(nextToken || null);
    };
    window.addEventListener(AUTH_SESSION_EVENT, syncToken);
    window.addEventListener('storage', syncToken);
    return () => {
      window.removeEventListener(AUTH_SESSION_EVENT, syncToken);
      window.removeEventListener('storage', syncToken);
    };
  }, []);

  useEffect(() => {
    if (!token) {
      setSocket(null);
      return undefined;
    }
    const client = createSocketClient(token);
    setSocket(client);

    return () => {
      client.disconnect();
    };
  }, [token]);

  const value = useMemo(() => ({ socket }), [socket]);

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

export function useSocket() {
  const context = useContext(SocketContext);
  return context?.socket ?? null;
}

export default SocketProvider;
