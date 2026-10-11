import { Router } from 'express';
import { reservationController } from './reservations.controller.js';

const router = Router();

/**
 * @openapi
 * tags:
 *   name: Bookings
 *   description: Vehicle and Resource Reservations (v1)
 */

/**
 * @openapi
 * /bookings/reservations/vehicles:
 *   post:
 *     summary: Create a vehicle reservation
 *     tags: [Bookings]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - userId
 *               - vehicleId
 *               - pickupHubId
 *               - destinationHubId
 *             properties:
 *               userId:
 *                 type: string
 *                 example: user-student-1
 *               vehicleId:
 *                 type: string
 *                 example: vehicle-1
 *               pickupHubId:
 *                 type: string
 *                 example: hub-1
 *               destinationHubId:
 *                 type: string
 *                 example: hub-2
 *     responses:
 *       201:
 *         description: Vehicle reservation created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data: { type: object }
 *       400:
 *         description: Vehicle not available or invalid hub
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ErrorResponse' }
 */
router.post('/vehicles', reservationController.reserveVehicle.bind(reservationController));

export default router;
