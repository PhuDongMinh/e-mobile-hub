import { sleep } from 'k6';
import { ambiguous, ApiError } from '../api/client.ts';
import { RideApi, type Hold, type Vehicle } from '../api/ride.ts';
// ADDED: Import SimulatorClock so ride think/travel waits scale with server clock speed
import { SimulatorClock } from '../clock.ts';
import { choose, chooseCategory, type Category, type RideConfig } from './ride-config.ts';

export type RideOutcome = 'completed' | 'cancelled' | 'rejected' | 'no_vehicle' |
  'skipped_busy' | 'insufficient_time' | 'blocked_return' | 'uncertain' | 'failed';
export interface RideResult {
  outcome: RideOutcome; reason: string; stage: string;
  vehicleId: string | null; reservationId: string | null; tripId: string | null;
  pickupHubId: string | null; destinationHubId: string | null;
  startedAt?: number | null; endedAt?: number | null;
  vehicleCategory?: Category;
}
class Stop extends Error {
  constructor(readonly outcome: RideOutcome, readonly reason: string) { super(reason); }
}
/** One real-time journey per VU. No global scheduler or shared mutable fleet. */
export class RideJourney {
  private result: RideResult = { outcome: 'failed', reason: 'NOT_FINISHED', stage: 'initializing',
    vehicleId: null, reservationId: null, tripId: null, pickupHubId: null, destinationHubId: null };
  constructor(private readonly api: RideApi, private readonly config: RideConfig,
    private readonly remainingMs: () => number, private readonly runId: string, private readonly step?: number,
    private readonly clock: SimulatorClock = new SimulatorClock()) {}

  private progress(stage: string, extra: Record<string, unknown> = {}): void {
    this.result.stage = stage;
    console.log(JSON.stringify({ event: 'ride.progress', runId: this.runId,
      accountId: this.api.session.account.id, step: this.step, at: this.clock.nowMs(), stage, vehicleId: this.result.vehicleId,
      reservationId: this.result.reservationId, tripId: this.result.tripId,
      pickupHubId: this.result.pickupHubId, destinationHubId: this.result.destinationHubId,
      vehicleCategory: this.result.vehicleCategory, ...extra }));
  }
  private assert(value: unknown, code: string): asserts value {
    if (!value) throw new ApiError('contract', null, code, this.result.stage);
  }
  private think(): void {
    const [min, max] = this.config.thinkTimeSeconds;
    // CHANGED: Scale simulated think delay by server clock speed
    this.clock.sleepSimSeconds(min + Math.random() * (max - min));
  }
  private reconcile<T>(read: () => T | null): T {
    this.progress('reconciling', { operation: this.result.stage });
    for (let attempt = 0; attempt < this.config.reconcileAttempts; attempt += 1) {
      // Include a settling interval: a timed-out write can still be committing.
      sleep(this.config.reconcileDelaySeconds);
      try {
        const value = read();
        if (value !== null) return value;
      } catch (error) {
        if (!(error instanceof ApiError) || ['identity', 'contract'].includes(error.kind)) throw error;
      }
    }
    throw new Stop('uncertain', 'WRITE_RESULT_NOT_PROVEN');
  }
  private verifyHold(hold: Hold, vehicle: Vehicle, status: string): void {
    this.assert(hold.vehicleId === vehicle.id && hold.code === vehicle.code &&
      hold.pickupHubId === this.result.pickupHubId && hold.destinationHubId === this.result.destinationHubId &&
      hold.status === status, 'HOLD_MISMATCH');
  }
  private cancel(hold: Hold): void {
    this.progress('cancelling');
    try { this.api.cancel(hold); } catch (error) {
      if (!ambiguous(error)) throw error;
      this.reconcile(() => this.api.holdDetail(hold.id).status === 'CANCELLED' ? true : null);
    }
    const saved = this.api.holdDetail(hold.id);
    this.assert(saved.id === hold.id && saved.vehicleId === hold.vehicleId && saved.status === 'CANCELLED',
      'CANCEL_NOT_PERSISTED');
    this.assert(this.api.active() === null, 'TRIP_AFTER_CANCEL');
    const active = this.api.session.synchronize();
    this.assert(!active.vehicleReservations.some((row) => row.id === hold.id), 'CANCEL_HOLD_NOT_RELEASED');
    const vehicle = this.api.detail(hold.vehicleId);
    // A new claimant is possible; without evidence of that claimant we cannot prove release.
    if (vehicle.status !== 'AVAILABLE') throw new Stop('uncertain', 'CANCEL_RELEASE_NOT_OBSERVED');
    this.assert(vehicle.currentHubId === hold.pickupHubId && vehicle.currentParkingSpaceId !== null,
      'CANCEL_VEHICLE_LOCATION_MISMATCH');
    this.progress('cancelled', { observedVehicleStatus: vehicle.status });
  }

  /**
   * The agent never decides arrival itself: it polls the tracking status that the IoT simulator
   * feeds through the backend, and may return only after the simulator reports `trip.arrived`.
   */
  private waitForArrival(tripId: string, reserveMs: number): void {
    let lastState = '';
    for (;;) {
      const arrival = this.api.arrival(tripId);
      if (arrival.state === 'ARRIVED') { this.progress('arrived'); return; }
      if (arrival.state !== lastState) {
        lastState = arrival.state;
        this.progress('travelling', { trackingState: arrival.state, routeProgress: arrival.progress });
      }
      if (this.remainingMs() < this.config.arrivalPollSeconds * 1000 + reserveMs) {
        throw new Stop('blocked_return', 'ARRIVAL_NOT_REPORTED');
      }
      // CHANGED: Scale arrival polling interval by accelerated clock speed (floor 0.25s real time)
      sleep(Math.max(0.25, this.config.arrivalPollSeconds / this.clock.speed));
    }
  }

  run(): RideResult {
    try {
      this.execute();
      this.result.outcome = 'completed';
      this.result.reason = 'RETURN_VERIFIED';
    } catch (error) {
      if (error instanceof Stop) {
        this.result.outcome = error.outcome; this.result.reason = error.reason;
      } else {
        this.result.outcome = 'failed';
        const safe = error instanceof ApiError ? error : new ApiError('contract');
        this.result.reason = safe.code ?? safe.kind;
        console.error(JSON.stringify({ event: 'ride.error', runId: this.runId,
          accountId: this.api.session.account.id, ...this.result,
          kind: safe.kind, status: safe.status, operation: safe.operation }));
      }
    }
    return this.result;
  }

  private execute(): void {
    const state = this.api.session.snapshot;
    this.assert(state !== null, 'SESSION_NOT_SYNCHRONIZED');
    if (state.trip || state.vehicleReservations.length || state.parkingReservations.length || state.chargingReservations.length) {
      throw new Stop('skipped_busy', 'EXISTING_SESSION_PRESERVED');
    }
    const hubs = this.api.hubs().filter((hub) => hub.status === 'ACTIVE');
    for (const weights of [this.config.pickupHubWeights, this.config.destinationHubWeights]) {
      this.assert(Object.keys(weights).every((id) => hubs.some((hub) => hub.id === id)), 'UNKNOWN_WEIGHTED_HUB');
    }
    const cancellation = Math.random() < this.config.cancelProbability;
    const category = chooseCategory(this.config.vehicleCategoryWeights);
    this.result.vehicleCategory = category;
    let selected: (Vehicle & { distanceKm: number; sufficient: boolean }) | undefined;
    for (let attempt = 0; attempt < this.config.selectionAttempts; attempt += 1) {
      this.progress('searching');
      const pickup = choose(hubs, this.config.pickupHubWeights);
      const destination = choose(hubs.filter((hub) => hub.id !== pickup?.id), this.config.destinationHubWeights);
      if (!pickup || !destination) throw new Stop('no_vehicle', 'NO_ELIGIBLE_ROUTE');
      this.result.pickupHubId = pickup.id; this.result.destinationHubId = destination.id;
      const vehicles = this.api.vehicles(pickup.id)
        .filter((row) => row.status === 'AVAILABLE' && row.category === category)
        .slice(0, this.config.vehicleLimit);
      const candidate = vehicles[Math.floor(Math.random() * vehicles.length)];
      if (!candidate) { this.think(); continue; }
      const detail = this.api.detail(candidate.id, destination.id);
      this.assert(detail.id === candidate.id && detail.code === candidate.code, 'VEHICLE_IDENTITY_MISMATCH');
      this.assert(detail.category === category, 'VEHICLE_CATEGORY_MISMATCH');
      if (detail.status !== 'AVAILABLE' || detail.currentHubId !== pickup.id || !detail.sufficient) continue;
      selected = detail;
      break;
    }
    if (!selected) throw new Stop('no_vehicle', 'NO_ELIGIBLE_VEHICLE');
    const vehicle = selected;
    this.result.vehicleId = vehicle.id;
    const travelSeconds = vehicle.distanceKm / this.config.speedKmh[vehicle.category] * 3600;
    this.assert(Number.isFinite(travelSeconds) && travelSeconds > 0, 'INVALID_TRAVEL_ESTIMATE');
    // Leave room for final API reads. Never shorten physical travel to fit a test budget.
    const requestMs = this.api.sessionRequestBudget();
    if (this.remainingMs() < (cancellation ? 0 : travelSeconds * 1000) +
      this.config.thinkTimeSeconds[1] * 4000 + requestMs) throw new Stop('insufficient_time', 'TRAVEL_EXCEEDS_RUN_BUDGET');
    this.think();
    this.progress('reserving');
    const dispatchedAt = Date.now();
    let hold: Hold;
    try {
      hold = this.api.reserve(vehicle.id, this.result.pickupHubId!, this.result.destinationHubId!);
    } catch (error) {
      if (ambiguous(error)) {
        hold = this.reconcile(() => {
          const matches = this.api.holds().filter((row) => row.vehicleId === vehicle.id &&
            row.pickupHubId === this.result.pickupHubId && row.destinationHubId === this.result.destinationHubId &&
            row.createdAt >= dispatchedAt - 2000 && row.status === 'CONFIRMED');
          this.assert(matches.length <= 1, 'MULTIPLE_MATCHING_HOLDS');
          return matches[0] ?? null;
        });
      } else if (error instanceof ApiError &&
        ((error.status === 409 && error.code === 'VEHICLE_NOT_AVAILABLE') ||
          (error.status === 400 && error.code === 'VEHICLE_LOW_BATTERY'))) {
        throw new Stop('rejected', error.code!);
      } else throw error;
    }
    this.result.reservationId = hold.id;
    this.verifyHold(hold, vehicle, 'CONFIRMED');
    this.verifyHold(this.api.holdDetail(hold.id), vehicle, 'CONFIRMED');
    this.progress('reserved');
    this.think();
    if (cancellation) { this.cancel(hold); throw new Stop('cancelled', 'CANCEL_VERIFIED'); }
    if (Date.now() >= hold.heldUntil) {
      const expired = this.api.holdDetail(hold.id);
      if (expired.status !== 'EXPIRED') throw new Stop('uncertain', 'HOLD_EXPIRY_NOT_PROVEN');
      throw new Stop('rejected', 'RESERVATION_EXPIRED');
    }
    this.progress('picking_up');
    let tripId: string;
    try { tripId = this.api.pickup(hold); } catch (error) {
      if (error instanceof ApiError && error.status === 400 &&
        ['VEHICLE_LOW_BATTERY', 'RESERVATION_EXPIRED'].includes(error.code ?? '')) {
        const saved = this.api.holdDetail(hold.id);
        if (saved.status === 'CONFIRMED') this.cancel(hold);
        else this.assert(saved.status === 'EXPIRED', 'REJECTED_PICKUP_HOLD_MISMATCH');
        throw new Stop('rejected', error.code!);
      }
      if (!ambiguous(error)) throw error;
      tripId = this.reconcile(() => {
        const trip = this.api.active();
        if (!trip) return null;
        this.assert(trip.vehicleId === vehicle.id && trip.pickupHubId === hold.pickupHubId &&
          trip.destinationHubId === hold.destinationHubId && trip.startedAt >= dispatchedAt - 2000,
        'PICKUP_TRIP_MISMATCH');
        return this.api.holdDetail(hold.id).status === 'CHECKED_IN' ? trip.id : null;
      });
    }
    this.result.tripId = tripId;
    const savedTrip = this.api.active();
    this.assert(savedTrip?.id === tripId && savedTrip.vehicleId === vehicle.id &&
      savedTrip.pickupHubId === hold.pickupHubId && savedTrip.destinationHubId === hold.destinationHubId,
    'PICKUP_NOT_PERSISTED');
    this.verifyHold(this.api.holdDetail(hold.id), vehicle, 'CHECKED_IN');
    const ridingVehicle = this.api.detail(vehicle.id);
    this.assert(ridingVehicle.status === 'IN_USE' && ridingVehicle.currentHubId === null &&
      ridingVehicle.currentParkingSpaceId === null, 'PICKUP_RESOURCE_NOT_RELEASED');
    // CHANGED: Preserve origin/dev IoT arrival polling while logging active clockSpeed
    this.progress('travelling', { distanceKm: vehicle.distanceKm, travelSeconds, clockSpeed: this.clock.speed });
    this.waitForArrival(tripId, requestMs);
    this.think();
    for (let attempt = 0; attempt < this.config.returnAttempts; attempt += 1) {
      this.progress('checking_return', { attempt: attempt + 1 });
      const check = this.api.returnCheck(tripId, hold.destinationHubId);
      if (!check.ready) {
        if (check.parking) throw new Stop('blocked_return', 'RETURN_CONDITIONS_NOT_MET');
        sleep(this.config.reconcileDelaySeconds);
        continue;
      }
      const slot = this.api.slots(hold.destinationHubId).find((row) => row.id === check.spaceId);
      this.assert(slot && slot.hubId === hold.destinationHubId && slot.category === vehicle.category &&
        ['SHARED_ONLY', 'FLEXIBLE'].includes(slot.allocation), 'INCOMPATIBLE_RETURN_SPACE');
      this.progress('returning', { parkingSpaceId: check.spaceId });
      try {
        const returned = this.api.returnTrip(tripId, hold.destinationHubId, check.spaceId!);
        this.assert(returned.id === tripId && returned.vehicleId === vehicle.id &&
          returned.status === 'COMPLETED' && returned.returnHubId === hold.destinationHubId, 'RETURN_RESPONSE_MISMATCH');
      } catch (error) {
        if (ambiguous(error)) {
          this.reconcile(() => this.api.summary(tripId).status === 'COMPLETED' ? true : null);
        } else if (error instanceof ApiError && [400, 409].includes(error.status ?? 0) &&
          error.code === 'NO_PARKING_AVAILABLE') { sleep(this.config.reconcileDelaySeconds); continue; }
        else throw error;
      }
      const saved = this.api.summary(tripId);
      this.assert(saved.id === tripId && saved.vehicleId === vehicle.id &&
        saved.status === 'COMPLETED' && saved.returnHubId === hold.destinationHubId, 'RETURN_NOT_PERSISTED');
      this.verifyHold(this.api.holdDetail(hold.id), vehicle, 'COMPLETED');
      this.assert(this.api.active() === null, 'TRIP_STILL_ONGOING_AFTER_RETURN');
      const returnedVehicle = this.api.detail(vehicle.id);
      if (!['AVAILABLE', 'CHARGING'].includes(returnedVehicle.status)) {
        throw new Stop('uncertain', 'RETURN_RELEASE_NOT_OBSERVED');
      }
      this.assert(returnedVehicle.currentHubId === hold.destinationHubId &&
        returnedVehicle.currentParkingSpaceId !== null, 'RETURN_VEHICLE_LOCATION_MISMATCH');
      const bay = this.api.slots(hold.destinationHubId).find((row) => row.id === returnedVehicle.currentParkingSpaceId);
      this.assert(bay && bay.category === vehicle.category && bay.status === 'OCCUPIED', 'RETURN_ALLOCATION_MISMATCH');
      this.progress('returned', { observedVehicleStatus: returnedVehicle.status });
      this.result.startedAt = saved.startedAt;
      this.result.endedAt = saved.endedAt;
      return;
    }
    throw new Stop('blocked_return', 'NO_PARKING_AVAILABLE');
  }
}
