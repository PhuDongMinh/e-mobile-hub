import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { createSocketClient } from '../../services/socketClient.js';

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const [socket, setSocket] = useState(null);

  useEffect(() => {
    const client = createSocketClient();
    setSocket(client);

    return () => {
      client.disconnect();
    };
  }, []);

  const value = useMemo(() => ({ socket }), [socket]);

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

export function useSocket() {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error('useSocket must be used inside SocketProvider');
  }

  return context.socket;
}

export default SocketProvider;
