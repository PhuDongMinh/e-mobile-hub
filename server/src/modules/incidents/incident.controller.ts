import { NextFunction, Request, Response } from 'express';
import { AuthErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { UnauthorizedError } from '../../core/errors/app.error.js';
import {
  CreateIncidentRequestDto,
  UpdateIncidentRequestDto,
} from './incident.dto.js';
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

  // ADDED: UI-14 GET /api/v1/incidents/:id
  getIncidentById = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user?.id) {
        throw new UnauthorizedError(
          'Authentication required',
          AuthErrorCode.INVALID_TOKEN
        );
      }
      const id = String(req.params.id);
      const item = await this.service.getIncidentById(id, req.user);
      res.status(200).json({
        status: 'success',
        success: true,
        data: item,
      });
    } catch (error) {
      next(error);
    }
  };

  // ADDED: UI-14 PATCH /api/v1/incidents/:id (and /triage)
  updateIncident = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user?.id) {
        throw new UnauthorizedError(
          'Authentication required',
          AuthErrorCode.INVALID_TOKEN
        );
      }
      const id = String(req.params.id);
      const body = (req.body ?? {}) as UpdateIncidentRequestDto;
      const updated = await this.service.updateIncident(id, body, req.user);
      res.status(200).json({
        status: 'success',
        success: true,
        message: 'Incident updated successfully.',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  };

  // ADDED: UI-14 POST /api/v1/incidents/:id/dispatch
  dispatchIncident = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user?.id) {
        throw new UnauthorizedError(
          'Authentication required',
          AuthErrorCode.INVALID_TOKEN
        );
      }
      const id = String(req.params.id);
      const body = (req.body ?? {}) as UpdateIncidentRequestDto;
      const updated = await this.service.updateIncident(
        id,
        {
          ...body,
          status: 'ASSIGNED',
          assignedTo: body.assignedTo ?? body.teamId ?? 'user-maintenance-1',
        },
        req.user
      );
      res.status(200).json({
        status: 'success',
        success: true,
        message: 'Incident assigned to maintenance successfully.',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  };

  // ADDED: UI-14 POST /api/v1/incidents/:id/dismiss
  dismissIncident = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user?.id) {
        throw new UnauthorizedError(
          'Authentication required',
          AuthErrorCode.INVALID_TOKEN
        );
      }
      const id = String(req.params.id);
      const body = (req.body ?? {}) as UpdateIncidentRequestDto;
      const updated = await this.service.updateIncident(
        id,
        {
          ...body,
          status: 'REJECTED',
        },
        req.user
      );
      res.status(200).json({
        status: 'success',
        success: true,
        message: 'Incident dismissed and equipment unlocked.',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  };
}
