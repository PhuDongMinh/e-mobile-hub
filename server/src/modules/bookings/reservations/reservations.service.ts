import { VehicleReservationMockRepository } from './repository/reservations.mock.repo';
import { VehicleMockRepository } from '../../vehicles/vehicles.mock.repository';
import { CreateVehicleReservationRequest } from './reservation.dto';
import { VehicleStatus, ReservationStatus } from '@e-mobile-hub/shared/domain/enum';

const reservationRepo = new VehicleReservationMockRepository();
const vehicleRepo = new VehicleMockRepository();

export class ReservationService {
  async reserveVehicle(dto: CreateVehicleReservationRequest) {
    // 1. Fetch the vehicle
    const vehicle = await vehicleRepo.findById(dto.vehicleId);
    if (!vehicle) {
      throw new Error('Vehicle not found');
    }

    // 2. Business Logic Checks
    if (vehicle.status !== VehicleStatus.AVAILABLE) {
      throw new Error(`Vehicle is not available for reservation. Current status: ${vehicle.status}`);
    }

    if (vehicle.currentHubId !== dto.pickupHubId) {
      throw new Error('Vehicle is not located at the requested pickup hub');
    }

    // 3. Update Vehicle Status in memory
    await vehicleRepo.update(vehicle.id, {
      status: VehicleStatus.RESERVED
    });

    // 4. Create Reservation
    const newReservation = await reservationRepo.create({
      userId: dto.userId,
      vehicleId: dto.vehicleId,
      pickupHubId: dto.pickupHubId,
      destinationHubId: dto.destinationHubId,
      status: ReservationStatus.PENDING
    });

    return newReservation;
  }
}

export const reservationService = new ReservationService();
