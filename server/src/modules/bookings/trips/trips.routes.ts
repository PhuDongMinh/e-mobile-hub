import { Router } from 'express';
import { verifyToken } from '../../../core/auth/auth.middleware.js';
import type { TripsController } from './trips.controller.js';

export function createTripsRoutes(tripsController: TripsController): Router {
  const tripsRoutes = Router();

  /**
   * @openapi
   * tags:
   *   name: Trips (UI-07 Active Trip & Return)
   *   description: Active ride session lifecycle, 3 return checks, return execution & trip summary (UI-07)
   */

  tripsRoutes.use(verifyToken);

  /**
   * @openapi
   * /trips/active:
   *   get:
   *     summary: Get the authenticated user's currently active ONGOING trip (UI-07)
   *     tags: [Trips (UI-07 Active Trip & Return)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: query
   *         name: userId
   *         schema:
   *           type: string
   *         description: Optional userId lookup
   *     responses:
   *       200:
   *         description: Active trip object or null when no ONGOING trip exists
   *       401:
   *         description: Unauthorized
   */
  tripsRoutes.get('/active', tripsController.getActiveTrip);

  /**
   * @openapi
   * /trips:
   *   get:
   *     summary: List trips for current user (optionally filtered by status)
   *     tags: [Trips (UI-07 Active Trip & Return)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: query
   *         name: status
   *         schema:
   *           type: string
   *           enum: [ONGOING, COMPLETED, CANCELLED]
   *       - in: query
   *         name: userId
   *         schema:
   *           type: string
   *         description: Optional userId filter (operators only; students scoped to self)
   *     responses:
   *       200:
   *         description: List of trips ordered by most recent
   *       401:
   *         description: Unauthorized
   */
  tripsRoutes.get('/', tripsController.listTrips);

  /**
   * @openapi
   * /trips/{tripId}/return-checks:
   *   get:
   *     summary: Verify the 3 return conditions (geofence zone, available SHARED_ONLY/FLEXIBLE bay, vehicle lock)
   *     tags: [Trips (UI-07 Active Trip & Return)]
   *     security:
   *       - bearerAuth: []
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
   *           example: hub-2
   *         description: Optional; must equal the trip destination hub (defaults to it). Any other hub -> 400 WRONG_RETURN_HUB
   *     responses:
   *       200:
   *         description: Return readiness (zone = latest trip telemetry within returnZoneRadiusM of destination hub; isPositionAvailable=false when no telemetry), assigned bay recommendation, and active hubs list
   *       400:
   *         description: WRONG_RETURN_HUB or trip not ongoing
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Trip or hub not found
   */
  tripsRoutes.get('/:tripId/return-checks', tripsController.checkReturnConditions);

  /**
   * @openapi
   * /trips/{tripId}/return:
   *   post:
   *     summary: Complete an ongoing trip, park the vehicle in target hub bay, and trigger Hook 2 auto-charge if SoC < 30%
   *     tags: [Trips (UI-07 Active Trip & Return)]
   *     security:
   *       - bearerAuth: []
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
   *             required: [returnHubId]
   *             properties:
   *               returnHubId:
   *                 type: string
   *                 example: hub-2
   *               parkingSlot:
   *                 type: string
   *               parkingSpaceId:
   *                 type: string
   *     responses:
   *       200:
   *         description: Trip completed and summary returned
   *       400:
   *         description: Trip not ongoing, no available parking space, OUTSIDE_RETURN_ZONE (out of zone or no position), VEHICLE_NOT_LOCKED, or WRONG_RETURN_HUB
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Trip or hub not found
   *       409:
   *         description: Concurrency conflict claiming parking space or trip
   */
  tripsRoutes.post('/:tripId/return', tripsController.confirmReturn);

  /**
   * @openapi
   * /trips/{tripId}/notify-hub-full:
   *   post:
   *     summary: Notify hub operator via Socket.IO alert when target return hub has no free bays
   *     tags: [Trips (UI-07 Active Trip & Return)]
   *     security:
   *       - bearerAuth: []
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
   *             required: [hubId]
   *             properties:
   *               hubId:
   *                 type: string
   *                 example: hub-2
   *     responses:
   *       200:
   *         description: Alert emitted to hub operator
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Trip or hub not found
   */
  tripsRoutes.post('/:tripId/notify-hub-full', tripsController.notifyHubFull);

  tripsRoutes.get('/:tripId/summary', tripsController.getTripById);

  /**
   * @openapi
   * /trips/{tripId}:
   *   get:
   *     summary: Get single trip summary/details by tripId
   *     tags: [Trips (UI-07 Active Trip & Return)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: tripId
   *         required: true
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Trip details
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Trip not found
   */
  tripsRoutes.get('/:tripId', tripsController.getTripById);

  return tripsRoutes;
}
