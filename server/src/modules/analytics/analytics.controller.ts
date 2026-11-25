import { Request, Response, NextFunction } from 'express';
import {
  AnalyticsBucket,
  AnalyticsRange,
  AnalyticsService,
  CategoryFilter,
  ServiceFilter,
  SourceFilter,
  analyticsService as defaultService,
} from './analytics.service.js';
import { ReservationType, SpaceAllocationType, VehicleCategory } from '../../generated/prisma/index.js';

export class AnalyticsController {
  constructor(private readonly service: AnalyticsService = defaultService) {}

  getHubDemand = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.service.getHubDemandAnalytics({
        range: req.query.range as AnalyticsRange | undefined,
        bucket: req.query.bucket as AnalyticsBucket | undefined,
        service: req.query.service as ServiceFilter | undefined,
        category: req.query.category as CategoryFilter | undefined,
        hubId: typeof req.query.hubId === 'string' ? req.query.hubId : undefined,
        source: req.query.source as SourceFilter | undefined,
      });
      res.status(200).json({ success: true, status: 'success', data });
    } catch (error) {
      next(error);
    }
  };

  recordAttempt = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const item = await this.service.recordAttempt({
        hubId: String(body.hubId || 'hub-1'),
        destinationHubId: body.destinationHubId ? String(body.destinationHubId) : null,
        userId: body.userId ? String(body.userId) : null,
        serviceType: (body.serviceType as ReservationType) || ReservationType.SHARED_VEHICLE,
        vehicleCategory: (body.vehicleCategory as VehicleCategory) || VehicleCategory.E_BIKE,
        allocationType: (body.allocationType as SpaceAllocationType) || SpaceAllocationType.FLEXIBLE,
        chargingSource: body.chargingSource === 'SHARED_FLEET' ? 'SHARED_FLEET' : 'PRIVATE_EV',
        outcome:
          body.outcome === 'TECHNICAL_ERROR'
            ? 'TECHNICAL_ERROR'
            : body.outcome === 'ACCEPTED'
              ? 'ACCEPTED'
              : 'REJECTED_RESOURCE',
        reasonCode: body.reasonCode ? String(body.reasonCode) : null,
        checkedIn: Boolean(body.checkedIn),
        durationMinutes: Number(body.durationMinutes || 0),
        chargeDurationMinutes: Number(body.chargeDurationMinutes || 0),
        isSynthetic: false,
      });
      res.status(201).json({ success: true, status: 'success', data: item });
    } catch (error) {
      next(error);
    }
  };

  simulateBurst = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await this.service.simulateLiveBurst({
        hubId: body.hubId ? String(body.hubId) : undefined,
        serviceType: body.serviceType as ReservationType | undefined,
        vehicleCategory: body.vehicleCategory as VehicleCategory | undefined,
        acceptedCount: body.acceptedCount !== undefined ? Number(body.acceptedCount) : undefined,
        rejectedCount: body.rejectedCount !== undefined ? Number(body.rejectedCount) : undefined,
        technicalErrorCount: body.technicalErrorCount !== undefined ? Number(body.technicalErrorCount) : undefined,
      });
      res.status(201).json({ success: true, status: 'success', data: result });
    } catch (error) {
      next(error);
    }
  };

  resetSyntheticHistory = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.ensureSyntheticHistory(true);
      res.status(200).json({ success: true, status: 'success', data: result });
    } catch (error) {
      next(error);
    }
  };
}

export const analyticsController = new AnalyticsController();
export default analyticsController;
