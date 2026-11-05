import { Router } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { verifyToken, requireRole } from '../../core/auth/auth.middleware.js';
import { dashboardController } from './dashboard.controller.js';

export const dashboardRoutes = Router();

dashboardRoutes.get(
  '/network-overview',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR]),
  dashboardController.getNetworkOverview,
);

export default dashboardRoutes;
