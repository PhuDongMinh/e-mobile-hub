import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { API_ROUTES } from '@e-mobile-hub/shared/routes';
import { initializeState } from './state/initializeState.js';
import { configureSocket } from './realtime/socket.js';
import { eventBus } from './core/events/EventBus.js';
import authRoutes from './modules/auth/auth.routes.js';
import reservationRoutes from './modules/bookings/reservations/reservations.routes.js';
import tripsRoutes from './modules/bookings/trips/trips.routes.js';
import adminRoutes from './modules/admin/admin.routes.js';
import userRoutes from './modules/users/user.routes.js';
import hubsRoutes from './modules/hubs/hubs.routes.js';
<<<<<<< HEAD
<<<<<<< HEAD
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';
import chargingRoutes from './modules/charging/charging.routes.js';
=======
import dispatchRoutes from './modules/dispatch/dispatch.routes.js';
>>>>>>> origin/feature/ui12-ui13-be
=======
import maintenanceRoutes from './modules/maintenance/maintenance.routes.js';
>>>>>>> origin/feature/ui17-be
import { errorMiddleware } from './core/errors/error.middleware.js';
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './core/configs/swagger.config.js';

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  initializeState();

  // Swagger Documentation Endpoints
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(swaggerSpec, {
      swaggerOptions: {
        defaultModelsExpandDepth: -1,
        tagsSorter: 'alpha',
        operationsSorter: 'alpha',
      },
    })
  );
  app.get('/api/docs.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(swaggerSpec);
  });

  // Health check endpoint
  app.get(API_ROUTES.HEALTH, (_req, res) => {
    res.json({
      success: true,
      message: 'E-Mobile Hub API is running',
    });
  });

  // ---------------------------------------------------------------------------
  // API Version 1 Router (/api/v1)
  // ---------------------------------------------------------------------------
  const v1Router = express.Router();

  v1Router.use('/admins', adminRoutes);
  v1Router.use('/auth', authRoutes);
  v1Router.use('/users', userRoutes);
  v1Router.use('/reservations', reservationRoutes);
  v1Router.use('/bookings/reservations', reservationRoutes);
<<<<<<< HEAD
  v1Router.use('/hubs', dashboardRoutes);
=======
  v1Router.use('/trips', tripsRoutes);
  v1Router.use('/bookings/trips', tripsRoutes);
>>>>>>> origin/feature/ui05-07-be
  v1Router.use('/hubs', hubsRoutes);
  v1Router.use('/maintenance', maintenanceRoutes);
  v1Router.use('/search-hubs', hubsRoutes);
<<<<<<< HEAD
  v1Router.use('/charging', chargingRoutes);
=======
  v1Router.use('/dispatch-orders', dispatchRoutes);
  v1Router.use('/dispatch', dispatchRoutes);
>>>>>>> origin/feature/ui12-ui13-be

  v1Router.get('/vehicles', (_req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.vehicles ?? [] });
  });

  v1Router.get('/parking', (_req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.parkingSpaces ?? [] });
  });

  v1Router.get('/charging', (_req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.chargingPoints ?? [] });
  });

  v1Router.get('/incidents', (_req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.incidents ?? [] });
  });

<<<<<<< HEAD
  v1Router.get('/maintenance', (_req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.maintenance ?? [] });
=======
  v1Router.get('/dispatch', (_req, res) => {
    res.json({ success: true, data: [] });
>>>>>>> origin/feature/ui17-be
  });

  v1Router.get('/dashboard', (_req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.dashboard ?? {} });
  });

  // Mount API V1
  app.use('/api/v1', v1Router);

  // Centralized Error Handling Middleware (Always at the very end of routes)
  app.use(errorMiddleware);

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
