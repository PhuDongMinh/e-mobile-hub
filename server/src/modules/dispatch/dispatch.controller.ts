import { Request, Response, NextFunction } from 'express';
import {
  DispatchService,
  dispatchService as defaultDispatchService,
} from './dispatch.service.js';
import {
  AcceptDispatchOrderRequestDto,
  CompleteDispatchOrderRequestDto,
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
        status: req.query.status as string | undefined,
        hubId: req.query.hubId as string | undefined,
        fromHubId: req.query.fromHubId as string | undefined,
        toHubId: req.query.toHubId as string | undefined,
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
   * UI-11 & UI-13: GET /api/v1/dispatch-orders/balances
   */
  getHubBalances = async (
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const data =
        await this.dispatchService.computeHubBalancesAndSuggestions();
      res.status(200).json({
        success: true,
        status: 'success',
        data,
      });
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
   * UI-13: POST /api/v1/dispatch-orders/:orderId/accept (or /dispatch)
   */
  acceptDispatchOrder = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const orderId = req.params.orderId as string;
      const dto: AcceptDispatchOrderRequestDto = req.body ?? {};
      const order = await this.dispatchService.acceptDispatchOrder(
        orderId,
        req.user,
        dto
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
   * UI-13: POST /api/v1/dispatch-orders/:orderId/complete (supports full and partial delivery)
   */
  completeDispatchOrder = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const orderId = req.params.orderId as string;
      const dto: CompleteDispatchOrderRequestDto = req.body ?? {};
      const order = await this.dispatchService.completeDispatchOrder(
        orderId,
        req.user,
        dto
      );
      res.status(200).json({
        success: true,
        status: 'success',
        message: order.isPartial
          ? `Đã ghi nhận bàn giao một phần (${order.deliveredCount}/${order.requestedCount} xe)`
          : 'Hoàn tất lệnh điều phối xe thành công',
        data: order,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * UI-13: POST /api/v1/dispatch-orders/:orderId/reject
   */
  rejectDispatchOrder = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const orderId = req.params.orderId as string;
      const notes = req.body?.reason ?? req.body?.notes;
      const order = await this.dispatchService.cancelDispatchOrder(
        orderId,
        notes,
        req.user,
        true
      );
      res.status(200).json({
        success: true,
        status: 'success',
        message: 'Đã từ chối lệnh điều phối xe',
        data: order,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * UI-13: PATCH /api/v1/dispatch-orders/:orderId/cancel
   */
  cancelDispatchOrder = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const orderId = req.params.orderId as string;
      const notes = req.body?.notes ?? req.body?.reason;
      const order = await this.dispatchService.cancelDispatchOrder(
        orderId,
        notes,
        req.user,
        false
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
