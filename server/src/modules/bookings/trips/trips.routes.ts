import { Router } from 'express';
import { tripsController } from './trips.controller.js';

export const tripsRoutes = Router();

/**
 * @openapi
 * tags:
 *   name: Trips (UI-07 Active Trip & Return)
 *   description: Realtime active trip telemetry, validation of return conditions, return execution, and trip summaries (UI-07)
 */

/**
 * @openapi
 * /trips/active:
 *   get:
 *     summary: Get current active trip for student (UI-07)
 *     tags: [Trips (UI-07 Active Trip & Return)]
 *     parameters:
 *       - in: query
 *         name: userId
 *         schema:
 *           type: string
 *         description: Optional student user ID (defaults to authenticated user or user-student-1)
 *     responses:
 *       200:
 *         description: Current ongoing trip details or null if no active trip
 */
tripsRoutes.get('/active', tripsController.getActiveTrip);

/**
 * @openapi
 * /trips:
 *   get:
 *     summary: List trip history for student / system (UI-07)
 *     tags: [Trips (UI-07 Active Trip & Return)]
 *     parameters:
 *       - in: query
 *         name: userId
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [ONGOING, COMPLETED, CANCELLED]
 *     responses:
 *       200:
 *         description: List of trips
 */
tripsRoutes.get('/', tripsController.listTrips);

/**
 * @openapi
 * /trips/{tripId}/return-checks:
 *   get:
 *     summary: Validate 3 return conditions before return (UI-07)
 *     tags: [Trips (UI-07 Active Trip & Return)]
 *     parameters:
 *       - in: path
 *         name: tripId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: hubId
 *         schema:
 *           type: string
 *         description: Optional target return hub ID to check (defaults to drop-off hub)
 *     responses:
 *       200:
 *         description: Status of 3 return conditions (zone, bay availability, locked)
 *       404:
 *         description: Trip or hub not found
 */
tripsRoutes.get('/:tripId/return-checks', tripsController.checkReturnConditions);

/**
 * @openapi
 * /trips/{tripId}/return:
 *   post:
 *     summary: Confirm vehicle return and complete trip (UI-07)
 *     tags: [Trips (UI-07 Active Trip & Return)]
 *     parameters:
 *       - in: path
 *         name: tripId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - returnHubId
 *             properties:
 *               returnHubId:
 *                 type: string
 *                 example: hub-1
 *               parkingSlot:
 *                 type: string
 *                 example: P-03
 *     responses:
 *       200:
 *         description: Vehicle returned successfully with completed trip summary
 *       400:
 *         description: Trip not in ongoing status or no parking space available
 *       404:
 *         description: Trip or return hub not found
 */
tripsRoutes.post('/:tripId/return', tripsController.confirmReturn);

/**
 * @openapi
 * /trips/{tripId}/summary:
 *   get:
 *     summary: Get trip summary after completed return (UI-07)
 *     tags: [Trips (UI-07 Active Trip & Return)]
 *     parameters:
 *       - in: path
 *         name: tripId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Full trip summary with route, distance, duration and battery metrics
 *       404:
 *         description: Trip not found
 */
tripsRoutes.get('/:tripId/summary', tripsController.getTripSummary);

/**
 * @openapi
 * /trips/{tripId}/notify-hub-full:
 *   post:
 *     summary: Inform hub operator that return hub has no parking spaces
 *     tags: [Trips (UI-07 Active Trip & Return)]
 *     parameters:
 *       - in: path
 *         name: tripId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               hubId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Hub operator notified
 */
tripsRoutes.post('/:tripId/notify-hub-full', tripsController.notifyHubFull);

/**
 * @openapi
 * /trips/{tripId}:
 *   get:
 *     summary: Get trip details by ID
 *     tags: [Trips (UI-07 Active Trip & Return)]
 *     parameters:
 *       - in: path
 *         name: tripId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Trip details
 *       404:
 *         description: Trip not found
 */
tripsRoutes.get('/:tripId', tripsController.getTripById);

export default tripsRoutes;

