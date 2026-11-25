import { Router } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { requireRole, verifyToken } from '../../core/auth/auth.middleware.js';
import type { IncidentController } from './incident.controller.js';

export function createIncidentRoutes(controller: IncidentController): Router {
  const incidentRoutes = Router();

  /**
   * @openapi
   * tags:
   *   name: Incidents
   *   description: Student & Operator equipment fault reporting and status tracking (UI-10)
   */

  incidentRoutes.use(verifyToken);

  /**
   * @openapi
   * /incidents:
   *   post:
   *     summary: Submit an incident report for a vehicle, charging point, or parking space (UI-10)
   *     tags: [Incidents]
   *     security:
   *       - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - targetType
   *               - description
   *             properties:
   *               targetType:
   *                 type: string
   *                 enum: [VEHICLE, CHARGING_POINT, PARKING_SPACE]
   *               targetId:
   *                 type: string
   *                 description: Equipment UUID or code (e.g. EB-1001, CP-01, P-01)
   *               equipmentCode:
   *                 type: string
   *                 description: Alternative equipment code field
   *               issueType:
   *                 type: string
   *                 example: Battery fault / low range
   *               description:
   *                 type: string
   *                 example: Battery indicator dropped from 40% to 5% in 2 minutes
   *               severity:
   *                 type: string
   *                 enum: [LOW, MEDIUM, HIGH, CRITICAL]
   *     responses:
   *       201:
   *         description: Incident created and target equipment locked to MAINTENANCE
   *       400:
   *         description: Invalid payload or unsupported targetType
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Equipment not found
   *       409:
   *         description: Duplicate open incident already exists on this equipment
   */
  incidentRoutes.post('/', controller.reportIncident);

  /**
   * @openapi
   * /incidents/mine:
   *   get:
   *     summary: List incident reports submitted by the authenticated user (UI-10 My Reports)
   *     tags: [Incidents]
   *     security:
   *       - bearerAuth: []
   *     responses:
   *       200:
   *         description: List of incidents reported by current user
   *       401:
   *         description: Unauthorized
   */
  incidentRoutes.get('/mine', controller.listMyIncidents);

  incidentRoutes.get(
    '/',
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.listIncidents
  );

  // ADDED: UI-14 Incident Management detail, triage, dispatch to maintenance, and dismiss endpoints
  incidentRoutes.get(
    '/:id',
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.getIncidentById
  );

  incidentRoutes.patch(
    '/:id',
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.updateIncident
  );

  incidentRoutes.patch(
    '/:id/triage',
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.updateIncident
  );

  incidentRoutes.post(
    '/:id/dispatch',
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.dispatchIncident
  );

  incidentRoutes.post(
    '/:id/dismiss',
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.dismissIncident
  );

  return incidentRoutes;
}
