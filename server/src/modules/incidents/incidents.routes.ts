import { Router } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { requireRole, verifyToken } from '../../core/auth/auth.middleware.js';
import { incidentController as c } from './incidents.controller.js';

export const incidentsRoutes = Router();

const student = [verifyToken, requireRole([Role.STUDENT])];
const operator = [verifyToken, requireRole([Role.SYSTEM_OPERATOR])];

/**
 * @openapi
 * tags:
 *   - name: Incidents (UI-10)
 *     description: Students report faulty equipment
 *   - name: Incidents (UI-14)
 *     description: System Operator triages and dispatches incidents
 */

/**
 * @openapi
 * /incidents:
 *   post:
 *     summary: Report an equipment issue (UI-10, UC-08)
 *     description: Creates a REPORTED incident and takes the equipment out of service (vehicle / parking / charger -> MAINTENANCE).
 *     tags: [Incidents (UI-10)]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [targetType, issueType, description]
 *             properties:
 *               targetType: { type: string, enum: [VEHICLE, CHARGING_POINT, CONNECTOR, PARKING_SPACE, HUB_FACILITY] }
 *               equipmentId: { type: string, description: Required unless targetType is HUB_FACILITY }
 *               hubId: { type: string, description: Required for HUB_FACILITY; otherwise taken from the equipment }
 *               issueType: { type: string, example: Flat tyre }
 *               description: { type: string, minLength: 10 }
 *               images: { type: array, maxItems: 3, items: { type: string } }
 *     responses:
 *       201: { description: Incident created }
 *       400: { description: INVALID_INCIDENT_INPUT }
 *       404: { description: EQUIPMENT_NOT_FOUND }
 *       409: { description: DUPLICATE_INCIDENT (equipment already has an open incident) }
 *   get:
 *     summary: Incident board (UI-14, UC-12)
 *     description: |
 *       `open` = REPORTED, INVESTIGATING (triage, oldest first) then ASSIGNED, IN_PROGRESS (severity, then oldest).
 *       `done` = closed today.
 *     tags: [Incidents (UI-14)]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: tab, schema: { type: string, enum: [open, done], default: open } }
 *       - { in: query, name: hubId, schema: { type: string } }
 *       - { in: query, name: severity, schema: { type: string, enum: [LOW, MEDIUM, HIGH, CRITICAL] } }
 *       - { in: query, name: q, schema: { type: string }, description: Search code, title, equipment, hub, reporter }
 *     responses:
 *       200: { description: Incidents plus meta.counts }
 */
incidentsRoutes.post('/', ...student, c.create);
incidentsRoutes.get('/', ...operator, c.list);

/**
 * @openapi
 * /incidents/mine:
 *   get:
 *     summary: My reports (UI-10 history)
 *     tags: [Incidents (UI-10)]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: The student's incidents, newest first }
 */
incidentsRoutes.get('/mine', ...student, c.listMine);

/**
 * @openapi
 * /incidents/{id}:
 *   get:
 *     summary: Incident detail (UI-14)
 *     tags: [Incidents (UI-14)]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string }, description: id or code }]
 *     responses:
 *       200: { description: Incident }
 *       404: { description: INCIDENT_NOT_FOUND }
 */
incidentsRoutes.get('/:id', ...operator, c.getOne);

/**
 * @openapi
 * /incidents/{id}/classify:
 *   patch:
 *     summary: Set severity (REPORTED/INVESTIGATING -> INVESTIGATING)
 *     tags: [Incidents (UI-14)]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [severity]
 *             properties:
 *               severity: { type: string, enum: [LOW, MEDIUM, HIGH, CRITICAL] }
 *     responses:
 *       200: { description: Updated incident }
 *       422: { description: INVALID_INCIDENT_STATE }
 */
incidentsRoutes.patch('/:id/classify', ...operator, c.classify);

/**
 * @openapi
 * /incidents/{id}/dispatch:
 *   patch:
 *     summary: Dispatch or reassign to a maintenance team (INVESTIGATING/ASSIGNED -> ASSIGNED)
 *     description: Picks the least busy team member with fewer than 10 open tasks and creates a maintenance task.
 *     tags: [Incidents (UI-14)]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [teamId]
 *             properties:
 *               teamId: { type: string, example: TEAM-B }
 *               priority: { type: string, enum: [now, next] }
 *               note: { type: string }
 *     responses:
 *       200: { description: Updated incident with its task }
 *       404: { description: TEAM_NOT_FOUND }
 *       409: { description: CREW_UNAVAILABLE }
 *       422: { description: INVALID_INCIDENT_STATE }
 */
incidentsRoutes.patch('/:id/dispatch', ...operator, c.dispatch);

/**
 * @openapi
 * /incidents/{id}/dismiss:
 *   patch:
 *     summary: Dismiss a false report (-> REJECTED) and release the equipment
 *     tags: [Incidents (UI-14)]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               reason: { type: string }
 *     responses:
 *       200: { description: Updated incident }
 *       422: { description: INVALID_INCIDENT_STATE }
 */
incidentsRoutes.patch('/:id/dismiss', ...operator, c.dismiss);

export default incidentsRoutes;
