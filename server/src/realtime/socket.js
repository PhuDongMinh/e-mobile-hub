import { Server } from 'socket.io';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';

export function configureSocket(io) {
  io.on('connection', (socket) => {
    socket.emit(SOCKET_EVENTS.CONNECTED, {
      success: true,
      message: 'Socket connected',
      timestamp: new Date().toISOString(),
    });

    socket.on('disconnect', () => {
      // Placeholder for future disconnect logic.
    });
  });

  return io;
}

export default configureSocket;
