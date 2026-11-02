import { Request, Response, NextFunction } from 'express';
import { ChargingService } from './charging.service.js';
import { ChargingPreviewQueryDto, SubmitChargingRequestDto } from './charging.dto.js';
import { ChargingSessionStatus } from '@e-mobile-hub/shared/domain/enum';

export const chargingService = new ChargingService();

export class ChargingController {
  constructor(private readonly service: ChargingService = chargingService) {}

  getPreview = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const hubId = String(req.query.hubId || '').trim();
      const vehicleSource: 'MY_EV' | 'HUB_VEHICLE' =
        req.query.vehicleSource === 'HUB_VEHICLE' ? 'HUB_VEHICLE' : 'MY_EV';
      const battery = Number(req.query.battery ?? req.query.batteryPct);
      const leaveBy = String(req.query.leaveBy || '').trim();
      const bookingCode = req.query.bookingCode ? String(req.query.bookingCode).trim() : undefined;
      const preferredChargerId = req.query.preferredChargerId || req.query.chargerId
        ? String(req.query.preferredChargerId || req.query.chargerId).trim()
        : undefined;

      const query: ChargingPreviewQueryDto = {
        hubId,
        vehicleSource,
        battery,
        leaveBy,
        bookingCode,
        preferredChargerId,
      };

      const result = await this.service.getChargingPreview(query);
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
      const body = req.body || {};
      const userId = (req as any).user?.id || body.userId || 'user-student-1';

      const vehicleSource: 'MY_EV' | 'HUB_VEHICLE' =
        body.vehicleSource === 'HUB_VEHICLE' || body.source === 'HUB_VEHICLE' ? 'HUB_VEHICLE' : 'MY_EV';

      const bookingCode = body.bookingCode ? String(body.bookingCode).trim() : undefined;
      const vehicleLabel = body.vehicleLabel ? String(body.vehicleLabel).trim() : undefined;
      const preferredChargerId = body.preferredChargerId || body.chargerId
        ? String(body.preferredChargerId || body.chargerId).trim()
        : undefined;

      const dto: SubmitChargingRequestDto = {
        hubId: String(body.hubId || '').trim(),
        vehicleSource,
        battery: Number(body.battery ?? body.batteryNow),
        leaveBy: String(body.leaveBy || '').trim(),
        bookingCode,
        vehicleLabel,
        preferredChargerId,
        timezoneOffset: body.timezoneOffset ? String(body.timezoneOffset).trim() : undefined,
      };

      const result = await this.service.createChargingRequest(dto, userId);
      res.status(201).json({
        success: true,
        message: 'Charging request confirmed. Plug in within 10 minutes.',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  getSessionDetail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sessionId = String(req.params.id || '').trim();
      const result = await this.service.getSessionDetail(sessionId);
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
      const result = await this.service.plugInSession(sessionId);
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
      const result = await this.service.stopCharging(sessionId);
      res.status(200).json({
        success: true,
        message: 'Charging stopped successfully.',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  cancel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sessionId = String(req.params.id || '').trim();
      const result = await this.service.cancelSession(sessionId);
      res.status(200).json({
        success: true,
        message: 'Charging request cancelled successfully.',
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
      const status = req.query.status ? (String(req.query.status).trim() as ChargingSessionStatus) : undefined;

      const result = await this.service.listSessions(userId, hubId, status);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };
}
