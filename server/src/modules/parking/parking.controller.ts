import { NextFunction, Request, Response } from 'express';
import { AuthErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { UnauthorizedError } from '../../core/errors/app.error.js';
import { normalizePagination } from '../../core/utils/pagination.util.js';
import {
  CheckParkingAvailabilityQueryDto,
  CreateParkingReservationRequestDto,
  PrepareChargingQueryDto,
} from './parking.dto.js';
import type { ParkingService } from './parking.service.js';

export class ParkingController {
  constructor(private readonly service: ParkingService) {}

  listAllSpaces = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = req.query.hubId ? String(req.query.hubId).trim() : undefined;
      const result = await this.service.listAllSpaces(hubId || undefined);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  listSlots = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = String(req.query.hubId || '').trim();
      const includeCharging = req.query.includeCharging === 'true';
      const result = await this.service.listSlots(hubId, includeCharging);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  prepareCharging = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const slotId = req.query.slotId ? String(req.query.slotId).trim() : undefined;
      const query: PrepareChargingQueryDto = {
        hubId: String(req.query.hubId || '').trim(),
        startTime: String(req.query.startTime || '').trim(),
        endTime: String(req.query.endTime || '').trim(),
        ...(slotId !== undefined ? { slotId } : {}),
      };
      const result = await this.service.prepareChargingBooking(query);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  checkAvailability = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (req.query.needCharging === 'true') {
        const slotId = req.query.slotId ? String(req.query.slotId).trim() : undefined;
        const result = await this.service.prepareChargingBooking({
          hubId: String(req.query.hubId || '').trim(),
          startTime: String(req.query.startTime || '').trim(),
          endTime: String(req.query.endTime || '').trim(),
          ...(slotId !== undefined ? { slotId } : {}),
        });
        res.status(200).json({ success: true, data: result });
        return;
      }

      const slotId = req.query.slotId ? String(req.query.slotId).trim() : undefined;
      const excludeBookingCode = req.query.excludeBookingCode
        ? String(req.query.excludeBookingCode).trim()
        : undefined;

      const query: CheckParkingAvailabilityQueryDto = {
        hubId: String(req.query.hubId || '').trim(),
        startTime: String(req.query.startTime || '').trim(),
        endTime: String(req.query.endTime || '').trim(),
        ...(slotId !== undefined ? { slotId } : {}),
        ...(excludeBookingCode !== undefined ? { excludeBookingCode } : {}),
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

  listReservations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.query.userId ? String(req.query.userId).trim() : undefined;
      const hubId = req.query.hubId ? String(req.query.hubId).trim() : undefined;
      const status = req.query.status ? String(req.query.status).trim() : undefined;
      const includeBundled = req.query.includeBundled === 'true';
      const pagination = normalizePagination(
        req.query.page as string | undefined,
        req.query.limit as string | undefined
      );

      const baseFilter = {
        ...(userId !== undefined ? { userId } : {}),
        ...(hubId !== undefined ? { hubId } : {}),
        ...(status !== undefined ? { status } : {}),
        includeBundled,
      };

      const result = pagination
        ? await this.service.listReservationsPaginated(req.user, {
            ...baseFilter,
            page: pagination.page,
            limit: pagination.limit,
          })
        : await this.service.listReservations(req.user, baseFilter);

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
      if (!req.user?.id) {
        throw new UnauthorizedError('Authentication required', AuthErrorCode.INVALID_TOKEN);
      }

      const body = req.body || {};
      const slotId = body.slotId ? String(body.slotId).trim() : undefined;

      const dto: CreateParkingReservationRequestDto = {
        hubId: body.hubId,
        startTime: body.startTime,
        endTime: body.endTime,
        ...(slotId !== undefined ? { slotId } : {}),
        ...(body.vehicleCategory !== undefined ? { vehicleCategory: body.vehicleCategory } : {}),
      };

      const result = await this.service.createReservation(dto, req.user.id);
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
      const result = await this.service.getReservationDetail(bookingCode, req.user);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  getExtendOptions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const bookingCode = String(req.params.bookingCode || '').trim();
      const result = await this.service.getExtendOptions(bookingCode, req.user);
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
      const result = await this.service.checkIn(bookingCode, req.user);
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
      const result = await this.service.extendReservation(
        bookingCode,
        { extensionMinutes },
        req.user
      );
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
      const { startTime, endTime, chargingStartTime, chargingEndTime, chargerId } =
        req.body || {};
      const result = await this.service.changeReservationTime(
        bookingCode,
        {
          startTime,
          endTime,
          ...(chargingStartTime !== undefined ? { chargingStartTime: String(chargingStartTime).trim() } : {}),
          ...(chargingEndTime !== undefined ? { chargingEndTime: String(chargingEndTime).trim() } : {}),
          ...(chargerId !== undefined ? { chargerId: String(chargerId).trim() } : {}),
        },
        req.user
      );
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
      const result = await this.service.cancelReservation(bookingCode, req.user);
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
      const result = await this.service.endParking(bookingCode, req.user);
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
      const result = await this.service.handleBayFault(
        slotId,
        reason !== undefined ? { reason } : undefined
      );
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
