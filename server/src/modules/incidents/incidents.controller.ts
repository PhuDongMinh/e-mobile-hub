import { Request, Response, NextFunction } from 'express';
import { IncidentService, incidentService as defaultService } from './incidents.service.js';
import { ListIncidentsQueryDto } from './incidents.dto.js';

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

const wrap =
  (status: number, fn: (req: Request) => Promise<unknown>): Handler =>
  async (req, res, next) => {
    try {
      res.status(status).json({ success: true, data: await fn(req) });
    } catch (error) {
      next(error);
    }
  };

export class IncidentController {
  constructor(private readonly service: IncidentService = defaultService) {}

  create = wrap(201, (req) => this.service.createIncident(req.user!, req.body));

  listMine = wrap(200, (req) => this.service.listMyIncidents(req.user!));

  getOne = wrap(200, (req) => this.service.getIncident(String(req.params.id)));

  classify = wrap(200, (req) => this.service.classify(String(req.params.id), req.body));

  dispatch = wrap(200, (req) => this.service.dispatch(req.user!, String(req.params.id), req.body));

  dismiss = wrap(200, (req) => this.service.dismiss(String(req.params.id), req.body ?? {}));

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(200).json(await this.service.listIncidents(req.query as ListIncidentsQueryDto));
    } catch (error) {
      next(error);
    }
  };
}

export const incidentController = new IncidentController();
