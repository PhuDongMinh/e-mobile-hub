import { Request, Response, NextFunction } from 'express';
import {
  MaintenanceService,
  maintenanceService as defaultService,
} from './maintenance.service.js';
import {
  ListTasksQueryDto,
  UpdateTaskStatusRequestDto,
} from './maintenance.dto.js';

export class MaintenanceController {
  constructor(
    private readonly service: MaintenanceService = defaultService
  ) {}

  listTasks = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const result = await this.service.listMyTasks(
        req.user!,
        req.query as ListTasksQueryDto
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  getTaskDetail = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const taskId = String(req.params.taskId);
      const data = await this.service.getTaskDetail(taskId, req.user);
      res.status(200).json({
        success: true,
        status: 'success',
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  updateTaskStatus = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const taskId = String(req.params.taskId);
      const dto = (req.body ?? {}) as UpdateTaskStatusRequestDto;
      const data = await this.service.updateTaskStatus(
        taskId,
        dto,
        req.user!
      );
      res.status(200).json({
        success: true,
        status: 'success',
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  acceptTask = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const taskId = String(req.params.taskId);
      const data = await this.service.updateTaskStatus(
        taskId,
        { ...(req.body ?? {}), status: 'accepted' },
        req.user!
      );
      res.status(200).json({
        success: true,
        status: 'success',
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  startTask = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const taskId = String(req.params.taskId);
      const data = await this.service.updateTaskStatus(
        taskId,
        { ...(req.body ?? {}), status: 'in_progress' },
        req.user!
      );
      res.status(200).json({
        success: true,
        status: 'success',
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  blockTask = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const taskId = String(req.params.taskId);
      const data = await this.service.updateTaskStatus(
        taskId,
        { ...(req.body ?? {}), status: 'blocked' },
        req.user!
      );
      res.status(200).json({
        success: true,
        status: 'success',
        data,
      });
    } catch (error) {
      next(error);
    }
  };

  completeTask = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const taskId = String(req.params.taskId);
      const data = await this.service.updateTaskStatus(
        taskId,
        { ...(req.body ?? {}), status: 'completed' },
        req.user!
      );
      res.status(200).json({
        success: true,
        status: 'success',
        data,
      });
    } catch (error) {
      next(error);
    }
  };
}

export const maintenanceController = new MaintenanceController();
export default maintenanceController;
