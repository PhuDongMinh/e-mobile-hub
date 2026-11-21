import { Router } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { requireRole, verifyToken } from '../../core/auth/auth.middleware.js';
import { simulationController } from './simulation.controller.js';

export const simulationRoutes = Router();

simulationRoutes.get(
  '/',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR]),
  simulationController.listSimulations
);

simulationRoutes.post(
  '/',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR]),
  simulationController.createSimulation
);

simulationRoutes.get(
  '/:id',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR]),
  simulationController.getSimulationById
);

simulationRoutes.patch(
  '/:id',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR]),
  simulationController.updateSimulation
);

simulationRoutes.post(
  '/:id/start',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR]),
  simulationController.updateSimulation
);

export default simulationRoutes;
