import { Router } from 'express';
import { hubsController } from './hubs.controller.js';

export const hubsRoutes = Router();

/**
 * @openapi
 * tags:
 *   name: Hubs (UI-03 Search & Hub Resources)
 *   description: Search nearby hubs in VNU-HCM University Village (Thủ Đức, Dĩ An) for Ride, Parking, Charging and view live Hub resources (UI-03)
 */

/**
 * @openapi
 * /hubs:
 *   get:
 *     summary: List or search hubs for Ride / Parking / Charging (UI-03)
 *     tags: [Hubs (UI-03 Search & Hub Resources)]
 *     parameters:
 *       - in: query
 *         name: service
 *         schema:
 *           type: string
 *           enum: [ride, parking, charging]
 *           default: ride
 *         description: Service mode to query (ride, parking, charging)
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Optional hub name or keyword search (e.g. campus-core-hub)
 *       - in: query
 *         name: lat
 *         schema:
 *           type: number
 *           example: 10.8805
 *         description: Optional start/search point latitude in University Village (Thủ Đức, Dĩ An)
 *       - in: query
 *         name: lng
 *         schema:
 *           type: number
 *           example: 106.8054
 *         description: Optional start/search point longitude in University Village (Thủ Đức, Dĩ An)
 *       - in: query
 *         name: destLat
 *         schema:
 *           type: number
 *           example: 10.8821
 *         description: Optional destination latitude to also return nearest drop-off hubs (dropoffHubs)
 *       - in: query
 *         name: destLng
 *         schema:
 *           type: number
 *           example: 106.7826
 *         description: Optional destination longitude to also return nearest drop-off hubs (dropoffHubs)
 *       - in: query
 *         name: radius
 *         schema:
 *           type: number
 *           default: 5000
 *           example: 5000
 *         description: Max search radius in meters (default 5000m within University Village)
 *       - in: query
 *         name: startTime
 *         schema:
 *           type: string
 *           format: date-time
 *           example: "2026-10-04T09:30:00"
 *         description: Optional reservation start time window (for parking/charging availability)
 *       - in: query
 *         name: endTime
 *         schema:
 *           type: string
 *           format: date-time
 *           example: "2026-10-04T11:30:00"
 *         description: Optional reservation end time window (for parking/charging availability)
 *     responses:
 *       200:
 *         description: List of matching active hubs with live resource counts (and dropoffHubs if destLat/destLng provided)
 *       400:
 *         description: Invalid service mode, coordinates, radius, or time range
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
hubsRoutes.get('/', hubsController.searchOrListHubs);

/**
 * @openapi
 * /hubs:
 *   post:
 *     summary: Search hubs via POST for Ride / Parking / Charging (UI-03)
 *     tags: [Hubs (UI-03 Search & Hub Resources)]
 *     parameters:
 *       - in: query
 *         name: service
 *         schema:
 *           type: string
 *           enum: [ride, parking, charging]
 *         description: Service mode (ride, parking, charging)
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *           example: campus-core-hub
 *         description: Optional hub name search string
 *       - in: query
 *         name: startTime
 *         schema:
 *           type: string
 *           example: "2026-10-04T09:30:00"
 *       - in: query
 *         name: endTime
 *         schema:
 *           type: string
 *           example: "2026-10-04T11:30:00"
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               service:
 *                 type: string
 *                 enum: [ride, parking, charging]
 *                 example: parking
 *               search:
 *                 type: string
 *                 example: campus-core-hub
 *               locationName:
 *                 type: string
 *                 example: Campus Core Hub
 *               latitude:
 *                 type: number
 *                 example: 10.8805
 *               longitude:
 *                 type: number
 *                 example: 106.8054
 *               lat:
 *                 type: number
 *                 example: 10.8805
 *               lng:
 *                 type: number
 *                 example: 106.8054
 *               destLat:
 *                 type: number
 *                 example: 10.8821
 *               destLng:
 *                 type: number
 *                 example: 106.7826
 *               radius:
 *                 type: number
 *                 example: 5000
 *               startTime:
 *                 type: string
 *                 example: "2026-10-04T09:30:00"
 *               endTime:
 *                 type: string
 *                 example: "2026-10-04T11:30:00"
 *     responses:
 *       200:
 *         description: Matching hubs with resource availability for the requested service and time window
 *       400:
 *         description: Invalid request parameters
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
hubsRoutes.post('/', hubsController.searchOrListHubs);

/**
 * @openapi
 * /hubs/reserve/{hubId}/parking:
 *   get:
 *     summary: Get available parking slots at a hub for reservation (UI-03 section 5.1)
 *     tags: [Hubs (UI-03 Search & Hub Resources)]
 *     parameters:
 *       - in: path
 *         name: hubId
 *         required: true
 *         schema:
 *           type: string
 *           example: hub-1
 *     responses:
 *       200:
 *         description: Available parking slots at the hub
 *       404:
 *         description: Hub not found
 */
hubsRoutes.get('/reserve/:hubId/parking', hubsController.getHubParking);

/**
 * @openapi
 * /hubs/{hubId}:
 *   get:
 *     summary: Get single hub information and resource summary (UI-03 section 4.1)
 *     tags: [Hubs (UI-03 Search & Hub Resources)]
 *     parameters:
 *       - in: path
 *         name: hubId
 *         required: true
 *         schema:
 *           type: string
 *           example: hub-1
 *       - in: query
 *         name: lat
 *         schema:
 *           type: number
 *       - in: query
 *         name: lng
 *         schema:
 *           type: number
 *     responses:
 *       200:
 *         description: Hub detail and resource breakdown
 *       404:
 *         description: Hub not found
 */
hubsRoutes.get('/:hubId', hubsController.getHubById);

/**
 * @openapi
 * /hubs/{hubId}/vehicles:
 *   get:
 *     summary: Get available vehicles at a hub (UI-03 section 4.2)
 *     tags: [Hubs (UI-03 Search & Hub Resources)]
 *     parameters:
 *       - in: path
 *         name: hubId
 *         required: true
 *         schema:
 *           type: string
 *           example: hub-1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           example: 2
 *         description: Optional limit of optimal vehicles to return
 *     responses:
 *       200:
 *         description: List of available vehicles sorted by battery level
 *       404:
 *         description: Hub not found
 */
hubsRoutes.get('/:hubId/vehicles', hubsController.getHubVehicles);

/**
 * @openapi
 * /hubs/{hubId}/parking:
 *   get:
 *     summary: Get available parking slots at a hub (UI-03 section 4 & 5.1)
 *     tags: [Hubs (UI-03 Search & Hub Resources)]
 *     parameters:
 *       - in: path
 *         name: hubId
 *         required: true
 *         schema:
 *           type: string
 *           example: hub-1
 *     responses:
 *       200:
 *         description: Available parking slots at the hub
 *       404:
 *         description: Hub not found
 */
hubsRoutes.get('/:hubId/parking', hubsController.getHubParking);

/**
 * @openapi
 * /hubs/{hubId}/charging:
 *   get:
 *     summary: Get charging points/slots at a hub (UI-03 section 4 & 6.1)
 *     tags: [Hubs (UI-03 Search & Hub Resources)]
 *     parameters:
 *       - in: path
 *         name: hubId
 *         required: true
 *         schema:
 *           type: string
 *           example: hub-1
 *     responses:
 *       200:
 *         description: Charging slots at the hub
 *       404:
 *         description: Hub not found
 */
hubsRoutes.get('/:hubId/charging', hubsController.getHubCharging);

export default hubsRoutes;
