import jwt from 'jsonwebtoken';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import roomNames from './rooms.js';

function resolveSocketToken(socket) {
  const authToken = socket.handshake?.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, '').trim();
  }
  const headerAuth = socket.handshake?.headers?.authorization;
  if (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')) {
    return headerAuth.slice(7).trim();
  }
  return null;
}

export function configureSocket(io) {
  io.on('connection', (socket) => {
    const rawToken = resolveSocketToken(socket);
    const jwtSecret = process.env.JWT_SECRET;
    if (rawToken && jwtSecret) {
      try {
        const decoded = jwt.verify(rawToken, jwtSecret);
        socket.data.user = decoded;

        if (decoded?.role === Role.SYSTEM_OPERATOR) {
          socket.join(roomNames.NETWORK);
        } else if (decoded?.role === Role.HUB_OPERATOR && decoded?.managedHubId) {
          socket.join(`${roomNames.HUB}:${decoded.managedHubId}`);
        } else if (decoded?.role === Role.STUDENT) {
          socket.join(roomNames.AVAILABILITY);
        }
      } catch {
        // Invalid token remains unauthenticated and cannot join protected operator rooms
      }
    }

    socket.on('join:hub', (requestedHubId) => {
      const user = socket.data?.user;
      const hubId = typeof requestedHubId === 'string' ? requestedHubId.trim() : '';
      if (!user || !hubId) return;

      const isAllowed =
        user.role === Role.SYSTEM_OPERATOR ||
        (user.role === Role.HUB_OPERATOR && user.managedHubId === hubId);
      if (isAllowed) {
        socket.join(`${roomNames.HUB}:${hubId}`);
      }
    });

    socket.emit(SOCKET_EVENTS.CONNECTED, {
      success: true,
      message: 'Socket connected',
      timestamp: new Date().toISOString(),
    });

    socket.on('disconnect', () => {
      // Socket.IO automatically removes disconnected sockets from joined rooms.
    });
  });

  return io;
}

export default configureSocket;
