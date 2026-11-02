import { Router } from 'express';
import { parkingController } from './parking.controller.js';

export const parkingRoutes = Router();

/**
 * @openapi
 * tags:
 *   name: Parking (UI-08 Private Parking & Reservation)
 *   description: Private vehicle parking availability checking, slot reservation, and lifecycle management (UI-08)
 */

/**
 * @openapi
 * /parking/availability:
 *   get:
 *     summary: Check parking space availability for a time window (UI-08)
 *     tags: [Parking (UI-08 Private Parking & Reservation)]
 *     parameters:
 *       - in: query
 *         name: hubId
 *         required: true
 *         schema:
 *           type: string
 *           example: hub-1
 *         description: Hub ID where parking is requested
 *       - in: query
 *         name: slotId
 *         schema:
 *           type: string
 *           example: parking-1
 *         description: Specific parking slot ID (optional)
 *       - in: query
 *         name: startTime
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *           example: "2026-11-03T09:00:00+07:00"
 *         description: Start time of parking window (ISO 8601 with +07:00 offset)
 *       - in: query
 *         name: endTime
 *         required: true
 *         schema:
 *           type: string
 *           format: date-time
 *           example: "2026-11-03T11:00:00+07:00"
 *         description: End time of parking window (ISO 8601, 30m to 4h)
 *       - in: query
 *         name: excludeBookingCode
 *         schema:
 *           type: string
 *           example: PK-7K23XD
 *         description: Exclude existing booking code when checking for time change
 *     responses:
 *       200:
 *         description: Availability result (isAvailable true or false with alternatives)
 *       400:
 *         description: Invalid time window or parameters
 *       404:
 *         description: Hub or slot not found
 */
parkingRoutes.get('/availability', parkingController.checkAvailability);

/**
 * @openapi
 * /parking/reservations:
 *   post:
 *     summary: Create a private parking reservation (UI-08)
 *     tags: [Parking (UI-08 Private Parking & Reservation)]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - hubId
 *               - startTime
 *               - endTime
 *             properties:
 *               hubId:
 *                 type: string
 *                 example: hub-1
 *               slotId:
 *                 type: string
 *                 example: parking-1
 *               startTime:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-03T09:00:00+07:00"
 *               endTime:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-03T11:00:00+07:00"
 *     responses:
 *       201:
 *         description: Parking space successfully reserved
 *       400:
 *         description: Invalid input or window duration
 *       404:
 *         description: Hub or slot not found
 *       409:
 *         description: Slot already reserved / schedule conflict
 */
parkingRoutes.post('/reservations', parkingController.createReservation);

/**
 * @openapi
 * /parking/reservations/{bookingCode}:
 *   get:
 *     summary: Get reservation details, live status, and extension availability (UI-08)
 *     tags: [Parking (UI-08 Private Parking & Reservation)]
 *     parameters:
 *       - in: path
 *         name: bookingCode
 *         required: true
 *         schema:
 *           type: string
 *           example: PK-7K23XD
 *         description: The 8-character booking code (PK-XXXXXX)
 *     responses:
 *       200:
 *         description: Reservation details with dynamic status, countdowns, and available extension options
 *       404:
 *         description: Reservation not found
 */
parkingRoutes.get('/reservations/:bookingCode', parkingController.getReservationDetail);

/**
 * @openapi
 * /parking/reservations/{bookingCode}/check-in:
 *   post:
 *     summary: Check-in vehicle at the parking hub (UI-08)
 *     tags: [Parking (UI-08 Private Parking & Reservation)]
 *     parameters:
 *       - in: path
 *         name: bookingCode
 *         required: true
 *         schema:
 *           type: string
 *           example: PK-7K23XD
 *         description: The 8-character booking code
 *     responses:
 *       200:
 *         description: Vehicle checked in successfully, parking space marked as OCCUPIED
 *       400:
 *         description: Too early (outside 15-minute window), too late (grace expired), or already checked in
 *       404:
 *         description: Reservation not found
 */
parkingRoutes.post('/reservations/:bookingCode/check-in', parkingController.checkIn);

/**
 * @openapi
 * /parking/reservations/{bookingCode}/extend:
 *   post:
 *     summary: Extend parking duration (UI-08)
 *     tags: [Parking (UI-08 Private Parking & Reservation)]
 *     parameters:
 *       - in: path
 *         name: bookingCode
 *         required: true
 *         schema:
 *           type: string
 *           example: PK-7K23XD
 *         description: The 8-character booking code
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - extensionMinutes
 *             properties:
 *               extensionMinutes:
 *                 type: integer
 *                 enum: [30, 60, 120]
 *                 example: 30
 *     responses:
 *       200:
 *         description: Parking time extended successfully
 *       400:
 *         description: Invalid extension duration or reservation already completed/cancelled
 *       404:
 *         description: Reservation not found
 *       409:
 *         description: Extension conflicts with another upcoming reservation for the same slot
 */
parkingRoutes.post('/reservations/:bookingCode/extend', parkingController.extendReservation);

/**
 * @openapi
 * /parking/reservations/{bookingCode}/time:
 *   post:
 *     summary: Change scheduled reservation time window before check-in (UI-08)
 *     tags: [Parking (UI-08 Private Parking & Reservation)]
 *     parameters:
 *       - in: path
 *         name: bookingCode
 *         required: true
 *         schema:
 *           type: string
 *           example: PK-7K23XD
 *         description: The 8-character booking code
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - startTime
 *               - endTime
 *             properties:
 *               startTime:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-03T10:00:00+07:00"
 *               endTime:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-11-03T12:00:00+07:00"
 *     responses:
 *       200:
 *         description: Scheduled time changed successfully
 *       400:
 *         description: Invalid time window or vehicle already checked in
 *       404:
 *         description: Reservation not found
 *       409:
 *         description: Slot already booked during the newly requested window
 */
parkingRoutes.post('/reservations/:bookingCode/time', parkingController.changeReservationTime);

/**
 * @openapi
 * /parking/reservations/{bookingCode}/cancel:
 *   post:
 *     summary: Cancel a parking reservation (UI-08)
 *     tags: [Parking (UI-08 Private Parking & Reservation)]
 *     parameters:
 *       - in: path
 *         name: bookingCode
 *         required: true
 *         schema:
 *           type: string
 *           example: PK-7K23XD
 *         description: The 8-character booking code
 *     responses:
 *       200:
 *         description: Reservation cancelled successfully and space released
 *       400:
 *         description: Cannot cancel (already parked or already completed)
 *       404:
 *         description: Reservation not found
 */
parkingRoutes.post('/reservations/:bookingCode/cancel', parkingController.cancelReservation);

/**
 * @openapi
 * /parking/reservations/{bookingCode}/end:
 *   post:
 *     summary: End parking session and check out (UI-08)
 *     tags: [Parking (UI-08 Private Parking & Reservation)]
 *     parameters:
 *       - in: path
 *         name: bookingCode
 *         required: true
 *         schema:
 *           type: string
 *           example: PK-7K23XD
 *         description: The 8-character booking code
 *     responses:
 *       200:
 *         description: Parking session ended, slot marked AVAILABLE
 *       400:
 *         description: Vehicle not checked in or session already completed
 *       404:
 *         description: Reservation not found
 */
parkingRoutes.post('/reservations/:bookingCode/end', parkingController.endParking);

/**
 * @openapi
 * /parking/sweeper/run:
 *   post:
 *     summary: Run No-show Sweeper to clean up expired unconfirmed reservations (UI-08 / Ops)
 *     tags: [Parking (UI-08 Private Parking & Reservation)]
 *     responses:
 *       200:
 *         description: Sweeper executed, expired reservations marked EXPIRED, spaces restored to AVAILABLE
 */
parkingRoutes.post('/sweeper/run', parkingController.runSweeper);

/**
 * @openapi
 * /parking/slots/{slotId}/fault:
 *   post:
 *     summary: Report a hardware fault on a parking slot and automatically reallocate affected reservations (UI-08 / Ops)
 *     tags: [Parking (UI-08 Private Parking & Reservation)]
 *     parameters:
 *       - in: path
 *         name: slotId
 *         required: true
 *         schema:
 *           type: string
 *           example: parking-1
 *         description: Parking slot ID
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               reason:
 *                 type: string
 *                 example: Sensor malfunction / barrier defect
 *     responses:
 *       200:
 *         description: Bay set to MAINTENANCE, affected reservations reallocated to other slots or cancelled gracefully
 *       404:
 *         description: Parking slot not found
 */
parkingRoutes.post('/slots/:slotId/fault', parkingController.reportBayFault);

// Default list endpoint (compatibility)
parkingRoutes.get('/', (_req, res) => {
  const live = (globalThis as any).__EMH_STATE__;
  res.json({ success: true, data: live?.parkingSpaces ?? [] });
});

export default parkingRoutes;
