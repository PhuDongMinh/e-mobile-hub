import { NextFunction, Request, Response } from 'express';
import { PickupVehicleRequestDto, RelocateVehiclesRequestDto } from './vehicle.dto.js';
import type { VehicleService } from './vehicle.service.js';

export class VehicleController {
  constructor(private readonly vehicleService: VehicleService) {}

  listVehicles = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const vehicles = await this.vehicleService.listVehicles({
        hubId: req.query.hubId as string | undefined,
        status: req.query.status as string | undefined,
        category: req.query.category as string | undefined,
      });
      res.status(200).json({
        success: true,
        data: vehicles,
      });
    } catch (error) {
      next(error);
    }
  };

  getVehicleDetail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const vehicleId = String(req.params.vehicleId);
      const destinationHubId = req.query.destinationHubId as string | undefined;
      const vehicle = await this.vehicleService.getVehicleDetail(vehicleId, destinationHubId);
      res.status(200).json({
        success: true,
        data: vehicle,
      });
    } catch (error) {
      next(error);
    }
  };

  relocateVehicles = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const dto: RelocateVehiclesRequestDto = req.body ?? {};
      const result = await this.vehicleService.relocateVehicles(dto, req.user);
      res.status(200).json({
        success: true,
        status: 'success',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  reserveVehicle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.vehicleService.reserveVehicle(req.body ?? {}, req.user);
      res.status(201).json({
        success: true,
        status: 'success',
        message: 'Vehicle reserved successfully',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  listReservations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const page = req.query.page !== undefined ? Number(req.query.page) : undefined;
      const limit = req.query.limit !== undefined ? Number(req.query.limit) : undefined;
      const data = await this.vehicleService.listVehicleReservations(req.user, {
        userId: req.query.userId as string | undefined,
        status: req.query.status as string | undefined,
        ...(page !== undefined && Number.isFinite(page) ? { page } : {}),
        ...(limit !== undefined && Number.isFinite(limit) ? { limit } : {}),
      });
      res.status(200).json({
        success: true,
        status: 'success',
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  getReservationDetail = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const reservationId = String(req.params.reservationId);
      const data = await this.vehicleService.getVehicleReservationDetail(reservationId, req.user);
      res.status(200).json({
        success: true,
        status: 'success',
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  cancelReservation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const reservationId = String(req.params.reservationId);
      const data = await this.vehicleService.cancelVehicleReservation(reservationId, req.user);
      res.status(200).json({
        success: true,
        status: 'success',
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  pickupVehicle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const reservationId = (req.params.reservationId || req.body?.reservationId) as
        | string
        | undefined;
      const dto: PickupVehicleRequestDto = {
        reservationId,
        vehicleCode: String(req.body?.vehicleCode || req.body?.vehicleId || '').trim(),
        destinationHubId: req.body?.destinationHubId as string | undefined,
        userId: req.body?.userId as string | undefined,
      };
      const data = await this.vehicleService.pickupVehicle(dto, req.user);
      res.status(200).json({
        success: true,
        status: 'success',
        data,
      });
    } catch (error) {
      next(error);
    }
  };
}
