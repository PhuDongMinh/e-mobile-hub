import { Router } from 'express';
import { reservationController } from './reservations.controller.js';

const router = Router();

/**
 * @openapi
 * tags:
 *   name: Reservations (UI-05 My Reservations & Vehicle Hold)
 *   description: Vehicle, Parking and Charging Reservations, Hold cancellations, and Pickups (UI-05, UI-04, UI-06)
 */

/**
 * @openapi
 * /reservations:
 *   get:
 *     summary: List reservations for student (UI-05)
 *     tags: [Reservations (UI-05 My Reservations & Vehicle Hold)]
 *     parameters:
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *           enum: [vehicle, parking, charging]
 *         description: Optional reservation tab filter
 *       - in: query
 *         name: userId
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of reservations
 */
router.get('/', reservationController.listReservations);

/**
 * @openapi
 * /reservations/vehicle:
 *   get:
 *     summary: Get vehicle reservations for student (UI-05 Vehicles Tab)
 *     tags: [Reservations (UI-05 My Reservations & Vehicle Hold)]
 *     responses:
 *       200:
 *         description: List of vehicle reservations
 */
router.get('/vehicle', reservationController.getVehicleReservations);

/**
 * @openapi
 * /reservations/parking:
 *   get:
 *     summary: Get parking bookings for student (UI-05 Parking Tab)
 *     tags: [Reservations (UI-05 My Reservations & Vehicle Hold)]
 *     responses:
 *       200:
 *         description: List of parking reservations
 */
router.get('/parking', reservationController.getParkingReservations);

/**
 * @openapi
 * /reservations/charging:
 *   get:
 *     summary: Get charging requests for student (UI-05 Charging Tab)
 *     tags: [Reservations (UI-05 My Reservations & Vehicle Hold)]
 *     responses:
 *       200:
 *         description: List of charging requests
 */
router.get('/charging', reservationController.getChargingReservations);

/**
 * @openapi
 * /reservations/vehicles:
 *   post:
 *     summary: Create a vehicle reservation (15-min hold)
 *     tags: [Reservations (UI-05 My Reservations & Vehicle Hold)]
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
 *       400:
 *         description: Vehicle not available or invalid hub
 */
router.post('/vehicles', reservationController.reserveVehicle);

/**
 * @openapi
 * /reservations/pickup:
 *   post:
 *     summary: Verify vehicle code and pick up vehicle without reservation ID (direct pickup)
 *     tags: [Reservations (UI-05 My Reservations & Vehicle Hold)]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - vehicleCode
 *             properties:
 *               vehicleCode:
 *                 type: string
 *                 example: EB-2041
 *     responses:
 *       200:
 *         description: Pickup successful, trip started
 */
router.post('/pickup', reservationController.pickupVehicle);

/**
 * @openapi
 * /reservations/{reservationId}/pickup:
 *   post:
 *     summary: Verify vehicle code and complete pickup for a reserved vehicle (UI-06)
 *     tags: [Reservations (UI-05 My Reservations & Vehicle Hold)]
 *     parameters:
 *       - in: path
 *         name: reservationId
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
 *               - vehicleCode
 *             properties:
 *               vehicleCode:
 *                 type: string
 *                 example: EB-2041
 *     responses:
 *       200:
 *         description: Pickup successful, trip started
 *       400:
 *         description: Expired or code mismatch
 *       404:
 *         description: Reservation or vehicle not found
 */
router.post('/:reservationId/pickup', reservationController.pickupVehicle);

/**
 * @openapi
 * /reservations/{reservationId}/cancel:
 *   patch:
 *     summary: Cancel a reservation via PATCH (UI-04 / UI-05)
 *     tags: [Reservations (UI-05 My Reservations & Vehicle Hold)]
 *     parameters:
 *       - in: path
 *         name: reservationId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Reservation cancelled
 *       400:
 *         description: Cannot cancel reservation
 */
router.patch('/:reservationId/cancel', reservationController.cancelReservation);

/**
 * @openapi
 * /reservations/{reservationId}:
 *   delete:
 *     summary: Cancel a reservation via DELETE (UI-04 / UI-05)
 *     tags: [Reservations (UI-05 My Reservations & Vehicle Hold)]
 *     parameters:
 *       - in: path
 *         name: reservationId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Reservation cancelled
 *       400:
 *         description: Cannot cancel reservation
 */
router.delete('/:reservationId', reservationController.cancelReservation);

/**
 * @openapi
 * /reservations/{reservationId}:
 *   get:
 *     summary: Get details of a reservation
 *     tags: [Reservations (UI-05 My Reservations & Vehicle Hold)]
 *     parameters:
 *       - in: path
 *         name: reservationId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Reservation details
 *       404:
 *         description: Reservation not found
 */
router.get('/:reservationId', reservationController.getReservationById);

export default router;
