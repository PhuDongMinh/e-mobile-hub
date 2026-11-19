import { NextFunction, Request, Response } from 'express';
import { ConfirmReturnRequestDto } from './trip.dto.js';
import type { TripsService } from './trips.service.js';

export class TripsController {
  constructor(private readonly tripsService: TripsService) {}

  getActiveTrip = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const target = req.user ?? String(req.query.userId || '');
      const trip = await this.tripsService.getActiveTrip(target);
      res.status(200).json({
        status: 'success',
        success: true,
        data: trip,
      });
    } catch (error) {
      next(error);
    }
  };

  listTrips = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req.query.userId || req.user?.id) as string | undefined;
      const status = req.query.status as string | undefined;
      const trips = await this.tripsService.listTrips(req.user, userId, status);
      res.status(200).json({
        status: 'success',
        success: true,
        data: trips,
      });
    } catch (error) {
      next(error);
    }
  };

  getTripById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tripId = String(req.params.tripId);
      const trip = await this.tripsService.getTripById(tripId, req.user);
      res.status(200).json({
        status: 'success',
        success: true,
        data: trip,
      });
    } catch (error) {
      next(error);
    }
  };

  checkReturnConditions = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const tripId = String(req.params.tripId);
      const hubId = (req.query.hubId || req.body?.hubId) as string | undefined;
      const checks = await this.tripsService.checkReturnConditions(tripId, hubId, req.user);
      res.status(200).json({
        status: 'success',
        success: true,
        data: checks,
      });
    } catch (error) {
      next(error);
    }
  };

  confirmReturn = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tripId = String(req.params.tripId);
      const body: ConfirmReturnRequestDto = req.body ?? {};
      const summary = await this.tripsService.confirmReturn(tripId, body, req.user);
      res.status(200).json({
        status: 'success',
        success: true,
        message: 'Vehicle returned successfully.',
        data: summary,
      });
    } catch (error) {
      next(error);
    }
  };

  notifyHubFull = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tripId = String(req.params.tripId);
      const hubId = String(req.body?.hubId || req.query.hubId || '');
      const result = await this.tripsService.notifyHubFull(tripId, hubId, req.user);
      res.status(200).json({
        status: 'success',
        success: true,
        message: result.message,
      });
    } catch (error) {
      next(error);
    }
  };
}
