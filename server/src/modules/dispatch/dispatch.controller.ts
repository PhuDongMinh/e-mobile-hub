import { Request, Response, NextFunction } from 'express';
import {
  DispatchService,
  dispatchService as defaultDispatchService,
} from './dispatch.service.js';
import {
  CreateDispatchOrderRequestDto,
  ListDispatchOrdersQueryDto,
} from './dispatch.dto.js';

export class DispatchController {
  constructor(
    private readonly dispatchService: DispatchService = defaultDispatchService
  ) {}

  /**
   * UI-13: POST /api/v1/dispatch-orders
   */
  createDispatchOrder = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const dto: CreateDispatchOrderRequestDto = req.body ?? {};
      const result = await this.dispatchService.createDispatchOrder(
        dto,
        req.user
      );
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  /**
   * UI-13: GET /api/v1/dispatch-orders
   */
  listDispatchOrders = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const query: ListDispatchOrdersQueryDto = {
        ...(req.query.status !== undefined ? { status: String(req.query.status) } : {}),
        ...(req.query.hubId !== undefined ? { hubId: String(req.query.hubId) } : {}),
        ...(req.query.fromHubId !== undefined ? { fromHubId: String(req.query.fromHubId) } : {}),
        ...(req.query.toHubId !== undefined ? { toHubId: String(req.query.toHubId) } : {}),
      };
      const result = await this.dispatchService.listDispatchOrders(
        query,
        req.user
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  /**
   * UI-13: GET /api/v1/dispatch-orders/:orderId
   */
  getDispatchOrderById = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const orderId = req.params.orderId as string;
      const order = await this.dispatchService.getDispatchOrderById(
        orderId,
        req.user
      );
      res.status(200).json({
        success: true,
        status: 'success',
        data: order,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * UI-13: POST /api/v1/dispatch-orders/:orderId/accept
   */
  acceptDispatchOrder = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const orderId = req.params.orderId as string;
      const order = await this.dispatchService.acceptDispatchOrder(
        orderId,
        req.user
      );
      res.status(200).json({
        success: true,
        status: 'success',
        message: 'Đã tiếp nhận và bắt đầu vận chuyển lệnh điều phối',
        data: order,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * UI-13: POST /api/v1/dispatch-orders/:orderId/complete
   */
  completeDispatchOrder = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const orderId = req.params.orderId as string;
      const order = await this.dispatchService.completeDispatchOrder(
        orderId,
        req.user
      );
      res.status(200).json({
        success: true,
        status: 'success',
        message: 'Hoàn tất lệnh điều phối xe thành công',
        data: order,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * UI-13: PATCH /api/v1/dispatch-orders/:orderId/cancel & POST /api/v1/dispatch-orders/:orderId/reject
   */
  cancelDispatchOrder = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const orderId = req.params.orderId as string;
      const rawNotes = req.body?.notes ?? req.body?.reason;
      const notes =
        rawNotes !== undefined && rawNotes !== null ? String(rawNotes) : undefined;
      const order = await this.dispatchService.cancelDispatchOrder(
        orderId,
        notes,
        req.user
      );
      res.status(200).json({
        success: true,
        status: 'success',
        message: 'Đã hủy lệnh điều phối xe',
        data: order,
      });
    } catch (error) {
      next(error);
    }
  };
}

export const dispatchController = new DispatchController();
export default dispatchController;
