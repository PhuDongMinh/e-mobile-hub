import { Router } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { requireRole, verifyToken } from '../../core/auth/auth.middleware.js';
import {
  MaintenanceController,
  maintenanceController as defaultController,
} from './maintenance.controller.js';

export function createMaintenanceRoutes(
  controller: MaintenanceController = defaultController
): Router {
  const maintenanceRoutes = Router();

  maintenanceRoutes.use(
    verifyToken,
    requireRole([Role.MAINTENANCE_STAFF, Role.SYSTEM_OPERATOR])
  );

  /**
   * @openapi
   * tags:
   *   name: Maintenance (UI-17)
   *   description: A technician's assigned repair tasks (UI-17 & UI-18)
   */

  /**
   * @openapi
   * /maintenance/tasks:
   *   get:
   *     summary: My maintenance tasks for one tab (UI-17)
   *     tags: [Maintenance (UI-17)]
   *     security: [{ bearerAuth: [] }]
   */
  maintenanceRoutes.get('/tasks', controller.listTasks);

  /**
   * @openapi
   * /maintenance/tasks/{taskId}:
   *   get:
   *     summary: Get maintenance task details (UI-18)
   *     tags: [Maintenance (UI-17)]
   *     security: [{ bearerAuth: [] }]
   */
  maintenanceRoutes.get('/tasks/:taskId', controller.getTaskDetail);

  /**
   * @openapi
   * /maintenance/tasks/{taskId}/status:
   *   patch:
   *     summary: Update maintenance task status (accepted | in_progress | blocked | completed) (UI-18)
   *     tags: [Maintenance (UI-17)]
   *     security: [{ bearerAuth: [] }]
   */
  maintenanceRoutes.patch('/tasks/:taskId/status', controller.updateTaskStatus);

  maintenanceRoutes.post('/tasks/:taskId/accept', controller.acceptTask);
  maintenanceRoutes.post('/tasks/:taskId/start', controller.startTask);
  maintenanceRoutes.post('/tasks/:taskId/block', controller.blockTask);
  maintenanceRoutes.post('/tasks/:taskId/complete', controller.completeTask);

  return maintenanceRoutes;
}

export const maintenanceRoutes = createMaintenanceRoutes();
export default maintenanceRoutes;
