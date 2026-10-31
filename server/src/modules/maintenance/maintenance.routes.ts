import { Router } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { requireRole, verifyToken } from '../../core/auth/auth.middleware.js';
import { maintenanceController } from './maintenance.controller.js';

export const maintenanceRoutes = Router();

// Every maintenance endpoint is for signed-in maintenance technicians only (other roles get 403).
maintenanceRoutes.use(verifyToken, requireRole([Role.MAINTENANCE_STAFF]));

/**
 * @openapi
 * tags:
 *   name: Maintenance (UI-17)
 *   description: A technician's assigned repair tasks
 */

/**
 * @openapi
 * /maintenance/tasks:
 *   get:
 *     summary: My maintenance tasks for one tab (UI-17)
 *     description: |
 *       Only tasks assigned to the signed-in technician. `in_progress` also returns `accepted` and `blocked`
 *       tasks (each row keeps its own status). Completed tasks older than 7 days are left out.
 *       Open tabs sort by severity then oldest first; completed sorts newest first.
 *     tags: [Maintenance (UI-17)]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [assigned, in_progress, completed], default: assigned }
 *         description: Tab to load
 *       - in: query
 *         name: q
 *         schema: { type: string }
 *         description: Search by task id, equipment code, incident code or title (accent-insensitive)
 *     responses:
 *       200:
 *         description: Tasks plus meta.counts (tab numbers), meta.openCount (sidebar badge) and meta.team
 *       400:
 *         description: INVALID_TASK_FILTER
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 *       401:
 *         description: Missing or invalid token
 *       403:
 *         description: Not a maintenance technician
 */
maintenanceRoutes.get('/tasks', maintenanceController.listTasks);

export default maintenanceRoutes;
