import { Request, Response, NextFunction } from 'express';
import { HubsService, hubsService as defaultHubsService } from './hubs.service.js';
import { GetHubResourcesQueryDto, SearchHubsRequestDto } from './hub.dto.js';

export class HubsController {
  constructor(private readonly hubsService: HubsService = defaultHubsService) {}

  /**
   * Handles both GET /api/v1/hubs and POST /api/v1/hubs
   * Merges query parameters and JSON body so FE can pass parameters via either query or body.
   */
  searchOrListHubs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const mergedInput: SearchHubsRequestDto = {
        ...(req.body && typeof req.body === 'object' ? req.body : {}),
        ...(req.query as Record<string, any>),
      };

      const result = await this.hubsService.searchHubs(mergedInput);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  getHubById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = req.params.hubId as string;
      const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
      const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;

      const hub = await this.hubsService.getHubById(hubId, lat, lng);
      res.status(200).json({
        success: true,
        data: hub,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * UI-12: GET /api/v1/hubs/:hubId/resources
   */
  getHubResources = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = req.params.hubId as string;
      const filters: GetHubResourcesQueryDto = {
        ...(req.query.vehicleStatus !== undefined ? { vehicleStatus: String(req.query.vehicleStatus) } : {}),
        ...(req.query.parkingStatus !== undefined ? { parkingStatus: String(req.query.parkingStatus) } : {}),
        ...(req.query.chargingStatus !== undefined ? { chargingStatus: String(req.query.chargingStatus) } : {}),
        ...(req.query.search !== undefined ? { search: String(req.query.search) } : {}),
      };

      const result = await this.hubsService.getHubResources(hubId, req.user, filters);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  /**
   * UI-12: PATCH /api/v1/hubs/:hubId/resources/vehicles/:vehicleId
   */
  updateHubVehicle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = req.params.hubId as string;
      const vehicleId = req.params.vehicleId as string;
      const updated = await this.hubsService.updateHubVehicle(
        hubId,
        vehicleId,
        req.body ?? {},
        req.user
      );

      res.status(200).json({
        success: true,
        status: 'success',
        message: 'Cập nhật thông tin xe tại Hub thành công',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * UI-12: PATCH /api/v1/hubs/:hubId/resources/parking-spaces/:spaceId
   */
  updateHubParkingSpace = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = req.params.hubId as string;
      const spaceId = req.params.spaceId as string;
      const updated = await this.hubsService.updateHubParkingSpace(
        hubId,
        spaceId,
        req.body ?? {},
        req.user
      );

      res.status(200).json({
        success: true,
        status: 'success',
        message: 'Cập nhật ô đỗ xe tại Hub thành công',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * UI-12: PATCH /api/v1/hubs/:hubId/resources/charging-points/:pointId
   */
  updateHubChargingPoint = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = req.params.hubId as string;
      const pointId = req.params.pointId as string;
      const updated = await this.hubsService.updateHubChargingPoint(
        hubId,
        pointId,
        req.body ?? {},
        req.user
      );

      res.status(200).json({
        success: true,
        status: 'success',
        message: 'Cập nhật trụ sạc tại Hub thành công',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  };

  getHubVehicles = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = req.params.hubId as string;
      const limit = req.query.limit !== undefined ? Number(req.query.limit) : undefined;

      const data = await this.hubsService.getHubVehicles(hubId, limit);
      res.status(200).json({
        success: true,
        data,
        vehicles: data.vehicles,
      });
    } catch (error) {
      next(error);
    }
  };

  getHubParking = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = req.params.hubId as string;
      const data = await this.hubsService.getHubParkingSlots(hubId);
      res.status(200).json({
        success: true,
        data,
        updatedAt: data.updatedAt,
        slots: data.slots,
      });
    } catch (error) {
      next(error);
    }
  };

  getHubCharging = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = req.params.hubId as string;
      const data = await this.hubsService.getHubChargingSlots(hubId);
      res.status(200).json({
        success: true,
        data,
        updatedAt: data.updatedAt,
        slots: data.slots,
      });
    } catch (error) {
      next(error);
    }
  };
}

export const hubsController = new HubsController();
export default hubsController;
