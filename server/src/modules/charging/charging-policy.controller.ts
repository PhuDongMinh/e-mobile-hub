import { NextFunction, Request, Response } from 'express';
import type { ChargingPolicyService } from './charging-policy.service.js';

export class ChargingPolicyController {
  constructor(private readonly policyService: ChargingPolicyService) {}

  listPolicies = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.policyService.listPolicies(req.user);
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };

  getPolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.policyService.getPolicy(req.params.policyId as string, req.user);
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };

  createPolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.policyService.createPolicy(req.body ?? {}, req.user);
      res.status(201).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };

  updatePolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.policyService.updatePolicy(
        req.params.policyId as string,
        req.body ?? {},
        req.user
      );
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };

  activatePolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const requestedRank =
        req.body?.priorityRank !== undefined ? Number(req.body.priorityRank) : undefined;
      const data = await this.policyService.activatePolicy(
        req.params.policyId as string,
        requestedRank,
        req.user
      );
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };

  deactivatePolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.policyService.deactivatePolicy(req.params.policyId as string, req.user);
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };

  deletePolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.policyService.deletePolicy(req.params.policyId as string, req.user);
      res.status(200).json({ status: 'success', data });
    } catch (error) {
      next(error);
    }
  };
}
