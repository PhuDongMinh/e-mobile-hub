import { Request, Response, NextFunction } from 'express';
import { parkingService, ParkingService } from './parking.service.js';
import { CheckParkingAvailabilityQueryDto, CreateParkingReservationRequestDto } from './parking.dto.js';

export class ParkingController {
  constructor(private readonly service: ParkingService = parkingService) {}

  checkAvailability = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const slotId = req.query.slotId ? String(req.query.slotId).trim() : undefined;
      const excludeBookingCode = req.query.excludeBookingCode ? String(req.query.excludeBookingCode).trim() : undefined;

      const query: CheckParkingAvailabilityQueryDto = {
        hubId: String(req.query.hubId || '').trim(),
        startTime: String(req.query.startTime || '').trim(),
        endTime: String(req.query.endTime || '').trim(),
        slotId,
        excludeBookingCode,
      };

      const result = await this.service.checkAvailability(query);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  createReservation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = req.body || {};
      // Extract userId from authenticated token, request body, or default demo student
      const userId = (req as any).user?.id || body.userId || 'user-student-1';

      const dto: CreateParkingReservationRequestDto = {
        hubId: body.hubId,
        startTime: body.startTime,
        endTime: body.endTime,
        slotId: body.slotId ? String(body.slotId).trim() : undefined,
        vehicleCategory: body.vehicleCategory ?? undefined,
      };

      const result = await this.service.createReservation(dto, userId);
      res.status(201).json({
        success: true,
        message: 'Parking reserved successfully',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  getReservationDetail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const bookingCode = String(req.params.bookingCode || '').trim();
      const result = await this.service.getReservationDetail(bookingCode);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  checkIn = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const bookingCode = String(req.params.bookingCode || '').trim();
      const result = await this.service.checkIn(bookingCode);
      res.status(200).json({
        success: true,
        message: 'Check-in successful',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  extendReservation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const bookingCode = String(req.params.bookingCode || '').trim();
      const extensionMinutes = Number(req.body?.extensionMinutes);
      const result = await this.service.extendReservation(bookingCode, { extensionMinutes });
      res.status(200).json({
        success: true,
        message: result.message,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  changeReservationTime = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const bookingCode = String(req.params.bookingCode || '').trim();
      const { startTime, endTime } = req.body || {};
      const result = await this.service.changeReservationTime(bookingCode, { startTime, endTime });
      res.status(200).json({
        success: true,
        message: 'Reservation time updated successfully',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  cancelReservation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const bookingCode = String(req.params.bookingCode || '').trim();
      const result = await this.service.cancelReservation(bookingCode);
      res.status(200).json({
        success: true,
        message: result.message,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  endParking = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const bookingCode = String(req.params.bookingCode || '').trim();
      const result = await this.service.endParking(bookingCode);
      res.status(200).json({
        success: true,
        message: result.message,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  runSweeper = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.sweepExpiredReservations();
      res.status(200).json({
        success: true,
        message: `Sweeper executed successfully: ${result.sweptCount} expired reservations swept`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  reportBayFault = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const slotId = String(req.params.slotId || '').trim();
      const reason = req.body?.reason ? String(req.body.reason).trim() : undefined;
      const result = await this.service.handleBayFault(slotId, { reason });
      res.status(200).json({
        success: true,
        message: `Bay fault processed: Space ${result.slotNumber} set to MAINTENANCE, ${result.affectedReservationsCount} reservations handled`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };
}

export const parkingController = new ParkingController();
