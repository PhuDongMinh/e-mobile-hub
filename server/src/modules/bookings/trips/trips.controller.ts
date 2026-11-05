import { Request, Response, NextFunction } from 'express';
import { TripsService, tripsService as defaultTripsService } from './trips.service.js';
import { ConfirmReturnRequestDto } from './trip.dto.js';

export class TripsController {
  constructor(private readonly tripsService: TripsService = defaultTripsService) {}

  getActiveTrip = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req.user?.id || req.query.userId || req.headers['x-user-id'] || 'user-student-1') as string;
      const trip = await this.tripsService.getActiveTrip(userId);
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
      const trips = await this.tripsService.listTrips(userId, status);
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
      const tripId = req.params.tripId as string;
      const trip = await this.tripsService.getTripById(tripId);
      res.status(200).json({
        status: 'success',
        success: true,
        data: trip,
      });
    } catch (error) {
      next(error);
    }
  };

  getTripSummary = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tripId = req.params.tripId as string;
      const trip = await this.tripsService.getTripById(tripId);
      res.status(200).json({
        status: 'success',
        success: true,
        data: trip,
      });
    } catch (error) {
      next(error);
    }
  };

  checkReturnConditions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tripId = req.params.tripId as string;
      const hubId = (req.query.hubId || req.body?.hubId) as string | undefined;
      const checks = await this.tripsService.checkReturnConditions(tripId, hubId);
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
      const tripId = req.params.tripId as string;
      const body: ConfirmReturnRequestDto = req.body;
      const summary = await this.tripsService.confirmReturn(tripId, body);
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
      const tripId = req.params.tripId as string;
      const hubId = (req.body?.hubId || req.query.hubId) as string;
      const result = await this.tripsService.notifyHubFull(tripId, hubId);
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

export const tripsController = new TripsController();
export default tripsController;

