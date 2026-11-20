import { io } from 'socket.io-client';
import { getStoredToken } from './apiClient.js';

const SOCKET_URL = import.meta.env?.VITE_API_BASE_URL || 'http://localhost:4000';

export function createSocketClient(token = getStoredToken()) {
  return io(SOCKET_URL, {
    transports: ['websocket'],
    ...(token ? { auth: { token } } : {}),
  });
}

export default createSocketClient;
