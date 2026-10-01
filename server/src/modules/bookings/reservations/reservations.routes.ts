import { Router } from 'express';
import { reservationController } from './reservations.controller';

const router = Router();

// POST /api/bookings/reservations/vehicles
router.post('/vehicles', reservationController.reserveVehicle.bind(reservationController));

export default router;
