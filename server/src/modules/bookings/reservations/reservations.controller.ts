import { Request, Response } from 'express';
import { reservationService } from './reservations.service';
import { 
  CreateVehicleReservationRequest, 
  CreateVehicleReservationResponse
} from './reservation.dto';

export class ReservationController {
  async reserveVehicle(
    req: Request, 
    res: Response<CreateVehicleReservationResponse> 
  ): Promise<void> {
    try {
      const dto: CreateVehicleReservationRequest = req.body;
      
      // Basic validation
      if (!dto.userId || !dto.vehicleId || !dto.pickupHubId || !dto.destinationHubId) {
        res.status(400).json({ success: false, message: 'Missing required fields' });
        return;
      }

      const reservation = await reservationService.reserveVehicle(dto);
      
      res.status(201).json({
        success: true,
        message: 'Vehicle reserved successfully',
        data: reservation
      });
    } catch (error: any) {
      res.status(400).json({
        success: false,
        message: error.message || 'Failed to reserve vehicle'
      });
    }
  }
}

export const reservationController = new ReservationController();
