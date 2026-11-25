import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { API_ROUTES } from '@e-mobile-hub/shared/routes';
import { initializeState } from './state/initializeState.js';
import { configureSocket } from './realtime/socket.js';
import { registerRealtimeHandlers } from './realtime/registerHandlers.js';
import { eventBus } from './core/events/EventBus.js';
import adminRoutes from './modules/admin/admin.routes.js';
// CHANGED: Import dashboardRoutes, dispatchRoutes, and maintenanceRoutes from composition-root (PostgreSQL / Prisma)
import {
  authRoutes,
  chargingRoutes,
  dashboardRoutes,
  dispatchRoutes,
  hubsRoutes,
  incidentRoutes,
  maintenanceRoutes,
  parkingRoutes,
  tripsRoutes,
  userRoutes,
  vehicleRoutes,
} from './composition-root.js';
// ADDED: Import simulationRoutes (UI-16), analyticsRoutes (Hub Demand Analytics) and load-balancer telemetry + singleflight middlewares
import simulationRoutes from './modules/simulation/simulation.routes.js';
import analyticsRoutes from './modules/analytics/analytics.routes.js';
import {
  getLoadBalancerMetrics,
  loadBalancerTelemetryMiddleware,
  singleflightGetMiddleware,
} from './core/middlewares/load-balancer.middleware.js';
import trackingRoutes from './modules/tracking/tracking.routes.js';
import { registerTrackingListener } from './modules/tracking/tracking.listener.js';
// ADDED: Mount system simulation clock control routes (/api/v1/system/clock)
import clockRoutes from './modules/system/clock.routes.js';
import { errorMiddleware } from './core/errors/error.middleware.js';
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './core/configs/swagger.config.js';

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // ADDED: Track worker RAM/traffic telemetry and coalesce concurrent identical in-flight GET requests
  app.use(loadBalancerTelemetryMiddleware);
  app.use(singleflightGetMiddleware);

  // CHANGED: Lazy-initialize fallback state once per process instead of duplicating initialization
  globalThis.__EMH_STATE__ = initializeState();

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

  // Health check & Load Balancer RAM/Traffic metrics endpoint (/api/health and /api/v1/health)
  const healthHandler = (_req, res) => {
    res.json({
      success: true,
      message: 'E-Mobile Hub API is running',
      // ADDED: Include live worker RAM & traffic capacity metrics (requestsPerMbRam, RPS, coalescedRequestsSaved)
      data: getLoadBalancerMetrics(),
    });
  };
  app.get(API_ROUTES.HEALTH, healthHandler);
  app.get('/api/v1/health', healthHandler);

  app.get('/api/v1/metrics', (_req, res) => {
    res.json({
      success: true,
      status: 'success',
      data: getLoadBalancerMetrics(),
    });
  });

  // ---------------------------------------------------------------------------
  // API Version 1 Router (/api/v1)
  // ---------------------------------------------------------------------------
  const v1Router = express.Router();

  v1Router.use('/admins', adminRoutes);
  v1Router.use('/auth', authRoutes);
  v1Router.use('/users', userRoutes);
  v1Router.use('/vehicles', vehicleRoutes);
  v1Router.use('/hubs', dashboardRoutes);
  v1Router.use('/hubs', hubsRoutes);
  v1Router.use('/trips', tripsRoutes);
  v1Router.use('/bookings/trips', tripsRoutes);
  v1Router.use('/maintenance', maintenanceRoutes);
  v1Router.use('/parking', parkingRoutes);
  v1Router.use('/charging', chargingRoutes);
  v1Router.use('/dispatch-orders', dispatchRoutes);
  v1Router.use('/dispatch', dispatchRoutes);
  v1Router.use('/incidents', incidentRoutes);
  // ADDED: Mount UI-16 Simulation routes & Hub Demand Analytics routes
  v1Router.use('/simulations', simulationRoutes);
  v1Router.use('/simulation', simulationRoutes);
  v1Router.use('/tracking', trackingRoutes);
  v1Router.use('/analytics', analyticsRoutes);
  // ADDED: System simulation clock endpoints (GET/PATCH /api/v1/system/clock, /advance, /reset)
  v1Router.use('/system/clock', clockRoutes);

  v1Router.get('/maintenance', (_req, res) => {
    res.json({ success: true, data: globalThis.__EMH_STATE__.maintenance ?? [] });
  });

  v1Router.get('/dispatch', (_req, res) => {
    res.json({ success: true, data: [] });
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

  // CHANGED:Removed duplicate initializeState() call since it is already assigned above
  globalThis.__EMH_EVENT_BUS__ = eventBus;

  configureSocket(io);
  const cleanupRealtime = registerRealtimeHandlers(io, eventBus);
  httpServer.on('close', cleanupRealtime);
  registerTrackingListener();

  return { app, httpServer, io };
}

export default createApp;
