import { Request, Response, NextFunction } from 'express';
import { ChargingService, chargingService as defaultService } from './charging.service.js';

export class ChargingController {
  constructor(private readonly chargingService: ChargingService = defaultService) {}

  listPolicies = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.chargingService.listPolicies();
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };

  getPolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.chargingService.getPolicy(req.params.policyId as string);
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };

  createPolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.chargingService.createPolicy(req.body ?? {});
      res.status(201).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };

  updatePolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.chargingService.updatePolicy(req.params.policyId as string, req.body ?? {});
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };

  activatePolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.chargingService.activatePolicy(req.params.policyId as string);
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };

  deactivatePolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.chargingService.deactivatePolicy(req.params.policyId as string);
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };
}

export const chargingController = new ChargingController();
export default chargingController;
