import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { API_ROUTES } from '@e-mobile-hub/shared/routes';
import { initializeState } from './state/initializeState.js';
import { configureSocket } from './realtime/socket.js';
import { eventBus } from './core/events/EventBus.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import reservationRoutes from './modules/bookings/reservations/reservations.routes.js';

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  initializeState();

  app.get(API_ROUTES.HEALTH, (req, res) => {
    res.json({
      success: true,
      message: 'E-Mobile Hub API is running',
    });
  });

  app.use('/api/auth', authRoutes);

  // New Booking Routes
  app.use('/api/bookings/reservations', reservationRoutes);

  app.get('/api/vehicles', (req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.vehicles ?? [] });
  });

  app.get('/api/hubs', (req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.hubs ?? [] });
  });

  app.get('/api/reservations', (req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.reservations ?? [] });
  });

  app.get('/api/trips', (req, res) => {
    res.json({ success: true, data: [] });
  });

  app.get('/api/parking', (req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.parking ?? [] });
  });

  app.get('/api/charging', (req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.charging ?? [] });
  });

  app.get('/api/incidents', (req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.incidents ?? [] });
  });

  app.get('/api/dispatch', (req, res) => {
    res.json({ success: true, data: [] });
  });

  app.get('/api/maintenance', (req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.maintenance ?? [] });
  });

  app.get('/api/dashboard', (req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.dashboard ?? {} });
  });

  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: '*',
    },
  });
  
  globalThis.__EMH_STATE__ = initializeState();
  globalThis.__EMH_EVENT_BUS__ = eventBus;

  configureSocket(io);

  return { app, httpServer, io };
}

export default createApp;
