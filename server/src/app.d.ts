import type { Express } from 'express';
import type { Server as HttpServer } from 'node:http';
import type { Server as SocketIOServer } from 'socket.io';

export interface AppInstance {
  app: Express;
  httpServer: HttpServer;
  io: SocketIOServer;
}

export declare function createApp(): AppInstance;
export default createApp;
