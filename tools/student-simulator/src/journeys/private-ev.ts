import { sleep } from 'k6';
import { ambiguous, ApiError } from '../api/client.ts';
import { PrivateEvApi, type Booking, type IncidentTarget, type Window } from '../api/private-ev.ts';
import { RideApi } from '../api/ride.ts';
// ADDED: Import SimulatorClock so booking timestamps & waits align with server accelerated clock
import { SimulatorClock } from '../clock.ts';
import type { MixedConfig, Variant } from './mixed-config.ts';
import type {Category} from './ride-config.ts';

export type PrivateOutcome = 'completed' | 'cancelled' | 'no_show' | 'unavailable' | 'rejected' |
  'insufficient_time' | 'unfinished' | 'uncertain' | 'failed';
export interface PrivateResult {
  outcome: PrivateOutcome;
  reason: string;
  booking: Booking | null;
  target?: IncidentTarget;
}

class Stop extends Error {
  constructor(readonly outcome: PrivateOutcome, readonly reason: string) { super(reason); }
}
const capacityCodes = new Set([
  'PARKING_SLOT_UNAVAILABLE', 'PARKING_SCHEDULE_CONFLICT', 'PARKING_ADVANCE_QUOTA_EXCEEDED',
  'CHARGING_PORTS_FULL', 'NO_CHARGING_SPACE_AVAILABLE', 'CHARGING_SCHEDULE_CONFLICT',
]);
function capacityRejection(error: unknown): error is ApiError {
  return error instanceof ApiError && [400, 409].includes(error.status ?? 0) &&
    capacityCodes.has(error.code ?? '');
}

export class PrivateEvJourney {
  private booking: Booking | null = null;
  constructor(private readonly api: PrivateEvApi, private readonly config: MixedConfig & {vehicleCategory: Category},
    private readonly deadline: number, private readonly progress: (stage: string, details?: object) => void,
    private readonly clock: SimulatorClock = new SimulatorClock()) {}

  private waitUntil(when: number): void {
    // CHANGED: Wait in real time scaled by clock speed while checking real wall-clock deadline
    const simRemaining = when - this.clock.nowMs();
    const realRemaining = this.clock.toRealMs(simRemaining);
    if (Date.now() + realRemaining >= this.deadline) {
      throw new Stop(this.booking ? 'unfinished' : 'insufficient_time', 'TIME_BUDGET');
    }
    if (realRemaining > 0) sleep(realRemaining / 1000);
  }
  private announce(stage: string): void {
    const booking = this.booking;
    this.progress(stage, booking ? { reservationId: booking.id, bookingCode: booking.code,
      parkingReservationId: booking.parkingId, parkingBookingCode: booking.parkingCode,
      hubId: booking.hubId, slotId: booking.slotId, chargerId: booking.chargerId,
      sessionId: booking.sessionId, start: new Date(booking.start).toISOString(),
      arrivesBy: new Date(booking.arrivesBy).toISOString() } : {});
  }
  private reconcile<T>(read: () => T | undefined): T {
    this.announce('reconciling');
    const readBudget = this.api.session.requestTimeoutMs;
    for (let attempt = 0; attempt < 3 && Date.now() + readBudget + 500 < this.deadline; attempt += 1) {
      sleep(0.5 * (attempt + 1));
      try {
        const observed = read();
        if (observed !== undefined) return observed;
      } catch (error) {
        if (!(error instanceof ApiError) || ['identity', 'contract'].includes(error.kind) ||
          (error.status !== null && [401, 403].includes(error.status))) throw error;
      }
    }
    throw new Stop('uncertain', 'WRITE_RESULT_NOT_PROVEN');
  }
  private update(stage: string, write: (booking: Booking) => void, matches: (value: Booking) => boolean): Booking {
    const before = this.booking!;
    this.announce(stage);
    let observed: Booking;
    try {
      write(before);
      observed = this.api.detail(before.code);
    } catch (error) {
      if (!ambiguous(error)) throw error;
      observed = this.reconcile(() => {
        const value = this.api.detail(before.code);
        return matches(value) ? value : undefined;
      });
    }
    if (observed.id !== before.id || observed.hubId !== before.hubId || observed.parkingId !== before.parkingId ||
      observed.parkingCode !== before.parkingCode || observed.category !== before.category ||
      (before.sessionId !== null && observed.sessionId !== before.sessionId) || !matches(observed)) {
      throw new ApiError('contract', null, 'BOOKING_TRANSITION_NOT_VERIFIED', stage);
    }
    this.booking = observed;
    this.api.verifyOwned(observed);
    this.announce(stage + '_verified');
    return observed;
  }
  private transition(booking: Booking, status: string, parkingStatus = status): boolean {
    return booking.status === status && booking.parkingStatus === parkingStatus;
  }
  private create(variant: Variant): boolean {
    const hubs = new RideApi(this.api.session).hubs().filter((hub) => hub.status === 'ACTIVE');
    if (this.config.hubIds.some((id) => !hubs.some((hub) => hub.id === id))) {
      throw new ApiError('contract', null, 'UNKNOWN_CONFIGURED_HUB');
    }
    const candidates = hubs.filter((hub) => !this.config.hubIds.length || this.config.hubIds.includes(hub.id));
    const isNoShow = variant === 'no_show';
    const isArrival = variant !== 'cancel' && !isNoShow;
    const branchSeconds = (isNoShow ? 900 + this.config.noShowWaitSeconds :
      isArrival ? this.config.dwellSeconds : 0) + (variant === 'late' ? this.config.lateSeconds : 0) +
      (variant === 'reschedule' ? this.config.rescheduleSeconds : 0);
    for (let attempt = 0; attempt < 3 && candidates.length; attempt += 1) {
      const [hub] = candidates.splice(Math.floor(Math.random() * candidates.length), 1);
      if (!hub) break;
      // CHANGED: Compute booking window relative to server accelerated clock & scale budget check
      const start = this.clock.nowMs() + this.config.bookingLeadSeconds * 1000;
      const window: Window = { start, end: start + this.config.bookingMinutes * 60000 };
      const estimatedRealWaitMs = this.clock.toRealMs(
        (this.config.bookingLeadSeconds + branchSeconds) * 1000
      );
      if (Date.now() + estimatedRealWaitMs + 5 * this.api.session.requestTimeoutMs >= this.deadline) {
        throw new Stop('insufficient_time', 'TIME_BUDGET');
      }
      this.progress('checking_availability', { hubId: hub.id });
      let resources;
      try {
        resources = this.api.resources(hub.id, this.config.vehicleCategory, window);
      } catch (error) {
        if (capacityRejection(error)) {
          this.progress('availability_rejected', { hubId: hub.id, code: error.code });
          continue;
        }
        throw error;
      }
      const resource = resources[Math.floor(Math.random() * resources.length)];
      if (!resource) continue;
      // Keep the reservation in the future even if availability was slow.
      if (this.clock.nowMs() >= start) {
        this.progress('availability_stale', { hubId: hub.id });
        continue;
      }
      this.progress('reserving', { hubId: hub.id, ...resource, start: new Date(start).toISOString() });
      let code: string;
      try {
        code = this.api.create(hub.id, resource, this.config.vehicleCategory, window);
      } catch (error) {
        if (capacityRejection(error)) {
          this.progress('reservation_rejected', { hubId: hub.id, code: error.code });
          continue;
        }
        if (error instanceof ApiError && error.status === 403 && error.code === 'USER_RESERVATION_BLOCKED_NOSHOW') {
          throw new Stop('rejected', error.code);
        }
        if (!ambiguous(error)) throw error;
        code = this.reconcile(() => {
          const matches = this.api.owned().filter((row) => row.hubId === hub.id && row.slotId === resource.slotId &&
            row.chargerId === resource.chargerId && row.start === window.start && row.end === window.end);
          if (matches.length > 1) throw new ApiError('contract', null, 'DUPLICATE_MATCHING_BOOKINGS');
          return matches[0]?.code;
        });
      }
      this.progress('reservation_acknowledged', { bookingCode: code, hubId: hub.id, ...resource });
      const read = () => this.api.detail(code);
      try { this.booking = read(); } catch (error) {
        if (!ambiguous(error)) throw error;
        this.booking = this.reconcile(read);
      }
      const value = this.booking;
      if (value.hubId !== hub.id || value.slotId !== resource.slotId || value.chargerId !== resource.chargerId ||
        value.start !== window.start || value.end !== window.end || value.category !== this.config.vehicleCategory ||
        !this.transition(value, 'CONFIRMED') || value.checkedIn || value.sessionId) {
        throw new ApiError('contract', null, 'BOOKING_CREATION_NOT_VERIFIED');
      }
      this.api.verifyOwned(value);
      this.announce('reserved');
      return true;
    }
    return false;
  }
  private noShow(): PrivateResult {
    const booking = this.booking!;
    this.announce('waiting_for_no_show');
    this.waitUntil(booking.arrivesBy + 1000);
    const realBudgetSimMs = this.clock.toSimMs(
      Math.max(0, this.deadline - Date.now() - 2 * this.api.session.requestTimeoutMs)
    );
    const expires = Math.min(
      this.clock.nowMs() + realBudgetSimMs,
      booking.arrivesBy + this.config.noShowWaitSeconds * 1000
    );
    while (this.clock.nowMs() < expires) {
      // Charging detail can expire lazily. Read the persisted list first to prove the
      // worker (or another ordinary API client) already committed expiry.
      const owned = this.api.owned().find((row) => row.id === booking.id);
      if (owned?.status === 'EXPIRED') {
        const saved = this.api.detail(booking.code);
        if (saved.id !== booking.id || saved.parkingId !== booking.parkingId ||
          !this.transition(saved, 'EXPIRED') || saved.checkedIn || saved.checkedOut || saved.sessionId) {
          throw new ApiError('contract', null, 'NO_SHOW_NOT_VERIFIED');
        }
        this.api.verifyOwned(saved);
        this.booking = saved;
        this.announce('no_show_verified');
        return { outcome: 'no_show', reason: 'PERSISTED_EXPIRY_VERIFIED', booking: saved };
      }
      if (!owned || owned.status !== 'CONFIRMED') throw new ApiError('contract', null, 'UNEXPECTED_NO_SHOW_STATE');
      this.waitUntil(Math.min(expires, this.clock.nowMs() + this.config.noShowPollSeconds * 1000));
    }
    return { outcome: 'unfinished', reason: 'EXPIRY_NOT_OBSERVED', booking };
  }
  private execute(variant: Variant): PrivateResult {
    if (!this.create(variant)) return { outcome: 'unavailable', reason: 'NO_COMPATIBLE_RESOURCE', booking: null };
    if (variant === 'cancel') {
      const booking = this.update('cancelling', (value) => this.api.update(value.code, 'cancel'),
        (value) => this.transition(value, 'CANCELLED') && !value.checkedIn && !value.checkedOut && !value.sessionId);
      return { outcome: 'cancelled', reason: 'CANCELLATION_VERIFIED', booking };
    }
    if (variant === 'no_show') return this.noShow();
    if (variant === 'reschedule') {
      const before = this.booking!;
      const start = Math.max(before.start + this.config.rescheduleSeconds * 1000, this.clock.nowMs() + 5000);
      const window = { start, end: start + before.end - before.start };
      try {
        this.update('rescheduling', (value) => this.api.reschedule(value, window), (value) =>
          this.transition(value, 'CONFIRMED') && value.start === window.start && value.end === window.end && !value.checkedIn);
      } catch (error) {
        if (!capacityRejection(error)) throw error;
        const booking = this.update('cancelling_after_reschedule_conflict', (value) => this.api.update(value.code, 'cancel'),
          (value) => this.transition(value, 'CANCELLED') && !value.checkedIn && !value.sessionId);
        return { outcome: 'rejected', reason: error.code!, booking };
      }
    }
    const before = this.booking!;
    const arrival = before.start + (variant === 'late' ? this.config.lateSeconds * 1000 : 250);
    if (arrival >= before.arrivesBy) throw new Stop('unfinished', 'ARRIVAL_OUTSIDE_WINDOW');
    this.announce(variant === 'late' ? 'waiting_for_late_arrival' : 'waiting_for_start');
    this.waitUntil(arrival);
    if (this.clock.nowMs() >= before.arrivesBy) throw new Stop('unfinished', 'ARRIVAL_WINDOW_ELAPSED');
    const charging = this.api.action === 'charging';
    this.update(charging ? 'plugging_in' : 'checking_in', (value) => this.api.update(value.code, 'arrive'), (value) =>
      this.transition(value, charging ? 'CHARGING' : 'CHECKED_IN', 'CHECKED_IN') &&
      value.checkedIn && !value.checkedOut && (!charging || value.sessionId !== null));
    let extensionRejected = false;
    if (variant === 'extend') {
      const extension = this.api.extension(this.booking!);
      extensionRejected = extension === undefined;
      if (extension) {
        try {
          this.update('extending', (value) => this.api.update(value.code, 'extend', { extensionMinutes: extension.minutes }),
            (value) => this.transition(value, 'CHECKED_IN') && value.end === extension.end && value.checkedIn && !value.checkedOut);
        } catch (error) {
          if (!capacityRejection(error)) throw error;
          extensionRejected = true;
        }
      }
    }
    const departAt = Math.min(this.clock.nowMs() + this.config.dwellSeconds * 1000, this.booking!.end - 1000);
    this.announce(charging ? 'monitoring_charging' : 'parked');
    this.waitUntil(departAt);
    const active = this.api.detail(before.code);
    if (active.id !== before.id || !this.transition(active, charging ? 'CHARGING' : 'CHECKED_IN', 'CHECKED_IN') ||
      active.sessionId !== this.booking!.sessionId || !active.checkedIn || active.checkedOut) {
      throw new ApiError('contract', null, 'ACTIVE_SESSION_NOT_VERIFIED');
    }
    const booking = this.update(charging ? 'stopping' : 'checking_out', (value) => this.api.update(value.code, 'leave'),
      (value) => this.transition(value, 'COMPLETED') && value.checkedIn && value.checkedOut &&
        (!charging || value.sessionId !== null));
    if (extensionRejected) return { outcome: 'rejected', reason: 'EXTENSION_UNAVAILABLE_SESSION_CLOSED', booking };
    const target: IncidentTarget = charging
      ? { targetType: 'CHARGING_POINT', targetId: booking.chargerId! }
      : { targetType: 'PARKING_SPACE', targetId: booking.slotId };
    return { outcome: 'completed', reason: 'SESSION_COMPLETION_VERIFIED', booking, target };
  }
  run(variant: Variant): PrivateResult {
    try {
      return this.execute(variant);
    } catch (error) {
      if (error instanceof Stop) return { outcome: error.outcome, reason: error.reason, booking: this.booking };
      const safe = error instanceof ApiError ? error : new ApiError('contract');
      this.progress('error', { kind: safe.kind, status: safe.status, operation: safe.operation, code: safe.code });
      return { outcome: 'failed', reason: safe.code ?? safe.kind, booking: this.booking };
    }
  }
}
