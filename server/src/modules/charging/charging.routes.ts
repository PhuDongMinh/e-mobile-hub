import { Router } from 'express';
import { ChargingController } from './charging.controller.js';

export const chargingRoutes = Router();
const controller = new ChargingController();

/**
 * @openapi
 * tags:
 *   name: Charging (UI-09 Private Vehicle Charging)
 *   description: Private vehicle charging request evaluation, priority preview, and session management (UI-09)
 */

/**
 * @openapi
 * /charging/preview:
 *   get:
 *     summary: Evaluate charging allocation and priority preview (UI-09)
 *     tags: [Charging (UI-09 Private Vehicle Charging)]
 *     parameters:
 *       - in: query
 *         name: hubId
 *         required: true
 *         schema:
 *           type: string
 *           example: hub-1
 *         description: Hub ID where charging is requested
 *       - in: query
 *         name: battery
 *         required: true
 *         schema:
 *           type: integer
 *           minimum: 0
 *           maximum: 100
 *           example: 25
 *         description: Current battery percentage (must be < 80%)
 *       - in: query
 *         name: leaveBy
 *         required: true
 *         schema:
 *           type: string
 *           example: "17:30"
 *         description: Expected departure time (HH:mm format or ISO datetime)
 *       - in: query
 *         name: vehicleSource
 *         schema:
 *           type: string
 *           enum: [MY_EV, HUB_VEHICLE]
 *           default: MY_EV
 *         description: Vehicle source type
 *       - in: query
 *         name: bookingCode
 *         schema:
 *           type: string
 *           example: PK-8K2
 *         description: Associated parking booking code (optional)
 *       - in: query
 *         name: preferredChargerId
 *         schema:
 *           type: string
 *           example: charging-1
 *         description: Specific charger ID preferred by user
 *     responses:
 *       200:
 *         description: Preview evaluation (ASSIGNED with charger details, or UNAVAILABLE with nearby alternatives)
 *       400:
 *         description: Battery >= 80% or invalid leave-by time
 *       404:
 *         description: Hub not found
 */
chargingRoutes.get('/preview', controller.getPreview);

/**
 * @openapi
 * /charging/requests:
 *   post:
 *     summary: Submit a charging request and lock charger for 10 minutes (UI-09)
 *     tags: [Charging (UI-09 Private Vehicle Charging)]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - hubId
 *               - battery
 *               - leaveBy
 *             properties:
 *               hubId:
 *                 type: string
 *                 example: hub-1
 *               battery:
 *                 type: integer
 *                 minimum: 0
 *                 maximum: 100
 *                 example: 25
 *               leaveBy:
 *                 type: string
 *                 example: "17:30"
 *               vehicleSource:
 *                 type: string
 *                 enum: [MY_EV, HUB_VEHICLE]
 *                 default: MY_EV
 *               bookingCode:
 *                 type: string
 *                 example: PK-8K2
 *               vehicleLabel:
 *                 type: string
 *                 example: "Your EV · space P-01"
 *               preferredChargerId:
 *                 type: string
 *                 example: charging-1
 *               timezoneOffset:
 *                 type: string
 *                 example: "+07:00"
 *                 description: Preferred timezone offset for timestamps in responses (defaults to +07:00)
 *     responses:
 *       201:
 *         description: Charging request confirmed. Charger is held for 10 minutes.
 *       400:
 *         description: Battery >= 80%, invalid time, or active session already exists for this vehicle
 *       404:
 *         description: Hub not found
 *       409:
 *         description: All charging ports currently occupied
 */
chargingRoutes.post('/requests', controller.createRequest);

/**
 * @openapi
 * /charging/sessions:
 *   get:
 *     summary: List charging sessions (UI-09)
 *     tags: [Charging (UI-09 Private Vehicle Charging)]
 *     parameters:
 *       - in: query
 *         name: userId
 *         schema:
 *           type: string
 *       - in: query
 *         name: hubId
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [CONFIRMED, CHARGING, COMPLETED, CANCELLED, REJECTED]
 *     responses:
 *       200:
 *         description: List of charging sessions
 */
chargingRoutes.get('/sessions', controller.listSessions);

/**
 * @openapi
 * /charging/sessions/{id}:
 *   get:
 *     summary: Get charging session details with dynamic real-time progress (UI-09)
 *     tags: [Charging (UI-09 Private Vehicle Charging)]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           example: CHG-4011
 *         description: Charging session ID
 *     responses:
 *       200:
 *         description: Charging session details including realtime battery % and schedule
 *       404:
 *         description: Charging session not found
 */
chargingRoutes.get('/sessions/:id', controller.getSessionDetail);

/**
 * @openapi
 * /charging/sessions/{id}/plug-in:
 *   post:
 *     summary: Activate charging session when vehicle is plugged in (UI-09)
 *     tags: [Charging (UI-09 Private Vehicle Charging)]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           example: CHG-4011
 *     responses:
 *       200:
 *         description: Plug-in confirmed. Charging is now in progress.
 *       400:
 *         description: Port hold expired past 10 minutes, or invalid session status
 *       404:
 *         description: Charging session not found
 */
chargingRoutes.post('/sessions/:id/plug-in', controller.plugIn);

/**
 * @openapi
 * /charging/sessions/{id}/stop:
 *   post:
 *     summary: Manually stop charging session (UI-09)
 *     tags: [Charging (UI-09 Private Vehicle Charging)]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           example: CHG-4011
 *     responses:
 *       200:
 *         description: Charging stopped. Energy consumed and final battery calculated.
 *       400:
 *         description: Session is not actively charging
 *       404:
 *         description: Charging session not found
 */
chargingRoutes.post('/sessions/:id/stop', controller.stop);

/**
 * @openapi
 * /charging/sessions/{id}/cancel:
 *   post:
 *     summary: Cancel a confirmed charging request during 10-minute hold window (UI-09)
 *     tags: [Charging (UI-09 Private Vehicle Charging)]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           example: CHG-4011
 *     responses:
 *       200:
 *         description: Charging request cancelled and port released to AVAILABLE
 *       400:
 *         description: Session is already charging or completed
 *       404:
 *         description: Charging session not found
 */
chargingRoutes.post('/sessions/:id/cancel', controller.cancel);

chargingRoutes.get('/', (_req, res) => {
  const liveState = (globalThis as any).__EMH_STATE__;
  res.json({ success: true, data: liveState?.chargingPoints ?? [] });
});

export default chargingRoutes;
