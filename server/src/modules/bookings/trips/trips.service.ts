import { ITripRepository } from './repository/trips.repo.js';
import { tripMockRepo } from './repository/trips.mock.repo.js';
import { vehicleReservationMockRepo } from '../reservations/repository/reservations.mock.repo.js';
import { VehicleMockRepository } from '../../vehicles/vehicles.mock.repository.js';
import { HubsMockRepository } from '../../hubs/repository/hubs.mock.repo.js';
import { state } from '../../../state/memory/state.js';
import { eventBus } from '../../../core/events/EventBus.js';
import { 
  TripStatus, 
  VehicleStatus, 
  ParkingSpaceStatus, 
  ReservationStatus,
  SpaceAllocationType 
} from '@e-mobile-hub/shared/domain/enum';
import { TripErrorCode, HubErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { NotFoundError, BadRequestError } from '../../../core/errors/app.error.js';
import { 
  ActiveTripResponseDto, 
  ReturnChecksResponseDto, 
  ConfirmReturnRequestDto, 
  TripSummaryResponseDto 
} from './trip.dto.js';
import { Trip } from './trip.model.js';

const vehicleRepo = new VehicleMockRepository();
const hubsRepo = new HubsMockRepository();

function calculateDistanceKm(lat1?: number, lon1?: number, lat2?: number, lon2?: number, elapsedMinutes: number = 15): number {
  if (lat1 != null && lon1 != null && lat2 != null && lon2 != null) {
    const R = 6371; // km
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const straightKm = R * c;
    if (straightKm > 0.2) {
      return Math.max(0.2, Math.round(straightKm * 1.3 * 10) / 10);
    }
  }
  // Fallback estimation by time: ~6 km/h = 0.1 km per minute
  return Math.max(0.1, Math.round(elapsedMinutes * 0.1 * 10) / 10);
}

export class TripsService {
  constructor(private readonly repo: ITripRepository = tripMockRepo) {}

  async getActiveTrip(userId: string = 'user-student-1'): Promise<ActiveTripResponseDto | null> {
    const trip = await this.repo.findActiveByUserId(userId);
    if (!trip) return null;

    const reservation = await vehicleReservationMockRepo.findById(trip.reservationId);
    const vehicleId = trip.vehicleId || reservation?.vehicleId;
    const vehicle = vehicleId ? await vehicleRepo.findById(vehicleId) : null;
    const vehicleType = vehicle ? state.vehicleTypes.find(vt => vt.id === vehicle.vehicleTypeId) : null;

    const pickupHub = await hubsRepo.findById(trip.startHubId);
    const destHub = reservation?.destinationHubId ? await hubsRepo.findById(reservation.destinationHubId) : null;

    const elapsedMinutes = Math.max(0, Math.floor((Date.now() - new Date(trip.startTime).getTime()) / 60000));
    // Telemetry estimate: battery drops ~1% every 2 mins
    const batteryUsed = Math.round(elapsedMinutes / 2);
    const currentBattery = Math.max(5, (trip.startBatterySoc ?? 100) - batteryUsed);

    const vehicleTypeName = vehicleType?.name ?? 'E-Vehicle';
    const vehicleCode = vehicle?.code ?? 'EV-001';

    return {
      tripId: trip.id,
      vehicle: {
        id: vehicle?.id ?? 'vehicle-1',
        code: vehicleCode,
        type: vehicleTypeName,
        label: `${vehicleTypeName} ${vehicleCode}`,
        currentBatteryPct: currentBattery,
      },
      startLocation: pickupHub?.name ?? 'Campus Core Hub',
      pickupHub: {
        id: pickupHub?.id ?? trip.startHubId,
        name: pickupHub?.name ?? 'Pickup Hub',
        latitude: pickupHub?.latitude,
        longitude: pickupHub?.longitude,
      },
      destinationHub: destHub ? {
        id: destHub.id,
        name: destHub.name,
        latitude: destHub.latitude,
        longitude: destHub.longitude,
      } : null,
      startTime: new Date(trip.startTime).toISOString(),
      startedAt: new Date(trip.startTime).getTime(),
      elapsedTimeMinutes: elapsedMinutes,
      currentBattery,
      status: trip.status,
    };
  }

  async listTrips(userId?: string, status?: string): Promise<TripSummaryResponseDto[]> {
    let trips: Trip[] = userId ? await this.repo.findByUserId(userId) : await this.repo.findAll();

    if (status) {
      trips = trips.filter(t => t.status === status);
    }

    trips.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const result: TripSummaryResponseDto[] = [];
    for (const trip of trips) {
      const reservation = await vehicleReservationMockRepo.findById(trip.reservationId);
      const vehicleId = trip.vehicleId || reservation?.vehicleId;
      const vehicle = vehicleId ? await vehicleRepo.findById(vehicleId) : null;
      const vehicleType = vehicle ? state.vehicleTypes.find(vt => vt.id === vehicle.vehicleTypeId) : null;

      const pickupHub = await hubsRepo.findById(trip.startHubId);
      const returnHub = trip.endHubId ? await hubsRepo.findById(trip.endHubId) : null;
      const slot = trip.endParkingSpaceId ? state.parkingSpaces.find(p => p.id === trip.endParkingSpaceId) : null;

      const durationMinutes = trip.endTime
        ? Math.max(1, Math.round((new Date(trip.endTime).getTime() - new Date(trip.startTime).getTime()) / 60000))
        : Math.max(0, Math.floor((Date.now() - new Date(trip.startTime).getTime()) / 60000));

      const batteryUsed = trip.endBatterySoc != null
        ? Math.max(0, trip.startBatterySoc - trip.endBatterySoc)
        : Math.max(0, Math.round(durationMinutes / 2));

      result.push({
        tripId: trip.id,
        status: trip.status,
        route: {
          pickUpHub: pickupHub?.name ?? 'Pickup Hub',
          returnHub: returnHub?.name ?? (trip.status === TripStatus.ONGOING ? 'In Progress' : 'Returned'),
          startTime: new Date(trip.startTime).toISOString(),
          endTime: trip.endTime ? new Date(trip.endTime).toISOString() : new Date().toISOString(),
        },
        summary: {
          durationMinutes,
          distanceKm: trip.distanceKm,
          batteryUsedPct: batteryUsed,
          vehicleId: vehicle?.code ?? 'EV-001',
        },
        pickupHub: {
          id: pickupHub?.id ?? trip.startHubId,
          name: pickupHub?.name ?? 'Pickup Hub',
        },
        returnHub: {
          id: returnHub?.id ?? trip.endHubId ?? '',
          name: returnHub?.name ?? 'Return Hub',
        },
        vehicle: {
          id: vehicle?.id ?? 'vehicle-1',
          code: vehicle?.code ?? 'EV-001',
          label: `${vehicleType?.name ?? 'Vehicle'} ${vehicle?.code ?? ''}`.trim(),
        },
        slot: slot?.slotNumber ?? null,
        durationMinutes,
        distanceKm: trip.distanceKm,
        batteryUsed,
        startedAt: new Date(trip.startTime).getTime(),
        endedAt: trip.endTime ? new Date(trip.endTime).getTime() : Date.now(),
      });
    }

    return result;
  }

  async getTripById(tripId: string): Promise<TripSummaryResponseDto> {
    const trip = await this.repo.findById(tripId);
    if (!trip) {
      throw new NotFoundError(`Trip with ID '${tripId}' not found`, TripErrorCode.TRIP_NOT_FOUND);
    }

    const reservation = await vehicleReservationMockRepo.findById(trip.reservationId);
    const vehicleId = trip.vehicleId || reservation?.vehicleId;
    const vehicle = vehicleId ? await vehicleRepo.findById(vehicleId) : null;
    const vehicleType = vehicle ? state.vehicleTypes.find(vt => vt.id === vehicle.vehicleTypeId) : null;

    const pickupHub = await hubsRepo.findById(trip.startHubId);
    const returnHub = trip.endHubId ? await hubsRepo.findById(trip.endHubId) : null;
    const slot = trip.endParkingSpaceId ? state.parkingSpaces.find(p => p.id === trip.endParkingSpaceId) : null;

    const durationMinutes = trip.endTime
      ? Math.max(1, Math.round((new Date(trip.endTime).getTime() - new Date(trip.startTime).getTime()) / 60000))
      : Math.max(0, Math.floor((Date.now() - new Date(trip.startTime).getTime()) / 60000));

    const batteryUsed = trip.endBatterySoc != null
      ? Math.max(0, trip.startBatterySoc - trip.endBatterySoc)
      : Math.max(0, Math.round(durationMinutes / 2));

    return {
      tripId: trip.id,
      status: trip.status,
      route: {
        pickUpHub: pickupHub?.name ?? 'Campus Core Hub',
        returnHub: returnHub?.name ?? 'Campus Core Hub',
        startTime: new Date(trip.startTime).toISOString(),
        endTime: trip.endTime ? new Date(trip.endTime).toISOString() : new Date().toISOString(),
      },
      summary: {
        durationMinutes,
        distanceKm: trip.distanceKm,
        batteryUsedPct: batteryUsed,
        vehicleId: vehicle?.code ?? 'EV-001',
      },
      pickupHub: {
        id: pickupHub?.id ?? trip.startHubId,
        name: pickupHub?.name ?? 'Pickup Hub',
      },
      returnHub: {
        id: returnHub?.id ?? trip.endHubId ?? '',
        name: returnHub?.name ?? 'Return Hub',
      },
      vehicle: {
        id: vehicle?.id ?? 'vehicle-1',
        code: vehicle?.code ?? 'EV-001',
        label: `${vehicleType?.name ?? 'Vehicle'} ${vehicle?.code ?? ''}`.trim(),
      },
      slot: slot?.slotNumber ?? null,
      durationMinutes,
      distanceKm: trip.distanceKm,
      batteryUsed,
      startedAt: new Date(trip.startTime).getTime(),
      endedAt: trip.endTime ? new Date(trip.endTime).getTime() : Date.now(),
    };
  }

  async checkReturnConditions(tripId: string, requestedHubId?: string): Promise<ReturnChecksResponseDto> {
    const trip = await this.repo.findById(tripId);
    if (!trip) {
      throw new NotFoundError(`Trip with ID '${tripId}' not found`, TripErrorCode.TRIP_NOT_FOUND);
    }

    if (trip.status !== TripStatus.ONGOING) {
      throw new BadRequestError(`Trip is already ${trip.status}`, TripErrorCode.TRIP_NOT_ONGOING);
    }

    const reservation = await vehicleReservationMockRepo.findById(trip.reservationId);
    const targetHubId = requestedHubId || trip.endHubId || reservation?.destinationHubId || trip.startHubId;

    const returnHub = await hubsRepo.findById(targetHubId);
    if (!returnHub) {
      throw new NotFoundError(`Return Hub '${targetHubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    // Check available parking spaces at target hub (shared vehicles can park in SHARED_ONLY or FLEXIBLE)
    const availableBays = state.parkingSpaces.filter(
      p => p.hubId === returnHub.id &&
           p.status === ParkingSpaceStatus.AVAILABLE &&
           p.allocationType !== SpaceAllocationType.PRIVATE_ONLY
    );

    const isWithinReturnZone = true; // Simulated geofence check within return zone
    const isParkingSpaceAvailable = availableBays.length > 0;
    const assignedParkingSlot = isParkingSpaceAvailable ? availableBays[0].slotNumber : null;
    const assignedParkingSpaceId = isParkingSpaceAvailable ? availableBays[0].id : null;
    const isVehicleLocked = true; // Lock sensor verified
    const isReadyToReturn = isWithinReturnZone && isParkingSpaceAvailable && isVehicleLocked;

    const allHubs = await hubsRepo.findAll();

    return {
      isWithinReturnZone,
      returnHubId: returnHub.id,
      returnHubName: returnHub.name,
      isParkingSpaceAvailable,
      assignedParkingSlot,
      assignedParkingSpaceId,
      isVehicleLocked,
      isReadyToReturn,
      hubs: allHubs.map(h => ({ id: h.id, name: h.name })),
    };
  }

  async confirmReturn(tripId: string, dto: ConfirmReturnRequestDto): Promise<TripSummaryResponseDto> {
    const trip = await this.repo.findById(tripId);
    if (!trip) {
      throw new NotFoundError(`Trip with ID '${tripId}' not found`, TripErrorCode.TRIP_NOT_FOUND);
    }

    if (trip.status !== TripStatus.ONGOING) {
      throw new BadRequestError(`Trip is not in ONGOING status (current: ${trip.status})`, TripErrorCode.TRIP_NOT_ONGOING);
    }

    const returnHub = await hubsRepo.findById(dto.returnHubId);
    if (!returnHub) {
      throw new NotFoundError(`Return Hub with ID '${dto.returnHubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    // Determine parking slot to allocate
    let chosenSpace = null;
    if (dto.parkingSlot || dto.parkingSpaceId) {
      chosenSpace = state.parkingSpaces.find(
        p => p.hubId === returnHub.id &&
             (p.slotNumber === dto.parkingSlot || p.id === dto.parkingSlot || p.id === dto.parkingSpaceId) &&
             p.status === ParkingSpaceStatus.AVAILABLE
      );
    }

    if (!chosenSpace) {
      // Pick first available shared or flexible slot
      chosenSpace = state.parkingSpaces.find(
        p => p.hubId === returnHub.id &&
             p.status === ParkingSpaceStatus.AVAILABLE &&
             p.allocationType !== SpaceAllocationType.PRIVATE_ONLY
      );
    }

    if (!chosenSpace) {
      throw new BadRequestError(
        `No available parking spaces at hub '${returnHub.name}'`,
        TripErrorCode.NO_PARKING_AVAILABLE
      );
    }

    const now = new Date();
    const elapsedMinutes = Math.max(1, Math.round((now.getTime() - new Date(trip.startTime).getTime()) / 60000));
    const pickupHub = await hubsRepo.findById(trip.startHubId);
    const distanceKm = calculateDistanceKm(
      pickupHub?.latitude,
      pickupHub?.longitude,
      returnHub.latitude,
      returnHub.longitude,
      elapsedMinutes
    );

    const batteryUsed = Math.min(trip.startBatterySoc, Math.max(2, Math.round(elapsedMinutes / 2)));
    const endBatterySoc = Math.max(5, trip.startBatterySoc - batteryUsed);

    // 1. Mark parking space occupied
    chosenSpace.status = ParkingSpaceStatus.OCCUPIED;
    chosenSpace.updatedAt = now;

    // 2. Update Vehicle status and location
    const reservation = await vehicleReservationMockRepo.findById(trip.reservationId);
    const vehicleId = trip.vehicleId || reservation?.vehicleId;
    let vehicle = null;
    if (vehicleId) {
      vehicle = await vehicleRepo.update(vehicleId, {
        status: VehicleStatus.AVAILABLE,
        currentHubId: returnHub.id,
        currentParkingSpaceId: chosenSpace.id,
        currentBatterySoc: endBatterySoc,
        totalDistanceKm: ((await vehicleRepo.findById(vehicleId))?.totalDistanceKm || 0) + distanceKm,
      });
    }

    // 3. Mark reservation completed
    if (reservation) {
      await vehicleReservationMockRepo.update(reservation.id, {
        status: ReservationStatus.COMPLETED,
        updatedAt: now,
      });
    }

    // 4. Update Trip to COMPLETED
    const updatedTrip = await this.repo.update(trip.id, {
      status: TripStatus.COMPLETED,
      endHubId: returnHub.id,
      endParkingSpaceId: chosenSpace.id,
      endTime: now,
      distanceKm,
      endBatterySoc,
    });

    // 5. Emit EventBus notifications
    eventBus.emit('trip:completed', { trip: updatedTrip, vehicle, returnHub });
    eventBus.emit('vehicle:updated', vehicle);

    const vehicleType = vehicle ? state.vehicleTypes.find(vt => vt.id === vehicle.vehicleTypeId) : null;

    return {
      tripId: trip.id,
      status: TripStatus.COMPLETED,
      route: {
        pickUpHub: pickupHub?.name ?? 'Pickup Hub',
        returnHub: returnHub.name,
        startTime: new Date(trip.startTime).toISOString(),
        endTime: now.toISOString(),
      },
      summary: {
        durationMinutes: elapsedMinutes,
        distanceKm,
        batteryUsedPct: batteryUsed,
        vehicleId: vehicle?.code ?? 'EV-001',
      },
      pickupHub: {
        id: pickupHub?.id ?? trip.startHubId,
        name: pickupHub?.name ?? 'Pickup Hub',
      },
      returnHub: {
        id: returnHub.id,
        name: returnHub.name,
      },
      vehicle: {
        id: vehicle?.id ?? 'vehicle-1',
        code: vehicle?.code ?? 'EV-001',
        label: `${vehicleType?.name ?? 'Vehicle'} ${vehicle?.code ?? ''}`.trim(),
      },
      slot: chosenSpace.slotNumber,
      durationMinutes: elapsedMinutes,
      distanceKm,
      batteryUsed,
      startedAt: new Date(trip.startTime).getTime(),
      endedAt: now.getTime(),
    };
  }

  async notifyHubFull(tripId: string, hubId: string): Promise<{ success: boolean; message: string }> {
    const hub = await hubsRepo.findById(hubId);
    eventBus.emit('hub:fullAlert', { tripId, hubId, hubName: hub?.name });
    return {
      success: true,
      message: `Hub operator has been informed that ${hub?.name ?? 'Hub'} has no available parking.`,
    };
  }
}

export const tripsService = new TripsService();
export default tripsService;

