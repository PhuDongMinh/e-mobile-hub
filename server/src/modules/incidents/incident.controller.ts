import { NextFunction, Request, Response } from 'express';
import { AuthErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { UnauthorizedError } from '../../core/errors/app.error.js';
import { CreateIncidentRequestDto } from './incident.dto.js';
import type { IncidentService } from './incident.service.js';

export class IncidentController {
  constructor(private readonly service: IncidentService) {}

  reportIncident = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user?.id) {
        throw new UnauthorizedError('Authentication required', AuthErrorCode.INVALID_TOKEN);
      }
      const body = (req.body ?? {}) as CreateIncidentRequestDto;
      const created = await this.service.reportIncident(body, req.user);
      res.status(201).json({
        status: 'success',
        success: true,
        message: 'Incident report submitted successfully.',
        data: created,
      });
    } catch (error) {
      next(error);
    }
  };

  listMyIncidents = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user?.id) {
        throw new UnauthorizedError('Authentication required', AuthErrorCode.INVALID_TOKEN);
      }
      const items = await this.service.listMyIncidents(req.user);
      res.status(200).json({
        status: 'success',
        success: true,
        data: items,
      });
    } catch (error) {
      next(error);
    }
  };

  listIncidents = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user?.id) {
        throw new UnauthorizedError('Authentication required', AuthErrorCode.INVALID_TOKEN);
      }
      const hubId = req.query.hubId ? String(req.query.hubId).trim() : undefined;
      const items = await this.service.listIncidents(req.user, hubId || undefined);
      res.status(200).json({
        status: 'success',
        success: true,
        data: items,
      });
    } catch (error) {
      next(error);
    }
  };
}
