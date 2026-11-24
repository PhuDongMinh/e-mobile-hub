import { ApiError } from './client.ts';
import type { StudentSession } from './session.ts';
import { isRecord } from '../config.ts';
import { categories, type Category } from '../journeys/ride-config.ts';

export function object(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new ApiError('contract');
  return value;
}
export function text(row: Record<string, unknown>, key: string): string {
  if (typeof row[key] !== 'string' || !row[key].trim()) throw new ApiError('contract');
  return row[key];
}
function number(row: Record<string, unknown>, key: string): number {
  if (typeof row[key] !== 'number' || !Number.isFinite(row[key]) || row[key] < 0) throw new ApiError('contract');
  return row[key];
}
function bool(row: Record<string, unknown>, key: string): boolean {
  if (typeof row[key] !== 'boolean') throw new ApiError('contract');
  return row[key];
}
export interface Hub { id: string; name: string; status: string }
export interface Vehicle {
  id: string; code: string; category: Category; status: string;
  currentHubId: string | null; currentParkingSpaceId: string | null;
}
export interface Hold {
  id: string; vehicleId: string; code: string; userId: string; status: string;
  pickupHubId: string; destinationHubId: string; heldUntil: number; createdAt: number;
}
export interface ActiveTrip {
  id: string; vehicleId: string; pickupHubId: string; destinationHubId: string; startedAt: number;
}
export interface TripSummary {
  id: string; vehicleId: string; status: string; returnHubId: string;
  startedAt: number | null; endedAt: number | null;
}
export interface Arrival { state: 'PENDING' | 'MOVING' | 'ARRIVED'; progress: number }
export interface ReturnCheck { hubId: string; ready: boolean; parking: boolean; spaceId: string | null }
export interface Slot { id: string; hubId: string; category: string; allocation: string; status: string }

function vehicle(data: unknown): Vehicle {
  const row = object(data);
  const category = text(row, 'category') as Category;
  if (!categories.includes(category)) throw new ApiError('contract');
  return { id: text(row, 'id'), code: text(row, 'code'), category, status: text(row, 'status'),
    currentHubId: row.currentHubId == null ? null : text(row, 'currentHubId'),
    currentParkingSpaceId: row.currentParkingSpaceId == null ? null : text(row, 'currentParkingSpaceId') };
}
function date(row: Record<string, unknown>, key: string): number {
  const value = Date.parse(text(row, key));
  if (!Number.isFinite(value)) throw new ApiError('contract');
  return value;
}
export class RideApi {
  constructor(readonly session: StudentSession) {}
  sessionRequestBudget(): number { return 12 * this.session.requestTimeoutMs; }
  private hold = (data: unknown): Hold => {
    const row = object(data);
    if (text(row, 'userId') !== this.session.account.id) throw new ApiError('identity');
    return { id: text(row, 'reservationId'), vehicleId: text(object(row.vehicle), 'id'),
      code: text(object(row.vehicle), 'code'), userId: text(row, 'userId'), status: text(row, 'status'),
      pickupHubId: text(object(row.pickupHub), 'id'), destinationHubId: text(object(row.destinationHub), 'id'),
      heldUntil: date(row, 'heldUntil'), createdAt: date(row, 'createdAt') };
  };
  hubs(): Hub[] {
    return this.session.get('/hubs', 'hubs.list', (data) => {
      if (!Array.isArray(data)) throw new ApiError('contract');
      return data.map((value) => { const row = object(value);
        return { id: text(row, 'id'), name: text(row, 'name'), status: text(row, 'status') }; });
    });
  }
  vehicles(hubId: string): Vehicle[] {
    return this.session.get('/hubs/' + encodeURIComponent(hubId) + '/vehicles', 'hubs.vehicles', (data) => {
      const row = object(data);
      if (text(object(row.hub), 'id') !== hubId || !Array.isArray(row.vehicles)) throw new ApiError('contract');
      return row.vehicles.map((data) => ({ ...vehicle(data), currentHubId: hubId }));
    });
  }
  detail(id: string, destination?: string): Vehicle & { distanceKm: number; sufficient: boolean } {
    return this.session.get('/vehicles/' + encodeURIComponent(id) +
      (destination ? '?destinationHubId=' + encodeURIComponent(destination) : ''), 'vehicles.detail', (data) => {
        const row = object(data);
        if (text(row, 'id') !== id) throw new ApiError('identity');
        const estimate = destination ? object(row.tripEstimate) : null;
        if (estimate && text(estimate, 'destinationHubId') !== destination) throw new ApiError('contract');
        return { ...vehicle(row), distanceKm: estimate ? number(estimate, 'estimatedDistanceKm') : 0,
          sufficient: estimate ? bool(estimate, 'isBatterySufficient') : true };
      });
  }
  holds(): Hold[] { return this.session.pages('/vehicles/reservations?status=all', 'vehicles.reservations', this.hold); }
  holdDetail(id: string): Hold {
    return this.session.get('/vehicles/reservations/' + encodeURIComponent(id), 'vehicles.reservation', (data) => {
      const hold = this.hold(data);
      if (hold.id !== id) throw new ApiError('identity');
      return hold;
    });
  }
  reserve(vehicleId: string, pickupHubId: string, destinationHubId: string): Hold {
    return this.session.write('POST', '/vehicles/reservations', 'vehicles.reserve',
      { vehicleId, pickupHubId, destinationHubId }, this.hold);
  }
  pickup(hold: Hold): string {
    return this.session.write('POST', '/vehicles/pickup', 'vehicles.pickup', {
      reservationId: hold.id, vehicleCode: hold.code, destinationHubId: hold.destinationHubId,
    }, (data) => {
      const row = object(data);
      if (text(row, 'reservationId') !== hold.id || text(object(row.vehicle), 'id') !== hold.vehicleId ||
        text(object(row.pickupHub), 'id') !== hold.pickupHubId ||
        text(object(row.destinationHub), 'id') !== hold.destinationHubId ||
        row.reservationStatus !== 'CHECKED_IN' || row.mode !== 'reservedPickup') throw new ApiError('contract');
      return text(row, 'tripId');
    });
  }
  cancel(hold: Hold): void {
    this.session.write('PATCH', '/vehicles/reservations/' + encodeURIComponent(hold.id) + '/cancel',
      'vehicles.cancel', {}, (data) => {
        const row = object(data);
        if (row.reservationId !== hold.id || row.vehicleId !== hold.vehicleId || row.status !== 'CANCELLED') throw new ApiError('contract');
      });
  }
  active(): ActiveTrip | null {
    return this.session.get('/trips/active', 'trips.active', (data) => {
      if (data === null) return null;
      const row = object(data);
      if (row.status !== 'ONGOING') throw new ApiError('contract');
      return { id: text(row, 'tripId'), vehicleId: text(object(row.vehicle), 'id'),
        pickupHubId: text(object(row.pickupHub), 'id'), destinationHubId: text(object(row.destinationHub), 'id'),
        startedAt: number(row, 'startedAt') };
    });
  }
  summary(id: string): TripSummary {
    return this.session.get('/trips/' + encodeURIComponent(id), 'trips.detail', (data) => {
      const trip = this.tripSummary(data);
      if (trip.id !== id) throw new ApiError('identity');
      return trip;
    });
  }
  private tripSummary(data: unknown): TripSummary {
    const row = object(data);
    return { id: text(row, 'tripId'), vehicleId: text(object(row.vehicle), 'id'),
      status: text(row, 'status'), returnHubId: text(object(row.returnHub), 'id'),
      startedAt: row.startedAt == null ? null : number(row, 'startedAt'),
      endedAt: row.endedAt == null ? null : number(row, 'endedAt') };
  }
  /** Trạng thái iot-simulator báo về qua backend; chỉ ARRIVED mới được trả xe. */
  arrival(tripId: string): Arrival {
    return this.session.get('/tracking/trips/' + encodeURIComponent(tripId) + '/status', 'tracking.status', (data) => {
      const row = object(data);
      const state = text(row, 'state');
      if (text(row, 'tripId') !== tripId) throw new ApiError('identity');
      if (state !== 'PENDING' && state !== 'MOVING' && state !== 'ARRIVED') throw new ApiError('contract');
      return { state, progress: number(row, 'progress') };
    });
  }
  returnCheck(tripId: string, hubId: string): ReturnCheck {
    return this.session.get('/trips/' + encodeURIComponent(tripId) + '/return-checks?hubId=' + encodeURIComponent(hubId),
      'trips.return_checks', (data) => {
        const row = object(data);
        if (text(row, 'returnHubId') !== hubId) throw new ApiError('contract');
        const ready = bool(row, 'isReadyToReturn');
        const parking = bool(row, 'isParkingSpaceAvailable');
        const zone = bool(row, 'isWithinReturnZone');
        const locked = bool(row, 'isVehicleLocked');
        const spaceId = row.assignedParkingSpaceId == null ? null : text(row, 'assignedParkingSpaceId');
        if (ready !== (parking && zone && locked) || (parking && !spaceId)) throw new ApiError('contract');
        return { hubId, ready, parking, spaceId };
      });
  }
  returnTrip(id: string, hubId: string, spaceId: string): TripSummary {
    return this.session.write('POST', '/trips/' + encodeURIComponent(id) + '/return', 'trips.return',
      { returnHubId: hubId, parkingSpaceId: spaceId }, (data) => this.tripSummary(data));
  }
  slots(hubId: string): Slot[] {
    return this.session.get('/parking/slots?hubId=' + encodeURIComponent(hubId) + '&includeCharging=true',
      'parking.slots', (data) => {
        if (!Array.isArray(data)) throw new ApiError('contract');
        return data.map((value) => { const row = object(value);
          return { id: text(row, 'id'), hubId: text(row, 'hubId'), category: text(row, 'allowedVehicleType'),
            allocation: text(row, 'allocationType'), status: text(row, 'status') }; });
      });
  }
}
