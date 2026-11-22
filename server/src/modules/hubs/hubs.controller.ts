import { NextFunction, Request, Response } from 'express';
import { GetHubResourcesQueryDto } from './hub.dto.js';
import type { HubsService } from './hubs.service.js';

export class HubsController {
  constructor(private readonly hubsService: HubsService) {}

  listActiveHubs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const search = req.query.search as string | undefined;
      const hubs = await this.hubsService.listActiveHubs(search);
      res.status(200).json({
        success: true,
        data: hubs,
      });
    } catch (error) {
      next(error);
    }
  };

  searchVehicleHubs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.hubsService.searchVehicleHubs({
        search: req.query.search as string | undefined,
        startTime: req.query.startTime as string | undefined,
        endTime: req.query.endTime as string | undefined,
      });
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  searchParkingChargingHubs = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const result = await this.hubsService.searchParkingChargingHubs({
        service: req.query.service as string | undefined,
        startTime: req.query.startTime as string | undefined,
        endTime: req.query.endTime as string | undefined,
        search: req.query.search as string | undefined,
      });
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  getHubVehiclesDetail = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const hubId = String(req.params.hubId);
      const limit = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
      const result = await this.hubsService.getHubVehiclesDetail(hubId, limit);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  getHubParkingChargingDetail = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const hubId = String(req.params.hubId);
      const result = await this.hubsService.getHubParkingChargingDetail(hubId, {
        startTime: req.query.startTime as string | undefined,
        endTime: req.query.endTime as string | undefined,
      });
      res.status(200).json({
        success: true,
        data: result,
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
      const hubId = String(req.params.hubId);
      const filters: GetHubResourcesQueryDto = {
        vehicleStatus: req.query.vehicleStatus as string | undefined,
        parkingStatus: req.query.parkingStatus as string | undefined,
        chargingStatus: req.query.chargingStatus as string | undefined,
        search: req.query.search as string | undefined,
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
      const hubId = String(req.params.hubId);
      const vehicleId = String(req.params.vehicleId);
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
  updateHubParkingSpace = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const hubId = String(req.params.hubId);
      const spaceId = String(req.params.spaceId);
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
  updateHubChargingPoint = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const hubId = String(req.params.hubId);
      const pointId = String(req.params.pointId);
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

  // ADDED: UI-12 POST /api/v1/hubs
  createHub = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const created = await this.hubsService.createHub(req.body ?? {});
      res.status(201).json({
        success: true,
        status: 'success',
        message: 'Tạo Hub mới thành công',
        data: created,
      });
    } catch (error) {
      next(error);
    }
  };

  // ADDED: UI-12 PATCH /api/v1/hubs/:hubId
  updateHub = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const hubId = String(req.params.hubId);
      const updated = await this.hubsService.updateHub(hubId, req.body ?? {});
      res.status(200).json({
        success: true,
        status: 'success',
        message: 'Cập nhật thông tin Hub thành công',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  };

  // ADDED: UI-12 POST /api/v1/hubs/:hubId/resources/charging-points
  createHubChargingPoint = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const hubId = String(req.params.hubId);
      const created = await this.hubsService.createHubChargingPoint(
        hubId,
        req.body ?? {},
        req.user
      );
      res.status(201).json({
        success: true,
        status: 'success',
        message: 'Thêm trụ sạc tại Hub thành công',
        data: created,
      });
    } catch (error) {
      next(error);
    }
  };
}
