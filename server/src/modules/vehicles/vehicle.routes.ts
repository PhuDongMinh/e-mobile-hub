import { Role } from '@e-mobile-hub/shared/domain/enum';
import { Router } from 'express';
import { requireRole, verifyToken } from '../../core/auth/auth.middleware.js';
import type { VehicleController } from './vehicle.controller.js';

export function createVehicleRoutes(vehicleController: VehicleController): Router {
  const vehicleRoutes = Router();

  /**
   * @openapi
   * tags:
   *   name: Vehicles
   *   description: Vehicle fleet inventory, relocation, 15-min hold reservations, and QR pickup
   */

  /**
   * @openapi
   * /vehicles:
   *   get:
   *     summary: List vehicles with optional hub, status, or category filters
   *     tags: [Vehicles]
   *     parameters:
   *       - in: query
   *         name: hubId
   *         schema:
   *           type: string
   *           example: hub-1
   *       - in: query
   *         name: status
   *         schema:
   *           type: string
   *           enum: [AVAILABLE, RESERVED, IN_USE, CHARGING, MAINTENANCE, UNAVAILABLE]
   *       - in: query
   *         name: category
   *         schema:
   *           type: string
   *           enum: [E_BIKE, E_MOTORCYCLE, E_MOPED]
   *     responses:
   *       200:
   *         description: List of matching fleet vehicles
   */
  vehicleRoutes.get('/', vehicleController.listVehicles);

  /**
   * @openapi
   * /vehicles/relocate:
   *   post:
   *     summary: Batch relocate vehicles to a target hub and trigger Hook 2 auto-charge if SoC < threshold
   *     tags: [Vehicles]
   *     security:
   *       - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [vehicleIds, targetHubId]
   *             properties:
   *               vehicleIds:
   *                 type: array
   *                 items:
   *                   type: string
   *                 example: [vehicle-6]
   *               targetHubId:
   *                 type: string
   *                 example: hub-2
   *     responses:
   *       200:
   *         description: Relocation result with autoChargeTriggered flag per vehicle
   *       400:
   *         description: Invalid payload or vehicle cannot be relocated in current state
   *       403:
   *         description: Requires SYSTEM_OPERATOR or HUB_OPERATOR
   *       404:
   *         description: Target hub or vehicle not found
   */
  vehicleRoutes.post(
    '/relocate',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    vehicleController.relocateVehicles
  );

  // IMPORTANT: /reservations* and /pickup must be registered BEFORE /:vehicleId

  /**
   * @openapi
   * /vehicles/reservations:
   *   get:
   *     summary: List vehicle reservations for current user (supports active/history/all & pagination)
   *     tags: [Vehicles]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: query
   *         name: status
   *         schema:
   *           type: string
   *           enum: [active, history, all]
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           example: 1
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           example: 20
   *       - in: query
   *         name: userId
   *         schema:
   *           type: string
   *         description: Optional userId filter (operators only; students always scoped to self)
   *     responses:
   *       200:
   *         description: Vehicle reservations list (or paginated items + metadata when page/limit supplied)
   *       401:
   *         description: Unauthorized
   */
  vehicleRoutes.get('/reservations', verifyToken, vehicleController.listReservations);

  /**
   * @openapi
   * /vehicles/reservations:
   *   post:
   *     summary: Create a 15-minute vehicle hold reservation (UI-04) with Estimated Trip Battery Guard
   *     tags: [Vehicles]
   *     security:
   *       - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [vehicleId, pickupHubId, destinationHubId]
   *             properties:
   *               vehicleId:
   *                 type: string
   *                 example: vehicle-5
   *               pickupHubId:
   *                 type: string
   *                 example: hub-1
   *               destinationHubId:
   *                 type: string
   *                 example: hub-2
   *     responses:
   *       201:
   *         description: Vehicle reserved with 15-minute hold expiry
   *       400:
   *         description: Battery insufficient for estimated route, invalid hubs, or missing fields
   *       404:
   *         description: Vehicle or hub not found
   *       409:
   *         description: Vehicle no longer available or user already has active hold/trip
   */
  vehicleRoutes.post('/reservations', verifyToken, vehicleController.reserveVehicle);

  /**
   * @openapi
   * /vehicles/reservations/{reservationId}:
   *   get:
   *     summary: Get single vehicle reservation details
   *     tags: [Vehicles]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: reservationId
   *         required: true
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Reservation details including vehicle and pickup/destination hubs
   *       403:
   *         description: Forbidden (not reservation owner or operator)
   *       404:
   *         description: Reservation not found
   */
  vehicleRoutes.get(
    '/reservations/:reservationId',
    verifyToken,
    vehicleController.getReservationDetail
  );

  /**
   * @openapi
   * /vehicles/reservations/{reservationId}/cancel:
   *   patch:
   *     summary: Cancel an active CONFIRMED vehicle hold and release the vehicle back to AVAILABLE
   *     tags: [Vehicles]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: reservationId
   *         required: true
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Reservation cancelled and vehicle released
   *       400:
   *         description: Reservation cannot be cancelled in current status
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Reservation not found
   */
  vehicleRoutes.patch(
    '/reservations/:reservationId/cancel',
    verifyToken,
    vehicleController.cancelReservation
  );

  vehicleRoutes.post(
    '/reservations/:reservationId/pickup',
    verifyToken,
    vehicleController.pickupVehicle
  );

  /**
   * @openapi
   * /vehicles/pickup:
   *   post:
   *     summary: Pick up a vehicle via code (supports reserved pickup with reservationId or direct walk-up pickup, UI-06)
   *     tags: [Vehicles]
   *     security:
   *       - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [vehicleCode]
   *             properties:
   *               vehicleCode:
   *                 type: string
   *                 example: EB-2045
   *               reservationId:
   *                 type: string
   *                 description: Optional CONFIRMED hold reservationId (omit for walk-up pickup)
   *               destinationHubId:
   *                 type: string
   *                 example: hub-2
   *     responses:
   *       200:
   *         description: Pickup successful, Trip ONGOING created (plus auto VehicleReservation for walk-up)
   *       400:
   *         description: Low battery (<20%), expired hold, invalid code, or maintenance state
   *       404:
   *         description: Vehicle or reservation not found
   *       409:
   *         description: Vehicle in use, held by another user, or student already has active hold/trip
   */
  vehicleRoutes.post('/pickup', verifyToken, vehicleController.pickupVehicle);

  /**
   * @openapi
   * /vehicles/{vehicleId}:
   *   get:
   *     summary: Get single vehicle details + optional Estimated Trip Battery check against destinationHubId (UI-04)
   *     tags: [Vehicles]
   *     parameters:
   *       - in: path
   *         name: vehicleId
   *         required: true
   *         schema:
   *           type: string
   *           example: vehicle-5
   *       - in: query
   *         name: destinationHubId
   *         schema:
   *           type: string
   *           example: hub-2
   *     responses:
   *       200:
   *         description: Vehicle details and tripEstimate (when destinationHubId provided)
   *       404:
   *         description: Vehicle not found
   */
  vehicleRoutes.get('/:vehicleId', vehicleController.getVehicleDetail);

  return vehicleRoutes;
}
