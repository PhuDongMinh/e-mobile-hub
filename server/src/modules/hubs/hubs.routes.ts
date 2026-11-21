import { Role } from '@e-mobile-hub/shared/domain/enum';
import { Router } from 'express';
import { requireRole, verifyToken } from '../../core/auth/auth.middleware.js';
import type { HubsController } from './hubs.controller.js';

export function createHubsRoutes(hubsController: HubsController): Router {
  const hubsRoutes = Router();

  /**
   * @openapi
   * tags:
   *   name: Hubs
   *   description: Active hub directory, vehicle vs parking/charging availability queries (UI-03) and Hub Resource Management (UI-12)
   */

  /**
   * @openapi
   * /hubs:
   *   get:
   *     summary: List all active hubs
   *     tags: [Hubs]
   *     responses:
   *       200:
   *         description: List of active hubs
   */
  hubsRoutes.get('/', hubsController.listActiveHubs);

  /**
   * @openapi
   * /hubs/search/vehicle:
   *   get:
   *     summary: Get active hubs with real-time shared vehicle counts at current time (UI-03 vehicle mode)
   *     tags: [Hubs]
   *     parameters:
   *       - in: query
   *         name: search
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Active hubs with coordinates and real-time vehicle availability
   *       400:
   *         description: Time window parameters are not allowed for vehicle mode
   */
  hubsRoutes.get('/search/vehicle', hubsController.searchVehicleHubs);

  /**
   * @openapi
   * /hubs/search/parking-charging:
   *   get:
   *     summary: Get active hubs with parking & charging availability for a time window (UI-03 park/charge mode)
   *     tags: [Hubs]
   *     parameters:
   *       - in: query
   *         name: service
   *         schema:
   *           type: string
   *           enum: [park, charge]
   *       - in: query
   *         name: startTime
   *         schema:
   *           type: string
   *           format: date-time
   *       - in: query
   *         name: endTime
   *         schema:
   *           type: string
   *           format: date-time
   *       - in: query
   *         name: search
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Active hubs with coordinates, parking (with/without charger) & charger availability
   *       400:
   *         description: Invalid service mode or time range
   */
  hubsRoutes.get('/search/parking-charging', hubsController.searchParkingChargingHubs);

  /**
   * @openapi
   * /hubs/{hubId}/vehicles:
   *   get:
   *     summary: Get single hub summary & available shared vehicles sorted by SoC (UI-03 vehicle detail)
   *     tags: [Hubs]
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
   *     responses:
   *       200:
   *         description: Hub info and available vehicles
   *       404:
   *         description: Hub not found
   */
  hubsRoutes.get('/:hubId/vehicles', hubsController.getHubVehiclesDetail);
  hubsRoutes.get('/:hubId/vehicle', hubsController.getHubVehiclesDetail);

  /**
   * @openapi
   * /hubs/{hubId}/parking-charging:
   *   get:
   *     summary: Get parking spaces (withCharger vs withoutCharger) & chargers for a hub in a time window (UI-03 park/charge detail)
   *     tags: [Hubs]
   *     parameters:
   *       - in: path
   *         name: hubId
   *         required: true
   *         schema:
   *           type: string
   *           example: hub-1
   *       - in: query
   *         name: startTime
   *         schema:
   *           type: string
   *           format: date-time
   *       - in: query
   *         name: endTime
   *         schema:
   *           type: string
   *           format: date-time
   *     responses:
   *       200:
   *         description: Parking spaces and chargers with availability in the requested window
   *       404:
   *         description: Hub not found
   */
  hubsRoutes.get('/:hubId/parking-charging', hubsController.getHubParkingChargingDetail);

  // UI-12 Hub Operator & System Operator resource management
  hubsRoutes.get(
    '/:hubId/resources',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    hubsController.getHubResources
  );
  hubsRoutes.patch(
    '/:hubId/resources/vehicles/:vehicleId',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    hubsController.updateHubVehicle
  );
  hubsRoutes.patch(
    '/:hubId/resources/parking-spaces/:spaceId',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    hubsController.updateHubParkingSpace
  );
  hubsRoutes.patch(
    '/:hubId/resources/charging-points/:pointId',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    hubsController.updateHubChargingPoint
  );
  // ADDED: UI-12 Create Hub, Update Hub, and Add Charging Point at Hub
  hubsRoutes.post(
    '/',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR]),
    hubsController.createHub
  );
  hubsRoutes.patch(
    '/:hubId',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR]),
    hubsController.updateHub
  );
  hubsRoutes.post(
    '/:hubId/resources/charging-points',
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR, Role.HUB_OPERATOR]),
    hubsController.createHubChargingPoint
  );

  return hubsRoutes;
}
