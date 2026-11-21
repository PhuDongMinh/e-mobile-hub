import { Router } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { verifyToken, requireRole } from '../../core/auth/auth.middleware.js';
import {
  DashboardController,
  dashboardController as defaultController,
} from './dashboard.controller.js';

export function createDashboardRoutes(
  controller: DashboardController = defaultController
): Router {
  const router = Router();

  router.get(
    '/network-overview',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.getNetworkOverview
  );

  return router;
}

export const dashboardRoutes = createDashboardRoutes();
export default dashboardRoutes;
