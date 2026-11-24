import { timingSafeEqual } from 'node:crypto';
import { Request, Response, NextFunction } from 'express';
import { config } from '../../core/configs/config.js';
import { TrackingService, trackingService as defaultService } from './tracking.service.js';

function sameKey(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export class TrackingController {
  constructor(
    private readonly trackingService: TrackingService = defaultService,
    private readonly ingestKey: string = config.tracking.ingestKey,
  ) {}

  /** fake-azure chuyển dữ liệu IoT về đây: POST { events: [...] } kèm header x-ingest-key. */
  ingest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!sameKey(req.headers['x-ingest-key'], this.ingestKey)) {
        res.status(401).json({ status: 'error', message: 'invalid ingest key' });
        return;
      }
      const events = req.body?.events;
      if (!Array.isArray(events)) {
        res.status(400).json({ status: 'error', message: 'body must be { events: [...] }' });
        return;
      }
      res.status(200).json({ status: 'success', data: await this.trackingService.ingest(events) });
    } catch (error) {
      next(error);
    }
  };

  listActiveTrips = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(200).json({ status: 'success', data: this.trackingService.list() });
    } catch (error) {
      next(error);
    }
  };

  /** Luôn trả 200: chuyến chưa được theo dõi là trạng thái PENDING, không phải lỗi. */
  getTripStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(200).json({ success: true, data: this.trackingService.getStatus(String(req.params.tripId)) });
    } catch (error) {
      next(error);
    }
  };

  getTripRoute = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tripId = String(req.params.tripId);
      const path = this.trackingService.getPath(tripId);
      if (!path) {
        res.status(404).json({ status: 'error', message: `trip ${tripId} is not being tracked` });
        return;
      }
      res.status(200).json({ status: 'success', data: { tripId, path } });
    } catch (error) {
      next(error);
    }
  };
}

export const trackingController = new TrackingController();
export default trackingController;
