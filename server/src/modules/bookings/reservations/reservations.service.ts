import { 
  VehicleReservationMockRepository, 
  ParkingReservationMockRepository, 
  ChargingReservationMockRepository,
  vehicleReservationMockRepo,
  parkingReservationMockRepo,
  chargingReservationMockRepo 
} from './repository/reservations.mock.repo.js';
import { VehicleMockRepository } from '../../vehicles/vehicles.mock.repository.js';
import { HubsMockRepository } from '../../hubs/repository/hubs.mock.repo.js';
import { tripMockRepo } from '../trips/repository/trips.mock.repo.js';
import { state } from '../../../state/memory/state.js';
import { eventBus } from '../../../core/events/EventBus.js';
import { 
  CreateVehicleReservationRequest, 
  GetReservationsQueryDto,
  VehicleReservationItemDto,
  ParkingReservationItemDto,
  ChargingRequestItemDto,
  PickupReservationRequestDto,
  CancelReservationResponseDto 
} from './reservation.dto.js';
import { 
  VehicleStatus, 
  ReservationStatus, 
  TripStatus,
  ParkingSpaceStatus 
} from '@e-mobile-hub/shared/domain/enum';
import { ReservationErrorCode, HubErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { BadRequestError, NotFoundError, ConflictError } from '../../../core/errors/app.error.js';

const vehicleRepo = new VehicleMockRepository();
const hubsRepo = new HubsMockRepository();

export class ReservationService {
  constructor(
    private readonly vehicleResRepo: VehicleReservationMockRepository = vehicleReservationMockRepo,
    private readonly parkingResRepo: ParkingReservationMockRepository = parkingReservationMockRepo,
    private readonly chargingResRepo: ChargingReservationMockRepository = chargingReservationMockRepo
  ) {}

  async reserveVehicle(dto: CreateVehicleReservationRequest) {
    // 1. Fetch the vehicle
    const vehicle = await vehicleRepo.findById(dto.vehicleId);
    if (!vehicle) {
      throw new NotFoundError('Vehicle not found', ReservationErrorCode.VEHICLE_NOT_AVAILABLE);
    }

    // 2. Business Logic Checks
    if (vehicle.status !== VehicleStatus.AVAILABLE) {
      throw new BadRequestError(
        `Vehicle is not available for reservation. Current status: ${vehicle.status}`,
        ReservationErrorCode.VEHICLE_NOT_AVAILABLE
      );
    }

    if (vehicle.currentHubId !== dto.pickupHubId) {
      throw new BadRequestError(
        'Vehicle is not located at the requested pickup hub',
        ReservationErrorCode.VEHICLE_NOT_AVAILABLE
      );
    }

    // 3. Update Vehicle Status in memory
    await vehicleRepo.update(vehicle.id, {
      status: VehicleStatus.RESERVED
    });

    // 4. Create Reservation (held for 15 minutes)
    const now = new Date();
    const newReservation = await this.vehicleResRepo.create({
      userId: dto.userId,
      vehicleId: dto.vehicleId,
      pickupHubId: dto.pickupHubId,
      destinationHubId: dto.destinationHubId,
      status: ReservationStatus.CONFIRMED,
      startTime: now,
      endTime: new Date(now.getTime() + 15 * 60000), // 15 min hold window
    });

    eventBus.emit('reservation:created', newReservation);
    return newReservation;
  }

  async getVehicleReservations(userId?: string, status?: string): Promise<VehicleReservationItemDto[]> {
    let list = userId ? await this.vehicleResRepo.findByUserId(userId) : await this.vehicleResRepo.findAll();

    if (status) {
      list = list.filter(r => r.status.toLowerCase() === status.toLowerCase());
    }

    const items: VehicleReservationItemDto[] = [];
    for (const r of list) {
      const vehicle = await vehicleRepo.findById(r.vehicleId);
      const vehicleType = vehicle ? state.vehicleTypes.find(vt => vt.id === vehicle.vehicleTypeId) : null;
      const pickupHub = await hubsRepo.findById(r.pickupHubId);
      const destHub = r.destinationHubId ? await hubsRepo.findById(r.destinationHubId) : null;

      const vtName = vehicleType?.name ?? 'E-Vehicle';
      const vCode = vehicle?.code ?? 'EV-001';

      items.push({
        reservationId: r.id,
        type: 'vehicle',
        vehicle: {
          vehicleId: r.vehicleId,
          name: `${vtName} ${vCode}`,
          code: vCode,
          category: vehicleType?.category,
          battery: vehicle?.currentBatterySoc,
        },
        hub: {
          hubId: r.pickupHubId,
          name: pickupHub?.name ?? 'Campus Core Hub',
          address: pickupHub?.address,
        },
        destinationHub: destHub ? {
          hubId: destHub.id,
          name: destHub.name,
        } : null,
        status: r.status === ReservationStatus.CONFIRMED || r.status === ReservationStatus.PENDING ? 'reserved' : r.status.toLowerCase(),
        heldUntil: new Date(r.endTime).toISOString(),
        startTime: new Date(r.startTime).toISOString(),
        createdAt: new Date(r.createdAt).toISOString(),
      });
    }

    return items;
  }

  async getParkingReservations(userId?: string, status?: string): Promise<ParkingReservationItemDto[]> {
    let list = userId ? await this.parkingResRepo.findByUserId(userId) : await this.parkingResRepo.findAll();

    if (status) {
      list = list.filter(r => r.status.toLowerCase() === status.toLowerCase());
    }

    const items: ParkingReservationItemDto[] = [];
    for (const r of list) {
      const hub = await hubsRepo.findById(r.hubId);
      const space = state.parkingSpaces.find(p => p.id === r.parkingSpaceId);

      const isToday = new Date(r.startTime).toDateString() === new Date().toDateString();
      const st = r.status === ReservationStatus.CONFIRMED ? (isToday ? 'held' : 'booked') : r.status.toLowerCase();

      items.push({
        reservationId: r.id,
        type: 'parking',
        parkingSpace: {
          spaceId: r.parkingSpaceId,
          slotNumber: space?.slotNumber ?? 'P-01',
          hubId: r.hubId,
          hubName: hub?.name ?? 'Campus Core Hub',
        },
        startTime: new Date(r.startTime).toISOString(),
        endTime: new Date(r.endTime).toISOString(),
        arrivalDeadline: new Date(new Date(r.startTime).getTime() + 15 * 60000).toISOString(),
        status: st,
      });
    }

    return items;
  }

  async getChargingReservations(userId?: string, status?: string): Promise<ChargingRequestItemDto[]> {
    let list = userId ? await this.chargingResRepo.findByUserId(userId) : await this.chargingResRepo.findAll();

    if (status) {
      list = list.filter(r => r.status.toLowerCase() === status.toLowerCase());
    }

    const items: ChargingRequestItemDto[] = [];
    for (const r of list) {
      const hub = await hubsRepo.findById(r.hubId);
      const point = state.chargingPoints.find(cp => cp.id === r.connectorId || cp.code === r.connectorId);

      const st = r.status === ReservationStatus.PENDING ? 'queued' : r.status === ReservationStatus.CONFIRMED ? 'confirmed' : 'charging';

      items.push({
        requestId: r.id,
        type: 'charging',
        charger: {
          chargerId: r.connectorId,
          code: point?.code ?? 'CP-01',
          hubId: r.hubId,
          hubName: hub?.name ?? 'Campus Core Hub',
        },
        queuePosition: 2,
        battery: 45,
        confirmedAt: r.status === ReservationStatus.CONFIRMED ? new Date(r.updatedAt).toISOString() : null,
        status: st,
        createdAt: new Date(r.createdAt).toISOString(),
      });
    }

    return items;
  }

  async getAllReservations(query: GetReservationsQueryDto) {
    const { type, userId, status } = query;

    if (type === 'vehicle') {
      const reservations = await this.getVehicleReservations(userId, status);
      return { reservations };
    }

    if (type === 'parking') {
      const reservations = await this.getParkingReservations(userId, status);
      return { reservations };
    }

    if (type === 'charging') {
      const requests = await this.getChargingReservations(userId, status);
      return { requests, reservations: requests };
    }

    // Default: return combined or vehicle reservations
    const [vehicles, parking, charging] = await Promise.all([
      this.getVehicleReservations(userId, status),
      this.getParkingReservations(userId, status),
      this.getChargingReservations(userId, status),
    ]);

    return {
      vehicles,
      parking,
      charging,
      reservations: [...vehicles, ...parking, ...charging],
    };
  }

  async getReservationById(id: string) {
    const vehicleRes = await this.vehicleResRepo.findById(id);
    if (vehicleRes) {
      const list = await this.getVehicleReservations(undefined, undefined);
      return list.find(r => r.reservationId === id) ?? vehicleRes;
    }

    const parkingRes = await this.parkingResRepo.findById(id);
    if (parkingRes) {
      const list = await this.getParkingReservations(undefined, undefined);
      return list.find(r => r.reservationId === id) ?? parkingRes;
    }

    const chargingRes = await this.chargingResRepo.findById(id);
    if (chargingRes) {
      const list = await this.getChargingReservations(undefined, undefined);
      return list.find(r => r.requestId === id) ?? chargingRes;
    }

    throw new NotFoundError(`Reservation with ID '${id}' not found`, ReservationErrorCode.RESERVATION_NOT_FOUND);
  }

  async cancelReservation(id: string): Promise<CancelReservationResponseDto> {
    const now = new Date();

    // 1. Check vehicle reservations
    const vehicleRes = await this.vehicleResRepo.findById(id);
    if (vehicleRes) {
      if (
        vehicleRes.status === ReservationStatus.COMPLETED ||
        vehicleRes.status === ReservationStatus.CHECKED_IN
      ) {
        throw new BadRequestError(
          'The reservation can no longer be cancelled.',
          ReservationErrorCode.RESERVATION_CANNOT_BE_CANCELLED
        );
      }

      await this.vehicleResRepo.update(id, {
        status: ReservationStatus.CANCELLED,
        updatedAt: now,
      });

      // Release vehicle back to AVAILABLE
      await vehicleRepo.update(vehicleRes.vehicleId, {
        status: VehicleStatus.AVAILABLE,
      });

      eventBus.emit('reservation:cancelled', vehicleRes);

      return {
        reservationId: id,
        status: 'cancelled',
        vehicleId: vehicleRes.vehicleId,
        cancelledAt: now.toISOString(),
      };
    }

    // 2. Check parking reservations
    const parkingRes = await this.parkingResRepo.findById(id);
    if (parkingRes) {
      await this.parkingResRepo.update(id, {
        status: ReservationStatus.CANCELLED,
        updatedAt: now,
      });

      return {
        reservationId: id,
        status: 'cancelled',
        cancelledAt: now.toISOString(),
      };
    }

    // 3. Check charging reservations
    const chargingRes = await this.chargingResRepo.findById(id);
    if (chargingRes) {
      await this.chargingResRepo.update(id, {
        status: ReservationStatus.CANCELLED,
        updatedAt: now,
      });

      return {
        reservationId: id,
        status: 'cancelled',
        cancelledAt: now.toISOString(),
      };
    }

    throw new NotFoundError(`Reservation with ID '${id}' not found`, ReservationErrorCode.RESERVATION_NOT_FOUND);
  }

  async pickupVehicle(dto: PickupReservationRequestDto) {
    let vehicle = null;
    let reservation = null;

    if (dto.reservationId) {
      reservation = await this.vehicleResRepo.findById(dto.reservationId);
      if (!reservation) {
        throw new NotFoundError(
          `Reservation '${dto.reservationId}' not found`,
          ReservationErrorCode.RESERVATION_NOT_FOUND
        );
      }

      if (new Date(reservation.endTime).getTime() <= Date.now()) {
        throw new BadRequestError('Reservation expired', ReservationErrorCode.RESERVATION_EXPIRED);
      }

      vehicle = await vehicleRepo.findById(reservation.vehicleId);
      if (!vehicle) {
        throw new NotFoundError('Vehicle not found', ReservationErrorCode.VEHICLE_NOT_AVAILABLE);
      }

      if (dto.vehicleCode && vehicle.code.toUpperCase() !== dto.vehicleCode.toUpperCase()) {
        throw new BadRequestError(
          `Vehicle code does not match reservation (expected: ${vehicle.code})`,
          ReservationErrorCode.INVALID_VEHICLE_CODE
        );
      }
    } else if (dto.vehicleCode) {
      const allVehicles = await vehicleRepo.findAll();
      vehicle = allVehicles.find(v => v.code.toUpperCase() === dto.vehicleCode.toUpperCase());
      if (!vehicle) {
        throw new NotFoundError(`Vehicle with code '${dto.vehicleCode}' not found`, ReservationErrorCode.INVALID_VEHICLE_CODE);
      }

      // Check if another active reservation holds this vehicle
      const activeHolds = state.vehicleReservations.filter(
        r => r.vehicleId === vehicle!.id &&
             r.status === ReservationStatus.CONFIRMED &&
             new Date(r.endTime).getTime() > Date.now()
      );
      if (activeHolds.length > 0 && activeHolds[0].userId !== (dto.userId || 'user-student-1')) {
        throw new ConflictError('Vehicle is currently held by another student', ReservationErrorCode.VEHICLE_NOT_AVAILABLE);
      }
    } else {
      throw new BadRequestError('Either reservationId or vehicleCode must be provided', ReservationErrorCode.INVALID_VEHICLE_CODE);
    }

    // Vehicle condition checks
    if (vehicle.status === VehicleStatus.IN_USE) {
      throw new ConflictError('Vehicle is currently in use', ReservationErrorCode.VEHICLE_ALREADY_IN_USE);
    }
    if (vehicle.status === VehicleStatus.MAINTENANCE) {
      throw new BadRequestError('Vehicle is under maintenance', ReservationErrorCode.VEHICLE_UNDER_MAINTENANCE);
    }
    if (vehicle.currentBatterySoc < 20) {
      throw new BadRequestError(
        `Vehicle battery is too low (${vehicle.currentBatterySoc}%) to start a trip`,
        ReservationErrorCode.VEHICLE_LOW_BATTERY
      );
    }

    const now = new Date();
    const pickupHub = await hubsRepo.findById(vehicle.currentHubId || 'hub-1');
    const destHubId = reservation?.destinationHubId || (pickupHub?.id === 'hub-1' ? 'hub-2' : 'hub-1');
    const destHub = await hubsRepo.findById(destHubId);

    // 1. Transition vehicle to IN_USE
    await vehicleRepo.update(vehicle.id, {
      status: VehicleStatus.IN_USE,
      updatedAt: now,
    });

    // 2. Mark reservation checked in
    if (reservation) {
      await this.vehicleResRepo.update(reservation.id, {
        status: ReservationStatus.CHECKED_IN,
        updatedAt: now,
      });
    }

    // 3. Start a new ongoing trip
    const trip = await tripMockRepo.create({
      userId: reservation?.userId || dto.userId || 'user-student-1',
      vehicleId: vehicle.id,
      reservationId: reservation?.id || `RES-DIRECT-${vehicle.code}`,
      startHubId: pickupHub?.id ?? 'hub-1',
      startParkingSpaceId: vehicle.currentParkingSpaceId || 'parking-1',
      startTime: now,
      startBatterySoc: vehicle.currentBatterySoc,
      endHubId: destHub?.id ?? null,
      status: TripStatus.ONGOING,
    });

    eventBus.emit('trip:started', { trip, vehicle, pickupHub });

    const vehicleType = state.vehicleTypes.find(vt => vt.id === vehicle!.vehicleTypeId);

    return {
      reservationId: reservation?.id ?? trip.reservationId,
      tripId: trip.id,
      vehicle: {
        vehicleId: vehicle.id,
        code: vehicle.code,
        type: vehicleType?.name ?? 'E-Bike',
        battery: vehicle.currentBatterySoc,
        range: Math.round((vehicle.currentBatterySoc / 100) * (vehicleType?.maxRangeKm || 50)),
      },
      pickupHub: {
        hubId: pickupHub?.id ?? 'hub-1',
        name: pickupHub?.name ?? 'Campus Core Hub',
      },
      onArrival: {
        desHub: destHub ? {
          hubId: destHub.id,
          name: destHub.name,
          latitude: destHub.latitude,
          longitude: destHub.longitude,
        } : null,
        parkingSlot: 'P-08',
        estimatedRemainedBattery: Math.max(10, vehicle.currentBatterySoc - 15),
      },
      reservationStatus: 'picked_up',
      pickedUpAt: now.toISOString(),
    };
  }
}

export const reservationService = new ReservationService();
export default reservationService;
