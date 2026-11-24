import { Router } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { verifyToken, requireRole } from '../../core/auth/auth.middleware.js';
import {
  DispatchController,
  dispatchController as defaultController,
} from './dispatch.controller.js';

export function createDispatchRoutes(
  controller: DispatchController = defaultController
): Router {
  const dispatchRoutes = Router();

  /**
   * @openapi
   * tags:
   *   name: Dispatch Orders (UI-13 Vehicle Redistribution)
   *   description: Create and manage vehicle dispatch/redistribution orders across hubs (UI-11 & UI-13 Load Balancing)
   */

  /**
   * @openapi
   * /dispatch-orders/balances:
   *   get:
   *     summary: Get live hub vehicle balances and suggested load-balancing pairs (UI-11 & UI-13)
   *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
   *     security:
   *       - bearerAuth: []
   *     responses:
   *       200:
   *         description: Live hubBalances and suggestedPairs
   */
  dispatchRoutes.get(
    '/balances',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.getHubBalances
  );

  /**
   * @openapi
   * /dispatch-orders:
   *   get:
   *     summary: List dispatch orders, hub balances, and suggested redistribution pairs (UI-13)
   *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
   *     security:
   *       - bearerAuth: []
   */
  dispatchRoutes.get(
    '/',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.listDispatchOrders
  );

  /**
   * @openapi
   * /dispatch-orders:
   *   post:
   *     summary: Create a new vehicle dispatch / load-balancing order by vehicleIds OR by (quantity/qty + vehicleType/kind) (UI-11 & UI-13)
   *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
   *     security:
   *       - bearerAuth: []
   */
  dispatchRoutes.post(
    '/',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR]),
    controller.createDispatchOrder
  );

  /**
   * @openapi
   * /dispatch-orders/{orderId}:
   *   get:
   *     summary: Get dispatch order details by ID or code (UI-13)
   *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
   *     security:
   *       - bearerAuth: []
   */
  dispatchRoutes.get(
    '/:orderId',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.getDispatchOrderById
  );

  /**
   * @openapi
   * /dispatch-orders/{orderId}/accept:
   *   post:
   *     summary: Accept and start transporting a dispatch order -> IN_TRANSIT (UI-13)
   *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
   *     security:
   *       - bearerAuth: []
   */
  dispatchRoutes.post(
    '/:orderId/accept',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.acceptDispatchOrder
  );

  dispatchRoutes.post(
    '/:orderId/dispatch',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.acceptDispatchOrder
  );

  /**
   * @openapi
   * /dispatch-orders/{orderId}/complete:
   *   post:
   *     summary: Complete a dispatch order (full or partial delivery) -> COMPLETED (UI-13)
   *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
   *     security:
   *       - bearerAuth: []
   */
  dispatchRoutes.post(
    '/:orderId/complete',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.completeDispatchOrder
  );

  /**
   * @openapi
   * /dispatch-orders/{orderId}/reject:
   *   post:
   *     summary: Reject a dispatch order by Hub Operator -> CANCELLED (UI-13)
   *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
   *     security:
   *       - bearerAuth: []
   */
  dispatchRoutes.post(
    '/:orderId/reject',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.rejectDispatchOrder
  );

  /**
   * @openapi
   * /dispatch-orders/{orderId}/cancel:
   *   patch:
   *     summary: Cancel a dispatch order -> CANCELLED (UI-13)
   *     tags: [Dispatch Orders (UI-13 Vehicle Redistribution)]
   *     security:
   *       - bearerAuth: []
   */
  dispatchRoutes.patch(
    '/:orderId/cancel',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.cancelDispatchOrder
  );

  dispatchRoutes.post(
    '/:orderId/cancel',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    controller.cancelDispatchOrder
  );

  return dispatchRoutes;
}

export const dispatchRoutes = createDispatchRoutes();
export default dispatchRoutes;
