import { Router } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { verifyToken, requireRole } from '../../core/auth/auth.middleware.js';
import { dispatchController } from './dispatch.controller.js';

export const dispatchRoutes = Router();

/**
 * @openapi
 * tags:
 *   name: Dispatch Orders (UI-13 Vehicle Redistribution)
 *   description: Create and manage vehicle dispatch/redistribution orders across hubs (UI-13)
 */

/**
 * @openapi
 * /dispatch-orders:
 *   get:
 *     summary: List dispatch orders, hub balances, and suggested redistribution pairs (UI-13)
 *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           example: PENDING,IN_TRANSIT
 *         description: Optional comma-separated filter by dispatch order status (PENDING, IN_TRANSIT, COMPLETED, CANCELLED)
 *       - in: query
 *         name: hubId
 *         schema:
 *           type: string
 *           example: hub-1
 *         description: Filter orders involving a specific hub (as origin or destination)
 *       - in: query
 *         name: fromHubId
 *         schema:
 *           type: string
 *       - in: query
 *         name: toHubId
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of dispatch orders, hub vehicle balances, and suggested pairs
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden role
 */
dispatchRoutes.get(
  '/',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
  dispatchController.listDispatchOrders
);

/**
 * @openapi
 * /dispatch-orders:
 *   post:
 *     summary: Create a new vehicle dispatch order (UI-13 Section 3.1)
 *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [fromHubId, toHubId, vehicleIds]
 *             properties:
 *               fromHubId:
 *                 type: string
 *                 example: hub-1
 *               toHubId:
 *                 type: string
 *                 example: hub-3
 *               assignedTo:
 *                 type: string
 *                 nullable: true
 *                 example: user-maintenance-1
 *               scheduledDeparture:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-10-29T10:00:00Z"
 *               vehicleIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example: ["vehicle-1", "vehicle-5"]
 *               notes:
 *                 type: string
 *                 example: "Chuyển gấp bù xe cho Ga Metro ĐHQG"
 *     responses:
 *       201:
 *         description: Dispatch order created successfully
 *       400:
 *         description: Invalid hubs, same origin/destination, or vehicle unavailable
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Requires SYSTEM_OPERATOR role
 *       404:
 *         description: Hub or assignee not found
 */
dispatchRoutes.post(
  '/',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR]),
  dispatchController.createDispatchOrder
);

/**
 * @openapi
 * /dispatch-orders/{orderId}:
 *   get:
 *     summary: Get dispatch order details by ID or code (UI-13)
 *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *           example: DO-20261028-001
 *     responses:
 *       200:
 *         description: Dispatch order detail
 *       403:
 *         description: Forbidden hub scope
 *       404:
 *         description: Dispatch order not found
 */
dispatchRoutes.get(
  '/:orderId',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
  dispatchController.getDispatchOrderById
);

/**
 * @openapi
 * /dispatch-orders/{orderId}/accept:
 *   post:
 *     summary: Accept and start transporting a dispatch order -> IN_TRANSIT (UI-13)
 *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Order transitioned to IN_TRANSIT
 *       404:
 *         description: Order not found
 *       409:
 *         description: Invalid state transition
 */
dispatchRoutes.post(
  '/:orderId/accept',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
  dispatchController.acceptDispatchOrder
);

/**
 * @openapi
 * /dispatch-orders/{orderId}/complete:
 *   post:
 *     summary: Complete a dispatch order -> COMPLETED and move vehicles to destination hub (UI-13)
 *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Order completed and vehicles available at destination hub
 *       404:
 *         description: Order not found
 *       409:
 *         description: Invalid state transition
 */
dispatchRoutes.post(
  '/:orderId/complete',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
  dispatchController.completeDispatchOrder
);

/**
 * @openapi
 * /dispatch-orders/{orderId}/cancel:
 *   patch:
 *     summary: Cancel a dispatch order -> CANCELLED and restore vehicles to origin hub (UI-13)
 *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Order cancelled
 *       404:
 *         description: Order not found
 *       409:
 *         description: Order already completed or cancelled
 */
dispatchRoutes.patch(
  '/:orderId/cancel',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
  dispatchController.cancelDispatchOrder
);

/**
 * @openapi
 * /dispatch-orders/{orderId}/reject:
 *   post:
 *     summary: Reject a dispatch order -> CANCELLED (UI-13)
 *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Order rejected/cancelled
 */
dispatchRoutes.post(
  '/:orderId/reject',
  verifyToken,
  requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
  dispatchController.cancelDispatchOrder
);

export default dispatchRoutes;
