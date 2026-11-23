import { sleep } from 'k6';
import { ambiguous, ApiError } from './client.ts';
import { object, RideApi, text } from './ride.ts';
import type { StudentSession } from './session.ts';
import type { Category } from '../journeys/ride-config.ts';
import type { PrivateAction } from '../journeys/mixed-config.ts';

export interface Window { start: number; end: number }
export interface Resource { slotId: string; chargerId?: string }
export interface Booking extends Window, Resource {
  id: string;
  code: string;
  hubId: string;
  status: string;
  arrivesBy: number;
  checkedIn: boolean;
  checkedOut: boolean;
  parkingId: string;
  parkingCode: string;
  parkingStatus: string;
  category: string;
  sessionId: string | null;
  activeFrom: number | null;
  activeUntil: number | null;
}
interface OwnedBooking extends Window, Resource { id: string; code: string; hubId: string; status: string; parkingId: string }
export interface IncidentTarget { targetType: 'VEHICLE' | 'PARKING_SPACE' | 'CHARGING_POINT'; targetId: string }

function list(data: unknown): unknown[] {
  if (!Array.isArray(data)) throw new ApiError('contract');
  return data;
}
function flag(row: Record<string, unknown>, key: string): boolean {
  const value = row[key];
  if (typeof value !== 'boolean') throw new ApiError('contract');
  return value;
}
function instant(row: Record<string, unknown>, key: string): number {
  const value = Date.parse(text(row, key));
  if (!Number.isFinite(value)) throw new ApiError('contract');
  return value;
}
function times(row: Record<string, unknown>): Window {
  return { start: instant(row, 'startTime'), end: instant(row, 'endTime') };
}
function optionalInstant(row: Record<string, unknown>, key: string): number | null {
  return row[key] == null ? null : instant(row, key);
}
function payload(window: Window) {
  return { startTime: new Date(window.start).toISOString(), endTime: new Date(window.end).toISOString() };
}

export class PrivateEvApi {
  constructor(readonly session: StudentSession, readonly action: PrivateAction) {}
  private get path(): string { return '/' + this.action + '/reservations'; }
  private detailPath(code: string): string { return this.path + '/' + encodeURIComponent(code); }

  resources(hubId: string, category: Category, window: Window): Resource[] {
    const query = '?hubId=' + encodeURIComponent(hubId);
    const slotQuery = query + (this.action === 'charging' ? '&includeCharging=true' : '');
    const slots = new Set(this.session.get('/parking/slots' + slotQuery, 'parking.slots', (data) =>
      list(data).map(object).filter((row) => row.hubId === hubId && row.allowedVehicleType === category &&
        row.status === 'AVAILABLE' && ['PRIVATE_ONLY', 'FLEXIBLE'].includes(String(row.allocationType)))
        .map((row) => text(row, 'id'))));
    if (!slots.size) return [];
    const { startTime, endTime } = payload(window);
    return this.session.get('/' + this.action + '/availability' + query +
      '&startTime=' + encodeURIComponent(startTime) + '&endTime=' + encodeURIComponent(endTime),
    this.action + '.availability', (data) => {
      const row = object(data);
      if (!flag(row, 'isAvailable')) return [];
      if (this.action === 'parking') {
        return list(row.availableSlots).map(object).map((slot) => text(slot, 'id'))
          .filter((id) => slots.has(id)).map((slotId) => ({ slotId }));
      }
      return list(row.availableChargers).map(object).map((charger) => ({
        slotId: text(charger, 'parkingSpaceId'), chargerId: text(charger, 'id'),
      })).filter((resource) => slots.has(resource.slotId));
    });
  }

  owned(): OwnedBooking[] {
    return this.session.pages(this.path, this.action + '.reservations', (data) => {
      const row = object(data);
      if (this.action === 'charging' && (row.source !== 'MY_EV' || row.userId !== this.session.account.id)) {
        throw new ApiError('identity');
      }
      const id = text(row, this.action === 'parking' ? 'id' : 'reservationId');
      const info = { id, ...times(row), hubId: text(row, 'hubId'), status: text(row, 'status') };
      return this.action === 'parking'
        ? { ...info, code: text(row, 'bookingCode'), parkingId: id, slotId: text(row, 'slotId') }
        : { ...info, code: text(row, 'id'), parkingId: text(row, 'parkingReservationId'),
          slotId: typeof row.slotId === 'string' ? row.slotId : '', chargerId: text(row, 'chargerId') };
    });
  }

  create(hubId: string, resource: Resource, category: Category, window: Window): string {
    return this.session.write('POST', this.path, this.action + '.create',
      { hubId, ...resource, ...payload(window), vehicleCategory: category }, (data) => {
        const row = object(data);
        return text(row, this.action === 'parking' ? 'bookingCode' : 'sessionId');
      });
  }

  detail(code: string): Booking {
    return this.session.get(this.detailPath(code), this.action + '.detail', (data) => {
      const row = object(data);
      const parking = this.action === 'parking';
      if (text(row, parking ? 'bookingCode' : 'id') !== code) throw new ApiError('identity');
      const hubId = text(row, 'hubId');
      const status = text(row, 'status');
      const slotId = text(row, 'slotId');
      if (parking) {
        if (row.origin !== 'DIRECT_PARKING') throw new ApiError('contract');
        const id = text(row, 'id');
        return { id, code, hubId, slotId, status, ...times(row), arrivesBy: instant(row, 'arriveBy'),
          checkedIn: row.checkInAt != null, checkedOut: row.checkOutAt != null,
          parkingId: id, parkingCode: code, parkingStatus: status,
          category: text(row, 'vehicleCategory'), sessionId: null,
          activeFrom: optionalInstant(row, 'checkInAt'), activeUntil: optionalInstant(row, 'checkOutAt') };
      }
      if (row.source !== 'MY_EV' || row.origin !== 'CHARGING_BUNDLE') throw new ApiError('contract');
      const linked = object(row.linkedParking);
      const schedule = object(row.schedule);
      const window = times(schedule);
      if (instant(schedule, 'parkingStartTime') !== window.start || instant(schedule, 'parkingEndTime') !== window.end) {
        throw new ApiError('contract', null, 'BUNDLE_WINDOW_MISMATCH');
      }
      return { id: text(row, 'reservationId'), code, hubId, slotId, status, ...window,
        arrivesBy: instant(schedule, 'holdUntil'), checkedIn: flag(linked, 'checkedIn'), checkedOut: flag(linked, 'checkedOut'),
        parkingId: text(row, 'parkingReservationId'), parkingCode: text(row, 'parkingBookingCode'),
        parkingStatus: text(linked, 'status'), category: text(linked, 'vehicleCategory'), chargerId: text(row, 'chargerId'),
        sessionId: row.chargingSessionId == null ? null : text(row, 'chargingSessionId'),
        activeFrom: optionalInstant(schedule, 'startedAt'), activeUntil: optionalInstant(schedule, 'endedAt') };
    });
  }

  verifyOwned(booking: Booking): void {
    const rows = this.owned();
    const matches = rows.filter((row) => row.parkingId === booking.parkingId);
    if (matches.length !== 1 || matches[0]?.id !== booking.id || matches[0].code !== booking.code ||
      matches[0].hubId !== booking.hubId || matches[0].status !== booking.status ||
      matches[0].start !== booking.start || matches[0].end !== booking.end ||
      matches[0].slotId !== booking.slotId || matches[0].chargerId !== booking.chargerId) {
      throw new ApiError('contract', null, 'BOOKING_NOT_VERIFIED_IN_OWN_LIST');
    }
    if (this.action === 'charging' && this.session.pages('/parking/reservations', 'parking.reservations', object)
      .some((row) => row.id === booking.parkingId || row.bookingCode === booking.parkingCode)) {
      throw new ApiError('contract', null, 'BUNDLE_APPEARS_AS_DIRECT_PARKING');
    }
  }

  update(code: string, command: 'cancel' | 'arrive' | 'leave' | 'reschedule' | 'extend', body: unknown = {}): void {
    const suffix = {
      cancel: 'cancel', arrive: this.action === 'parking' ? 'check-in' : 'plug-in',
      leave: this.action === 'parking' ? 'end' : 'stop',
      reschedule: this.action === 'parking' ? 'time' : 'schedule', extend: 'extend',
    }[command];
    this.session.write(this.action === 'charging' && command === 'reschedule' ? 'PATCH' : 'POST',
      this.detailPath(code) + '/' + suffix, this.action + '.' + suffix, body, object);
  }

  reschedule(booking: Booking, window: Window): void {
    this.update(booking.code, 'reschedule', { ...payload(window),
      ...(booking.chargerId ? { chargerId: booking.chargerId } : {}) });
  }

  extension(booking: Booking): { minutes: number; end: number } | undefined {
    return this.session.get(this.detailPath(booking.code) + '/extend-options', 'parking.extend_options', (data) => {
      const row = object(data);
      if (text(row, 'bookingCode') !== booking.code) throw new ApiError('identity');
      for (const option of list(row.options).map(object)) {
        if (!flag(option, 'ok') || (option.minutes !== 30 && option.minutes !== 60)) continue;
        const end = instant(option, 'newEndTime');
        if (end === booking.end + option.minutes * 60000 && end - booking.start <= 240 * 60000) {
          return { minutes: option.minutes, end };
        }
      }
      return undefined;
    });
  }
}

export function incidentTargetAvailable(session: StudentSession, target: IncidentTarget, hubId: string): boolean {
  const rideApi = new RideApi(session);
  if (target.targetType === 'VEHICLE') {
    const vehicle = rideApi.detail(target.targetId);
    return vehicle.currentHubId === hubId && vehicle.status === 'AVAILABLE';
  }
  if (target.targetType === 'PARKING_SPACE') {
    return rideApi.slots(hubId).some((slot) => slot.id === target.targetId &&
      slot.hubId === hubId && slot.status === 'AVAILABLE');
  }
  return session.get('/charging?hubId=' + encodeURIComponent(hubId), 'charging.points', (data) =>
    list(data).map(object).some((point) => point.id === target.targetId && point.hubId === hubId &&
      point.status === 'AVAILABLE'));
}

export function reportIncident(session: StudentSession, target: IncidentTarget, reference: string, deadline: number): string | null {
  const description = 'Student simulator equipment report ' + reference;
  const matching = (data: unknown): string | null => {
    const row = object(data);
    if (row.reporterId !== session.account.id) throw new ApiError('identity');
    return row.targetType === target.targetType && row.targetId === target.targetId && row.description === description
      ? text(row, 'id') : null;
  };
  try {
    session.write('POST', '/incidents', 'incidents.report', {
      ...target, issueType: 'Simulated equipment issue', description, severity: 'LOW',
    }, (data) => {
      if (!matching(data)) throw new ApiError('contract');
    });
  } catch (error) {
    if (!ambiguous(error)) throw error;
  }
  for (let attempt = 0; attempt < 3 && Date.now() + session.requestTimeoutMs < deadline; attempt += 1) {
    if (attempt > 0) sleep(0.5);
    try {
      const id = session.get('/incidents/mine', 'incidents.mine', (data) => {
        const matches = list(data).map(matching).filter((value) => value !== null);
        if (matches.length > 1) throw new ApiError('contract', null, 'DUPLICATE_SIMULATED_INCIDENT');
        return matches[0] ?? null;
      });
      if (id) return id;
    } catch (error) {
      if (!ambiguous(error)) throw error;
    }
  }
  return null;
}
