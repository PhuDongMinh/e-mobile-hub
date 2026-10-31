import { Request, Response, NextFunction } from 'express';
import { MaintenanceService, maintenanceService as defaultService } from './maintenance.service.js';
import { ListTasksQueryDto } from './maintenance.dto.js';

export class MaintenanceController {
  constructor(private readonly service: MaintenanceService = defaultService) {}

  listTasks = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.service.listMyTasks(req.user!, req.query as ListTasksQueryDto);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export const maintenanceController = new MaintenanceController();
