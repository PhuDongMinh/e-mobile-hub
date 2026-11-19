import { Router } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { requireRole, verifyToken } from '../../core/auth/auth.middleware.js';
import type { ParkingController } from './parking.controller.js';

export function createParkingRoutes(parkingController: ParkingController): Router {
  const parkingRoutes = Router();

  /**
   * @openapi
   * tags:
   *   name: Parking (UI-08 Private Parking & Reservation)
   *   description: Private vehicle parking availability checking, slot reservation, and lifecycle management (UI-08)
   */

  /**
   * @openapi
   * /parking:
   *   get:
   *     summary: List parking spaces from PostgreSQL (optionally filtered by hubId)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     parameters:
   *       - in: query
   *         name: hubId
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: List of parking spaces
   */
  parkingRoutes.get('/', parkingController.listAllSpaces);

  parkingRoutes.use(verifyToken);

  /**
   * @openapi
   * /parking/slots:
   *   get:
   *     summary: List bookable parking slots at a Hub (excludes EV charger bays by default) (UI-08)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: query
   *         name: hubId
   *         required: true
   *         schema:
   *           type: string
   *           example: hub-1
   *       - in: query
   *         name: includeCharging
   *         schema:
   *           type: boolean
   *           default: false
   *         description: Set true only to inspect all spaces including charger-mounted bays
   *     responses:
   *       200:
   *         description: List of selectable parking spaces for the dropdown
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Hub not found
   */
  parkingRoutes.get('/slots', parkingController.listSlots);

  /**
   * @openapi
   * /parking/prepare-charging:
   *   get:
   *     summary: Validate & resolve a charger-equipped bay when ticking Need Charging on Parking UI (UI-08 -> UI-09 Handoff)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: query
   *         name: hubId
   *         required: true
   *         schema:
   *           type: string
   *           example: hub-1
   *       - in: query
   *         name: slotId
   *         schema:
   *           type: string
   *           example: parking-1
   *         description: Selected parking bay; auto-reassigned to an available charging bay if it has no charger
   *       - in: query
   *         name: startTime
   *         required: true
   *         schema:
   *           type: string
   *           format: date-time
   *           example: "2026-11-18T09:00:00+07:00"
   *       - in: query
   *         name: endTime
   *         required: true
   *         schema:
   *           type: string
   *           format: date-time
   *           example: "2026-11-18T11:00:00+07:00"
   *     responses:
   *       200:
   *         description: Resolved charging-equipped parking space & charger (no DB write yet)
   *       400:
   *         description: Invalid time window or slot mismatch
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Hub or slot not found
   */
  parkingRoutes.get('/prepare-charging', parkingController.prepareCharging);

  /**
   * @openapi
   * /parking/availability:
   *   get:
   *     summary: Check parking space availability for a time window (supports needCharging=true handoff check) (UI-08)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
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
   *         name: needCharging
   *         schema:
   *           type: boolean
   *           default: false
   *         description: If true, delegates to charger-equipped bay resolution
   *       - in: query
   *         name: startTime
   *         required: true
   *         schema:
   *           type: string
   *           format: date-time
   *           example: "2026-11-18T09:00:00+07:00"
   *         description: Start time of parking window (ISO 8601 in the future with +07:00 offset)
   *       - in: query
   *         name: endTime
   *         required: true
   *         schema:
   *           type: string
   *           format: date-time
   *           example: "2026-11-18T11:00:00+07:00"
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
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Hub or slot not found
   */
  parkingRoutes.get('/availability', parkingController.checkAvailability);

  /**
   * @openapi
   * /parking/reservations:
   *   get:
   *     summary: List student parking reservations (excludes hidden CHARGING_BUNDLE by default) (UI-08)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: query
   *         name: hubId
   *         schema:
   *           type: string
   *       - in: query
   *         name: status
   *         schema:
   *           type: string
   *           enum: [CONFIRMED, CHECKED_IN, COMPLETED, CANCELLED, EXPIRED]
   *       - in: query
   *         name: includeBundled
   *         schema:
   *           type: boolean
   *           default: false
   *         description: Operators may pass true to include CHARGING_BUNDLE companion reservations
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           minimum: 1
   *         description: Optional page number (opt-in paginated response `{ items, pagination }`)
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           minimum: 1
   *           maximum: 200
   *         description: Optional page size (default 50, max 200)
   *     responses:
   *       200:
   *         description: List of parking reservations
   *       401:
   *         description: Unauthorized
   */
  parkingRoutes.get('/reservations', parkingController.listReservations);

  /**
   * @openapi
   * /parking/reservations:
   *   post:
   *     summary: Create a private parking reservation (UI-08)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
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
   *               vehicleCategory:
   *                 type: string
   *                 enum: [E_BIKE, E_MOPED, E_MOTORCYCLE]
   *                 example: E_MOTORCYCLE
   *               startTime:
   *                 type: string
   *                 format: date-time
   *                 example: "2026-11-17T09:00:00+07:00"
   *               endTime:
   *                 type: string
   *                 format: date-time
   *                 example: "2026-11-17T11:00:00+07:00"
   *     responses:
   *       201:
   *         description: Parking space successfully reserved
   *       400:
   *         description: Invalid input or window duration
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: User blocked due to repeated no-shows
   *       404:
   *         description: Hub or slot not found
   *       409:
   *         description: Slot already reserved / schedule conflict / advance quota reached
   */
  parkingRoutes.post('/reservations', parkingController.createReservation);

  /**
   * @openapi
   * /parking/reservations/{bookingCode}:
   *   get:
   *     summary: Get reservation details, live status, and extension availability (UI-08)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: bookingCode
   *         required: true
   *         schema:
   *           type: string
   *           example: PK-SEED01
   *         description: The booking code (PK-XXXXXX) or reservation ID
   *     responses:
   *       200:
   *         description: Reservation details with dynamic status, check-in/check-out timestamps, and capabilities
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden (not reservation owner)
   *       404:
   *         description: Reservation not found
   */
  parkingRoutes.get('/reservations/:bookingCode', parkingController.getReservationDetail);

  /**
   * @openapi
   * /parking/reservations/{bookingCode}/extend-options:
   *   get:
   *     summary: Check valid extension options (+30m, +1h) for a reservation (UI-08)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: bookingCode
   *         required: true
   *         schema:
   *           type: string
   *           example: PK-SEED01
   *     responses:
   *       200:
   *         description: List of extension options and conflict availability
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Reservation not found
   */
  parkingRoutes.get('/reservations/:bookingCode/extend-options', parkingController.getExtendOptions);

  /**
   * @openapi
   * /parking/reservations/{bookingCode}/check-in:
   *   post:
   *     summary: Check in to a reserved parking slot and create auxiliary ParkingSession (UI-08)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: bookingCode
   *         required: true
   *         schema:
   *           type: string
   *           example: PK-SEED01
   *     responses:
   *       200:
   *         description: Vehicle checked in, ParkingSession created (PARKED), space marked OCCUPIED
   *       400:
   *         description: Outside check-in window, grace expired, or already checked in
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Reservation not found
   */
  parkingRoutes.post('/reservations/:bookingCode/check-in', parkingController.checkIn);

  /**
   * @openapi
   * /parking/reservations/{bookingCode}/extend:
   *   post:
   *     summary: Extend parking reservation duration (UI-08)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: bookingCode
   *         required: true
   *         schema:
   *           type: string
   *           example: PK-SEED01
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
   *                 example: 30
   *                 description: Minutes to extend (up to 120)
   *     responses:
   *       200:
   *         description: Reservation extended successfully
   *       400:
   *         description: Invalid extension duration or reservation completed/cancelled
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Reservation not found
   *       409:
   *         description: Extension conflicts with another upcoming reservation
   */
  parkingRoutes.post('/reservations/:bookingCode/extend', parkingController.extendReservation);

  /**
   * @openapi
   * /parking/reservations/{bookingCode}/time:
   *   post:
   *     summary: Change scheduled reservation time window before check-in (UI-08)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: bookingCode
   *         required: true
   *         schema:
   *           type: string
   *           example: PK-SEED01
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
   *                 example: "2026-11-17T10:00:00+07:00"
   *               endTime:
   *                 type: string
   *                 format: date-time
   *                 example: "2026-11-17T12:00:00+07:00"
   *               chargingStartTime:
   *                 type: string
   *                 format: date-time
   *                 description: Required whenever active charging is attached to this parking reservation
   *               chargingEndTime:
   *                 type: string
   *                 format: date-time
   *                 description: Required whenever active charging is attached to this parking reservation
   *               chargerId:
   *                 type: string
   *                 example: charging-2
   *     responses:
   *       200:
   *         description: Scheduled time changed successfully
   *       400:
   *         description: Invalid time window, managed by charging bundle, already parked, or charging reconfirmation required
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Reservation not found
   *       409:
   *         description: Slot already booked during the requested window
   */
  parkingRoutes.post('/reservations/:bookingCode/time', parkingController.changeReservationTime);

  /**
   * @openapi
   * /parking/reservations/{bookingCode}/cancel:
   *   post:
   *     summary: Cancel a parking reservation and auto-cancel any pending charging hold (UI-08)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: bookingCode
   *         required: true
   *         schema:
   *           type: string
   *           example: PK-SEED01
   *     responses:
   *       200:
   *         description: Reservation cancelled and parking space released
   *       400:
   *         description: Cannot cancel (already parked or completed)
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Reservation not found
   *       409:
   *         description: Linked charging session is currently active
   */
  parkingRoutes.post('/reservations/:bookingCode/cancel', parkingController.cancelReservation);

  /**
   * @openapi
   * /parking/reservations/{bookingCode}/end:
   *   post:
   *     summary: End parking session (early or on-time), mark COMPLETED, and immediately release slot (UI-08)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: bookingCode
   *         required: true
   *         schema:
   *           type: string
   *           example: PK-SEED01
   *     responses:
   *       200:
   *         description: Parking session completed and space freed immediately
   *       400:
   *         description: Vehicle not checked in or session already completed
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Reservation not found
   *       409:
   *         description: Linked charging session is actively CHARGING (stop charging first)
   */
  parkingRoutes.post('/reservations/:bookingCode/end', parkingController.endParking);

  /**
   * @openapi
   * /parking/sweeper/run:
   *   post:
   *     summary: Run No-show Sweeper to clean up expired reservations (UI-08 / Ops)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
   *     responses:
   *       200:
   *         description: Sweeper executed, expired reservations marked EXPIRED, spaces restored
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden (HUB_OPERATOR or SYSTEM_OPERATOR role required)
   */
  parkingRoutes.post(
    '/sweeper/run',
    requireRole([Role.HUB_OPERATOR, Role.SYSTEM_OPERATOR]),
    parkingController.runSweeper
  );

  /**
   * @openapi
   * /parking/slots/{slotId}/fault:
   *   post:
   *     summary: Report a hardware fault on a parking slot and reallocate affected reservations (UI-08 / Ops)
   *     tags: [Parking (UI-08 Private Parking & Reservation)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: slotId
   *         required: true
   *         schema:
   *           type: string
   *           example: parking-1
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
   *         description: Slot set to MAINTENANCE, affected reservations reallocated or cancelled
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden (HUB_OPERATOR or SYSTEM_OPERATOR role required)
   *       404:
   *         description: Parking slot not found
   */
  parkingRoutes.post(
    '/slots/:slotId/fault',
    requireRole([Role.HUB_OPERATOR, Role.SYSTEM_OPERATOR]),
    parkingController.reportBayFault
  );

  return parkingRoutes;
}
