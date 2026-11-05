import { Request, Response, NextFunction } from 'express';
import { DashboardService, dashboardService as defaultService } from './dashboard.service.js';

export class DashboardController {
  constructor(private readonly dashboardService: DashboardService = defaultService) {}

  getNetworkOverview = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.dashboardService.getNetworkOverview();
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };
}

export const dashboardController = new DashboardController();
export default dashboardController;
