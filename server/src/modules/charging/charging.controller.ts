import { NextFunction, Request, Response } from 'express';
import { AuthErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { UnauthorizedError } from '../../core/errors/app.error.js';
import { normalizePagination } from '../../core/utils/pagination.util.js';
import {
  BatchFleetChargingRequestDto,
  BatchFleetPlugInRequestDto,
  ChargingAvailabilityQueryDto,
  CreateFleetChargingRequestDto,
  FleetPlugInRequestDto,
  FleetStopRequestDto,
  RescheduleChargingDto,
  SubmitChargingRequestDto,
} from './charging.dto.js';
import type { ChargingService } from './charging.service.js';

export class ChargingController {
  constructor(private readonly service: ChargingService) {}

  listAllChargers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = req.query.hubId ? String(req.query.hubId).trim() : undefined;
      const result = await this.service.listAllChargers(hubId || undefined);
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
      const chargerId =
        req.query.chargerId || req.query.chargerId
          ? String(req.query.chargerId || req.query.chargerId).trim()
          : undefined;
      const bookingCode = req.query.bookingCode
        ? String(req.query.bookingCode).trim()
        : undefined;
      const excludeBookingCode = req.query.excludeBookingCode
        ? String(req.query.excludeBookingCode).trim()
        : undefined;

      const query: ChargingAvailabilityQueryDto = {
        hubId: String(req.query.hubId || '').trim(),
        startTime: String(req.query.startTime || '').trim(),
        endTime: String(req.query.endTime || '').trim(),
        ...(chargerId !== undefined ? { chargerId } : {}),
        ...(bookingCode !== undefined ? { bookingCode } : {}),
        ...(excludeBookingCode !== undefined ? { excludeBookingCode } : {}),
      };

      const result = await this.service.checkAvailability(query, req.user);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  createRequest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user?.id) {
        throw new UnauthorizedError('Authentication required', AuthErrorCode.INVALID_TOKEN);
      }

      const body = req.body || {};
      const bookingCode = body.bookingCode ? String(body.bookingCode).trim() : undefined;
      const slotId = body.slotId ? String(body.slotId).trim() : undefined;
      const chargerId =
        body.chargerId || body.chargerId
          ? String(body.chargerId || body.chargerId).trim()
          : undefined;
      const parkingStartTime = body.parkingStartTime
        ? String(body.parkingStartTime).trim()
        : undefined;
      const parkingEndTime = body.parkingEndTime
        ? String(body.parkingEndTime).trim()
        : undefined;
      const vehicleLabel = body.vehicleLabel ? String(body.vehicleLabel).trim() : undefined;
      const timezoneOffset = body.timezoneOffset ? String(body.timezoneOffset).trim() : undefined;

      const dto: SubmitChargingRequestDto = {
        hubId: String(body.hubId || '').trim(),
        startTime: String(body.startTime || '').trim(),
        endTime: String(body.endTime || '').trim(),
        ...(bookingCode !== undefined ? { bookingCode } : {}),
        ...(body.fromParkingFlow !== undefined
          ? { fromParkingFlow: Boolean(body.fromParkingFlow) }
          : {}),
        ...(parkingStartTime !== undefined ? { parkingStartTime } : {}),
        ...(parkingEndTime !== undefined ? { parkingEndTime } : {}),
        ...(slotId !== undefined ? { slotId } : {}),
        ...(chargerId !== undefined ? { chargerId: chargerId } : {}),
        ...(body.vehicleCategory !== undefined ? { vehicleCategory: body.vehicleCategory } : {}),
        ...(vehicleLabel !== undefined ? { vehicleLabel } : {}),
        ...(timezoneOffset !== undefined ? { timezoneOffset } : {}),
      };

      const result = await this.service.createChargingRequest(dto, req.user.id);
      res.status(201).json({
        success: true,
        message: 'Charging reservation confirmed with paired parking bay allocation.',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  getSessionDetail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sessionId = String(req.params.id || '').trim();
      const result = await this.service.getSessionDetail(sessionId, req.user);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  plugIn = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sessionId = String(req.params.id || '').trim();
      const result = await this.service.plugInSession(sessionId, req.user);
      res.status(200).json({
        success: true,
        message: 'Vehicle plugged in successfully. Charging started.',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  stop = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sessionId = String(req.params.id || '').trim();
      const result = await this.service.stopCharging(sessionId, req.user);
      res.status(200).json({
        success: true,
        message: result.parkingReleased
          ? 'Charging stopped and companion parking bay released.'
          : 'Charging stopped. Your parking bay remains active until checkout.',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  cancel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sessionId = String(req.params.id || '').trim();
      const result = await this.service.cancelSession(sessionId, req.user);
      res.status(200).json({
        success: true,
        message: result.message,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  listSessions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.query.userId ? String(req.query.userId).trim() : undefined;
      const hubId = req.query.hubId ? String(req.query.hubId).trim() : undefined;
      const status = req.query.status ? String(req.query.status).trim() : undefined;
      const pagination = normalizePagination(
        req.query.page as string | undefined,
        req.query.limit as string | undefined
      );

      const result = pagination
        ? await this.service.listSessionsPaginated(
            req.user,
            userId,
            hubId,
            status,
            pagination.page,
            pagination.limit
          )
        : await this.service.listSessions(req.user, userId, hubId, status);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  createFleetRequest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = req.body || {};
      const dto: CreateFleetChargingRequestDto = {
        vehicleId: String(body.vehicleId || '').trim(),
        hubId: body.hubId ? String(body.hubId).trim() : '',
        ...(body.batterySoc !== undefined ? { batterySoc: Number(body.batterySoc) } : {}),
        ...(body.targetBattery !== undefined ? { targetBattery: Number(body.targetBattery) } : {}),
        ...(body.force !== undefined
          ? { force: typeof body.force === 'boolean' ? body.force : body.force === 'true' }
          : {}),
      };

      const result = await this.service.createFleetChargingRequest(dto, req.user);
      res.status(201).json({
        success: true,
        message: 'Fleet charging request added to hub queue',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  createFleetRequestsBatch = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const body = req.body || {};
      const dto: BatchFleetChargingRequestDto = {
        hubId: body.hubId ? String(body.hubId).trim() : '',
        vehicleIds: Array.isArray(body.vehicleIds) ? body.vehicleIds.map(String) : [],
        ...(body.targetBattery !== undefined ? { targetBattery: Number(body.targetBattery) } : {}),
        ...(body.force !== undefined
          ? { force: typeof body.force === 'boolean' ? body.force : body.force === 'true' }
          : {}),
      };

      const result = await this.service.createFleetChargingRequestsBatch(dto, req.user);
      res.status(201).json({
        success: true,
        message: `${result.enqueued.length} fleet vehicle(s) queued for charging`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  listFleetQueue = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = req.query.hubId ? String(req.query.hubId).trim() : undefined;
      const result = await this.service.listFleetQueue(hubId, req.user);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  plugInFleet = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sessionId = String(req.params.id || '').trim();
      const body = req.body || {};
      const chargerId = body.chargerId ? String(body.chargerId).trim() : undefined;
      const dto: FleetPlugInRequestDto = {
        ...(chargerId !== undefined ? { chargerId } : {}),
      };

      const result = await this.service.plugInFleetSession(sessionId, dto, req.user);
      res.status(200).json({
        success: true,
        message: 'Fleet vehicle plugged in and charging started',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  plugInFleetBatch = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const body = req.body || {};
      const dto: BatchFleetPlugInRequestDto = {
        hubId: body.hubId ? String(body.hubId).trim() : '',
        ...(Array.isArray(body.sessionIds) ? { sessionIds: body.sessionIds.map(String) } : {}),
      };

      const result = await this.service.plugInFleetSessionsBatch(dto, req.user);
      res.status(200).json({
        success: true,
        message: `${result.pluggedIn.length} fleet vehicle(s) plugged in`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  stopFleet = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sessionId = String(req.params.id || '').trim();
      const body = req.body || {};
      const dto: FleetStopRequestDto = {
        ...(body.finalBattery !== undefined ? { finalBattery: Number(body.finalBattery) } : {}),
      };

      const result = await this.service.stopFleetSession(sessionId, dto, req.user);
      res.status(200).json({
        success: true,
        message: 'Fleet charging completed; bay remains OCCUPIED until physically moved or auto-swapped',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  cancelFleet = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sessionId = String(req.params.id || '').trim();
      const result = await this.service.cancelFleetQueueItem(sessionId, req.user);
      res.status(200).json({
        success: true,
        message: 'Fleet charging request removed from queue',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  reschedule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sessionId = String(req.params.id || '').trim();
      const body = req.body || {};
      const chargerId =
        body.chargerId || body.chargerId
          ? String(body.chargerId || body.chargerId).trim()
          : undefined;
      const dto: RescheduleChargingDto = {
        startTime: String(body.startTime || '').trim(),
        endTime: String(body.endTime || '').trim(),
        ...(chargerId !== undefined ? { chargerId: chargerId } : {}),
      };

      const result = await this.service.rescheduleSession(sessionId, dto, req.user);
      res.status(200).json({
        success: true,
        message: 'Charging schedule updated successfully',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  clearBay = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const chargerId = String(req.params.chargerId || '').trim();
      const result = await this.service.clearChargingBay(chargerId, req.user);
      res.status(200).json({
        success: true,
        message: `Charging bay ${result.chargerCode} cleared (${result.nextParkingStatus}/${result.nextChargerStatus}).`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  reportChargerFault = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const chargerId = String(req.params.chargerId || '').trim();
      const reason = req.body?.reason ? String(req.body.reason).trim() : undefined;
      const result = await this.service.handleChargerFault(chargerId, reason);
      res.status(200).json({
        success: true,
        message: `Charger fault handled: ${result.affectedReservationsCount} reservation(s) processed`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };
}
