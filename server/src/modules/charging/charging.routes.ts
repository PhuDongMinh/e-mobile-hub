import { Router } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { requireRole, verifyToken } from '../../core/auth/auth.middleware.js';
import type { ChargingPolicyController } from './charging-policy.controller.js';
import type { ChargingController } from './charging.controller.js';

export function createChargingRoutes(
  chargingPolicyController: ChargingPolicyController,
  chargingController: ChargingController
): Router {
  const chargingRoutes = Router();

  // ---------------------------------------------------------------------------
  // UI-14: Smart Charging Policies (System Operator)
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * tags:
   *   - name: Charging Policies (UI-14 Smart Charging)
   *     description: Manage network-wide smart charging priority and concurrency policies (UI-14)
   *   - name: Charging (UI-09 Private Vehicle Charging)
   *     description: Private vehicle charging preview, port hold reservation, and auxiliary ChargingSession lifecycle (UI-09)
   *   - name: Charging Fleet (Hub Vehicle Queue)
   *     description: Hub vehicle charging queue prioritized by SmartChargingPolicy (UI-14)
   */

  chargingRoutes.use('/policies', verifyToken, requireRole([Role.SYSTEM_OPERATOR]));

  /**
   * @openapi
   * /charging/policies:
   *   get:
   *     summary: List all smart charging policies (UI-14)
   *     tags: [Charging Policies (UI-14 Smart Charging)]
   *     security:
   *       - bearerAuth: []
   *     responses:
   *       200:
   *         description: List of charging policies
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden (SYSTEM_OPERATOR role required)
   */
  chargingRoutes.get('/policies', chargingPolicyController.listPolicies);

  /**
   * @openapi
   * /charging/policies:
   *   post:
   *     summary: Create a new smart charging policy (UI-14)
   *     tags: [Charging Policies (UI-14 Smart Charging)]
   *     security:
   *       - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required:
   *               - name
   *               - startTime
   *               - endTime
   *               - days
   *               - priority
   *               - minimumVehicleBatteryPercent
   *               - maximumConcurrentSessions
   *             properties:
   *               name:
   *                 type: string
   *                 example: Morning peak priority
   *               startTime:
   *                 type: string
   *                 example: "07:00"
   *               endTime:
   *                 type: string
   *                 example: "10:00"
   *               days:
   *                 type: array
   *                 items:
   *                   type: string
   *                 example: ["Mon", "Tue", "Wed", "Thu", "Fri"]
   *               priority:
   *                 type: string
   *                 enum: [fifo, battery_first, departure_first]
   *                 example: battery_first
   *               minimumVehicleBatteryPercent:
   *                 type: integer
   *                 example: 25
   *               maximumConcurrentSessions:
   *                 type: integer
   *                 example: 10
   *     responses:
   *       201:
   *         description: Policy created
   *       400:
   *         description: Invalid policy data
   */
  chargingRoutes.post('/policies', chargingPolicyController.createPolicy);

  /**
   * @openapi
   * /charging/policies/{policyId}:
   *   get:
   *     summary: Get smart charging policy details (UI-14)
   *     tags: [Charging Policies (UI-14 Smart Charging)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: policyId
   *         required: true
   *         schema:
   *           type: string
   *           example: POL-001
   *     responses:
   *       200:
   *         description: Policy details
   *       404:
   *         description: Policy not found
   */
  chargingRoutes.get('/policies/:policyId', chargingPolicyController.getPolicy);

  /**
   * @openapi
   * /charging/policies/{policyId}:
   *   patch:
   *     summary: Update a smart charging policy (UI-14)
   *     tags: [Charging Policies (UI-14 Smart Charging)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: policyId
   *         required: true
   *         schema:
   *           type: string
   *           example: POL-004
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               name:
   *                 type: string
   *               startTime:
   *                 type: string
   *                 example: "16:30"
   *               endTime:
   *                 type: string
   *                 example: "20:30"
   *               days:
   *                 type: array
   *                 items:
   *                   type: string
   *               priority:
   *                 type: string
   *                 enum: [fifo, battery_first, departure_first]
   *               minimumVehicleBatteryPercent:
   *                 type: integer
   *               maximumConcurrentSessions:
   *                 type: integer
   *     responses:
   *       200:
   *         description: Policy updated
   *       400:
   *         description: Invalid input
   *       404:
   *         description: Policy not found
   */
  chargingRoutes.patch('/policies/:policyId', chargingPolicyController.updatePolicy);

  /**
   * @openapi
   * /charging/policies/{policyId}/activate:
   *   post:
   *     summary: Activate a smart charging policy and deactivate others (UI-14)
   *     tags: [Charging Policies (UI-14 Smart Charging)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: policyId
   *         required: true
   *         schema:
   *           type: string
   *           example: POL-004
   *     responses:
   *       200:
   *         description: Policy activated
   *       404:
   *         description: Policy not found
   */
  chargingRoutes.post('/policies/:policyId/activate', chargingPolicyController.activatePolicy);

  /**
   * @openapi
   * /charging/policies/{policyId}/deactivate:
   *   post:
   *     summary: Deactivate a policy (falls back to POL-001 if none remain active) (UI-14)
   *     tags: [Charging Policies (UI-14 Smart Charging)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: policyId
   *         required: true
   *         schema:
   *           type: string
   *           example: POL-004
   *     responses:
   *       200:
   *         description: Policy deactivated
   *       404:
   *         description: Policy not found
   */
  chargingRoutes.post('/policies/:policyId/deactivate', chargingPolicyController.deactivatePolicy);

  // ---------------------------------------------------------------------------
  // UI-09: Private Vehicle Charging (MY_EV time-window availability & lifecycle)
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /charging/availability:
   *   get:
   *     summary: Check charger & bay availability for a time window (UI-09 MY_EV)
   *     tags: [Charging (UI-09 Private Vehicle Charging)]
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
   *       - in: query
   *         name: chargerId
   *         schema:
   *           type: string
   *           example: charging-1
   *       - in: query
   *         name: bookingCode
   *         schema:
   *           type: string
   *         description: Optional existing DIRECT_PARKING bookingCode on a charger-equipped bay
   *       - in: query
   *         name: excludeBookingCode
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Charger availability result and alternatives
   *       400:
   *         description: Invalid window, hub mismatch, or plain bay has no charger
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Hub, charger, or bookingCode not found
   */
  chargingRoutes.get('/availability', verifyToken, chargingController.checkAvailability);

  /**
   * @openapi
   * /charging/requests:
   *   post:
   *     summary: Create a private EV charging reservation bundled atomically with ParkingReservation (UI-09)
   *     tags: [Charging (UI-09 Private Vehicle Charging)]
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
   *               startTime:
   *                 type: string
   *                 format: date-time
   *                 example: "2026-11-18T09:00:00+07:00"
   *               endTime:
   *                 type: string
   *                 format: date-time
   *                 example: "2026-11-18T11:00:00+07:00"
   *               fromParkingFlow:
   *                 type: boolean
   *                 default: false
   *                 description: Set true when transitioning from Parking -> Need Charging -> Charging (DIRECT_PARKING)
   *               parkingStartTime:
   *                 type: string
   *                 format: date-time
   *                 description: Optional outer parking startTime in Use Case B (defaults to startTime)
   *               parkingEndTime:
   *                 type: string
   *                 format: date-time
   *                 description: Optional outer parking endTime in Use Case B (defaults to endTime)
   *               slotId:
   *                 type: string
   *                 example: parking-cp-1
   *               chargerId:
   *                 type: string
   *                 example: charging-1
   *               bookingCode:
   *                 type: string
   *                 description: Optional existing DIRECT_PARKING bookingCode (must belong to a charger bay)
   *               vehicleCategory:
   *                 type: string
   *                 enum: [E_BIKE, E_MOPED, E_MOTORCYCLE]
   *                 example: E_MOTORCYCLE
   *               vehicleLabel:
   *                 type: string
   *                 example: "Your EV · space P-E01"
   *               timezoneOffset:
   *                 type: string
   *                 example: "+07:00"
   *     responses:
   *       201:
   *         description: Confirmed ChargingReservation & paired ParkingReservation created atomically
   *       400:
   *         description: Invalid window, charging outside parking window, or space has no charger
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden or user blocked due to no-shows
   *       404:
   *         description: Hub, charger, slot, or bookingCode not found
   *       409:
   *         description: Schedule conflict or all charging bays occupied
   */
  chargingRoutes.post('/requests', verifyToken, chargingController.createRequest);

  /**
   * @openapi
   * /charging/sessions:
   *   get:
   *     summary: List charging reservations/sessions (students see their own) (UI-09)
   *     tags: [Charging (UI-09 Private Vehicle Charging)]
   *     security:
   *       - bearerAuth: []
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
   *           enum: [PENDING, CONFIRMED, CHARGING, COMPLETED, CANCELLED, EXPIRED]
   *     responses:
   *       200:
   *         description: List of charging sessions
   *       401:
   *         description: Unauthorized
   */
  chargingRoutes.get('/sessions', verifyToken, chargingController.listSessions);

  /**
   * @openapi
   * /charging/sessions/{id}:
   *   get:
   *     summary: Get charging session detail with schedule and paired parking info (UI-09)
   *     tags: [Charging (UI-09 Private Vehicle Charging)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           example: CHG-SEED01
   *         description: Charging booking code (CHG-XXXX), reservation ID, or session ID
   *     responses:
   *       200:
   *         description: Charging session details and schedule
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Charging session not found
   */
  chargingRoutes.get('/sessions/:id', verifyToken, chargingController.getSessionDetail);

  /**
   * @openapi
   * /charging/sessions/{id}/plug-in:
   *   post:
   *     summary: Plug in vehicle, start ChargingSession (CHARGING), and auto check-in companion Parking if needed (UI-09)
   *     tags: [Charging (UI-09 Private Vehicle Charging)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           example: CHG-4011
   *     responses:
   *       200:
   *         description: Plug-in confirmed. ChargingPoint -> CHARGING, ParkingSpace -> OCCUPIED.
   *       400:
   *         description: Arrival hold expired or before scheduled startTime
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Charging session not found
   */
  chargingRoutes.post('/sessions/:id/plug-in', verifyToken, chargingController.plugIn);

  /**
   * @openapi
   * /charging/sessions/{id}/stop:
   *   post:
   *     summary: Stop charging session
   *     tags: [Charging (UI-09 Private Vehicle Charging)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           example: CHG-4011
   *     responses:
   *       200:
   *         description: Charging completed and energy calculated
   *       400:
   *         description: Session is not actively charging
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Charging session not found
   */
  chargingRoutes.post('/sessions/:id/stop', verifyToken, chargingController.stop);

  /**
   * @openapi
   * /charging/sessions/{id}/cancel:
   *   post:
   *     summary: Cancel a CONFIRMED charging reservation (cancels bundle if CHARGING_BUNDLE; keeps parking if DIRECT_PARKING) (UI-09)
   *     tags: [Charging (UI-09 Private Vehicle Charging)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           example: CHG-4011
   *     responses:
   *       200:
   *         description: Charging request cancelled
   *       400:
   *         description: Already charging or completed
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Charging session not found
   */
  chargingRoutes.post('/sessions/:id/cancel', verifyToken, chargingController.cancel);

  /**
   * @openapi
   * /charging/sessions/{id}/schedule:
   *   patch:
   *     summary: Reschedule a CONFIRMED MY_EV charging reservation before plug-in (UI-09)
   *     tags: [Charging (UI-09 Private Vehicle Charging)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           example: CHG-4011
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [startTime, endTime]
   *             properties:
   *               startTime:
   *                 type: string
   *                 format: date-time
   *               endTime:
   *                 type: string
   *                 format: date-time
   *               chargerId:
   *                 type: string
   *                 example: charging-2
   *     responses:
   *       200:
   *         description: Charging schedule updated (and synchronized across hub/bundle)
   *       400:
   *         description: Invalid status or window outside linked parking
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Session or charger not found
   *       409:
   *         description: Charging schedule conflict across hub
   */
  chargingRoutes.patch('/sessions/:id/schedule', verifyToken, chargingController.reschedule);

  // ---------------------------------------------------------------------------
  // HUB_VEHICLE Fleet Charging Queue (Hub Operator / System Operator + UI-14)
  // ---------------------------------------------------------------------------

  /**
   * @openapi
   * /charging/fleet-requests:
   *   post:
   *     summary: Enqueue a hub fleet vehicle into the smart charging queue
   *     tags: [Charging Fleet (Hub Vehicle Queue)]
   *     security:
   *       - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [vehicleId]
   *             properties:
   *               vehicleId:
   *                 type: string
   *                 example: vehicle-5
   *               hubId:
   *                 type: string
   *                 example: hub-1
   *               batterySoc:
   *                 type: number
   *                 example: 24
   *               targetBattery:
   *                 type: number
   *                 example: 80
   *               force:
   *                 type: boolean
   *                 example: false
   *     responses:
   *       201:
   *         description: Fleet charging request queued
   *       400:
   *         description: Battery SoC not eligible or invalid request
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden (HUB_OPERATOR / SYSTEM_OPERATOR only, hub-scoped)
   *       404:
   *         description: Vehicle or hub not found
   *       409:
   *         description: Vehicle already has an active fleet charging request
   */
  chargingRoutes.post(
    '/fleet-requests',
    verifyToken,
    requireRole([Role.HUB_OPERATOR, Role.SYSTEM_OPERATOR]),
    chargingController.createFleetRequest
  );

  /**
   * @openapi
   * /charging/fleet-queue:
   *   get:
   *     summary: List hub fleet charging queue sorted by active SmartChargingPolicy (UI-14)
   *     tags: [Charging Fleet (Hub Vehicle Queue)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: query
   *         name: hubId
   *         required: false
   *         schema:
   *           type: string
   *           example: hub-1
   *         description: Optional for HUB_OPERATOR (defaults to assigned hub); required for SYSTEM_OPERATOR unless defaulting to first hub
   *     responses:
   *       200:
   *         description: Prioritized fleet charging queue and active policy snapshot
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Hub not found
   */
  chargingRoutes.get(
    '/fleet-queue',
    verifyToken,
    requireRole([Role.HUB_OPERATOR, Role.SYSTEM_OPERATOR]),
    chargingController.listFleetQueue
  );

  /**
   * @openapi
   * /charging/fleet-queue/{id}/plug-in:
   *   post:
   *     summary: Plug in a queued HUB_VEHICLE (enforces SmartChargingPolicy concurrency and FLEXIBLE/SHARED_ONLY bay)
   *     tags: [Charging Fleet (Hub Vehicle Queue)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           example: FLT-4021
   *     requestBody:
   *       required: false
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               chargerId:
   *                 type: string
   *                 example: charging-2
   *     responses:
   *       200:
   *         description: Fleet vehicle plugged in; Vehicle and ChargingPoint transitioned to CHARGING
   *       400:
   *         description: Invalid status
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Fleet request or charger not found
   *       409:
   *         description: Max concurrent sessions reached or charger/bay conflict
   */
  chargingRoutes.post(
    '/fleet-queue/:id/plug-in',
    verifyToken,
    requireRole([Role.HUB_OPERATOR, Role.SYSTEM_OPERATOR]),
    chargingController.plugInFleet
  );

  /**
   * @openapi
   * /charging/fleet-queue/{id}/stop:
   *   post:
   *     summary: Complete a HUB_VEHICLE charging session and update Vehicle availability
   *     tags: [Charging Fleet (Hub Vehicle Queue)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           example: FLT-4021
   *     requestBody:
   *       required: false
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               finalBattery:
   *                 type: number
   *                 example: 85
   *     responses:
   *       200:
   *         description: Fleet charging stopped, resources released, and Vehicle status updated
   *       400:
   *         description: Not charging or invalid finalBattery
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden
   *       404:
   *         description: Fleet session not found
   */
  chargingRoutes.post(
    '/fleet-queue/:id/stop',
    verifyToken,
    requireRole([Role.HUB_OPERATOR, Role.SYSTEM_OPERATOR]),
    chargingController.stopFleet
  );

  /**
   * @openapi
   * /charging/points/{chargerId}/fault:
   *   post:
   *     summary: Report a hardware fault on a ChargingPoint and reallocate affected paired bay bookings (Ops)
   *     tags: [Charging (UI-09 Private Vehicle Charging)]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: chargerId
   *         required: true
   *         schema:
   *           type: string
   *           example: charging-1
   *     requestBody:
   *       required: false
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               reason:
   *                 type: string
   *                 example: Contactor fault
   *     responses:
   *       200:
   *         description: Charger set to FAULTED, space MAINTENANCE, and affected reservations reallocated
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden (HUB_OPERATOR / SYSTEM_OPERATOR only)
   *       404:
   *         description: Charging point not found
   */
  chargingRoutes.post(
    '/points/:chargerId/fault',
    verifyToken,
    requireRole([Role.HUB_OPERATOR, Role.SYSTEM_OPERATOR]),
    chargingController.reportChargerFault
  );

  chargingRoutes.get('/', (_req, res) => {
    const live = (globalThis as any).__EMH_STATE__;
    res.json({ success: true, data: live?.chargingPoints ?? [] });
  });

  return chargingRoutes;
}
