import { io } from 'socket.io-client';

export function createSocketClient() {
  return io('http://localhost:4000', {
    transports: ['websocket'],
  });
}

export default createSocketClient;
