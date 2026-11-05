import { Request, Response, NextFunction } from 'express';
import { ReservationService, reservationService as defaultReservationService } from './reservations.service.js';
import { 
  CreateVehicleReservationRequest, 
  PickupReservationRequestDto,
  GetReservationsQueryDto 
} from './reservation.dto.js';

export class ReservationController {
  constructor(private readonly reservationService: ReservationService = defaultReservationService) {}

  reserveVehicle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const dto: CreateVehicleReservationRequest = req.body;
      
      // Basic validation
      if (!dto.userId || !dto.vehicleId || !dto.pickupHubId || !dto.destinationHubId) {
        res.status(400).json({ success: false, message: 'Missing required fields' });
        return;
      }

      const reservation = await this.reservationService.reserveVehicle(dto);
      
      res.status(201).json({
        status: 'success',
        success: true,
        message: 'Vehicle reserved successfully',
        data: reservation
      });
    } catch (error) {
      next(error);
    }
  };

  listReservations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query: GetReservationsQueryDto = {
        type: req.query.type as any,
        userId: (req.query.userId || req.user?.id) as string | undefined,
        status: req.query.status as string | undefined,
      };

      const result = await this.reservationService.getAllReservations(query);
      res.status(200).json({
        status: 'success',
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  getVehicleReservations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req.query.userId || req.user?.id) as string | undefined;
      const status = req.query.status as string | undefined;
      const reservations = await this.reservationService.getVehicleReservations(userId, status);
      res.status(200).json({
        status: 'success',
        success: true,
        data: {
          reservations,
        },
      });
    } catch (error) {
      next(error);
    }
  };

  getParkingReservations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req.query.userId || req.user?.id) as string | undefined;
      const status = req.query.status as string | undefined;
      const reservations = await this.reservationService.getParkingReservations(userId, status);
      res.status(200).json({
        status: 'success',
        success: true,
        data: {
          reservations,
        },
      });
    } catch (error) {
      next(error);
    }
  };

  getChargingReservations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req.query.userId || req.user?.id) as string | undefined;
      const status = req.query.status as string | undefined;
      const requests = await this.reservationService.getChargingReservations(userId, status);
      res.status(200).json({
        status: 'success',
        success: true,
        data: {
          requests,
          reservations: requests,
        },
      });
    } catch (error) {
      next(error);
    }
  };

  getReservationById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.reservationId || req.params.id);
      const reservation = await this.reservationService.getReservationById(id);
      res.status(200).json({
        status: 'success',
        success: true,
        data: reservation,
      });
    } catch (error) {
      next(error);
    }
  };

  cancelReservation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.reservationId || req.params.id);
      const result = await this.reservationService.cancelReservation(id);
      res.status(200).json({
        status: 'success',
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  pickupVehicle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const reservationId = (req.params.reservationId || req.params.id || req.body?.reservationId) as string | undefined;
      const dto: PickupReservationRequestDto = {
        reservationId,
        vehicleId: req.body?.vehicleId,
        vehicleCode: String(req.body?.vehicleCode || req.body?.vehicleId || ''),
        userId: (req.user?.id || req.body?.userId) as string | undefined,
      };

      const result = await this.reservationService.pickupVehicle(dto);
      res.status(200).json({
        status: 'success',
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };
}

export const reservationController = new ReservationController();
export default reservationController;
