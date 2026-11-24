import type { Account } from '../accounts.ts';
import { isRecord } from '../config.ts';
import { ambiguous, ApiClient, ApiError } from './client.ts';

export interface WriteObservation {
  phase: 'dispatch' | 'response';
  id: number;
  operation: string;
  path: string;
  refs?: Record<string, string>;
  outcome?: 'acknowledged' | 'rejected' | 'unknown';
  status?: number | null;
  code?: string | null;
  kind?: string;
}

const evidenceFields = ['vehicleId', 'pickupHubId', 'destinationHubId', 'returnHubId', 'parkingSpaceId',
  'reservationId', 'hubId', 'slotId', 'chargerId', 'targetId', 'targetType', 'startTime', 'endTime'];

const RESERVATION_STATUSES = new Set(['PENDING', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'EXPIRED']);
const CHARGING_STATUSES = new Set(['PENDING', 'CONFIRMED', 'CHARGING', 'COMPLETED', 'CANCELLED', 'EXPIRED']);
const ACTIVE = new Set(['PENDING', 'CONFIRMED', 'CHECKED_IN']);

function object(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new ApiError('contract');
  return value;
}
function text(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  if (typeof value !== 'string' || !value.trim()) throw new ApiError('contract');
  return value;
}
function optionalText(row: Record<string, unknown>, key: string): string | null {
  return row[key] == null ? null : text(row, key);
}
function status(row: Record<string, unknown>, allowed: Set<string>): string {
  const value = text(row, 'status');
  if (!allowed.has(value)) throw new ApiError('contract');
  return value;
}

export interface VehicleHold { id: string; vehicleId: string; status: string; heldUntil: string }
export interface ParkingBooking { id: string; bookingCode: string; hubId: string; slotId: string; status: string }
export interface ChargingBooking {
  id: string; bookingCode: string; hubId: string; chargerId: string; status: string;
  sessionId: string | null; parkingReservationId: string | null; parkingBookingCode: string | null;
}
export interface ActiveState {
  vehicleReservations: VehicleHold[];
  trip: { id: string; vehicleId: string; status: 'ONGOING' } | null;
  parkingReservations: ParkingBooking[];
  chargingReservations: ChargingBooking[];
}

/** Per-VU instance, no shared mutable session state. */
export class StudentSession {
  #token: string | null = null;
  #snapshot: ActiveState | null = null;
  #password: string;
  #writeId = 0;

  constructor(readonly account: Account, password: string,
    private readonly client: ApiClient, private readonly maxPages: number,
    private readonly observeWrite?: (observation: WriteObservation) => void) {
    this.#password = password;
  }

  get snapshot(): ActiveState | null { return this.#snapshot; }
  get requestTimeoutMs(): number { return this.client.timeoutMs; }

  private identity(value: unknown): void {
    const user = object(value);
    if (text(user, 'id') !== this.account.id || text(user, 'email') !== this.account.email ||
      text(user, 'role') !== 'STUDENT') throw new ApiError('identity', null, 'ACCOUNT_IDENTITY_MISMATCH');
  }

  login(): void {
    this.#token = null;
    this.#token = this.client.request('POST', '/auth/login', 'auth.login', (data) => {
      const row = object(data);
      this.identity(row.user);
      return text(row, 'token');
    }, undefined, { email: this.account.email, password: this.#password });
  }

  get<T>(path: string, operation: string, decode: (data: unknown) => T): T {
    if (!this.#token) this.login();
    try { return this.client.read(path, operation, decode, this.#token!); } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      // At most one re-login/retry per logical read, not on 403 or invalid login.
      this.login();
      return this.client.read(path, operation, decode, this.#token!);
    }
  }

  /** Writes are dispatched once. The journey owns reconciliation, never blind retries. */
  write<T>(method: 'POST' | 'PATCH', path: string, operation: string,
    body: unknown, decode: (data: unknown) => T): T {
    if (!this.#token) this.login();
    const emit = this.observeWrite;
    if (!emit) return this.client.request(method, path, operation, decode, this.#token!, body);
    const id = ++this.#writeId;
    const refs: Record<string, string> = {};
    if (isRecord(body)) {
      for (const key of evidenceFields) {
        const value = body[key];
        if (typeof value === 'string') refs[key] = value;
      }
    }
    emit({ phase: 'dispatch', id, operation, path, refs });
    try {
      const result = this.client.request(method, path, operation, decode, this.#token!, body);
      emit({ phase: 'response', id, operation, path, outcome: 'acknowledged' });
      return result;
    } catch (error) {
      const safe = error instanceof ApiError ? error : new ApiError('contract');
      const unknown = ambiguous(safe) || safe.status === null || (safe.status >= 200 && safe.status < 400);
      emit({ phase: 'response', id, operation, path, outcome: unknown ? 'unknown' : 'rejected',
        status: safe.status, code: safe.code, kind: safe.kind });
      throw error;
    }
  }

  readProfile(): void { this.get('/auth/me', 'auth.me', (data) => this.identity(data)); }

  readHubs(): void {
    this.get('/hubs', 'hubs.list', (data) => {
      if (!Array.isArray(data)) throw new ApiError('contract');
      for (const value of data) { const row = object(value); text(row, 'id'); text(row, 'name'); }
    });
  }

  pages<T>(path: string, operation: string, decode: (value: unknown) => T): T[] {
    const rows: T[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= this.maxPages; page += 1) {
      const result = this.get(path + (path.includes('?') ? '&' : '?') + 'page=' + page + '&limit=100',
        operation, (data) => {
          const value = object(data);
          const pagination = object(value.pagination);
          if (!Array.isArray(value.items) || value.items.length > 100 || pagination.page !== page ||
            typeof pagination.hasNextPage !== 'boolean' || (pagination.hasNextPage && !value.items.length)) {
            throw new ApiError('contract');
          }
          const items = value.items.map((item) => {
            const row = object(item);
            const id = text(row, 'reservationId' in row ? 'reservationId' : 'id');
            if (seen.has(id)) throw new ApiError('contract', null, 'DUPLICATE_SNAPSHOT_RECORD');
            seen.add(id);
            return decode(item);
          });
          return { items, more: pagination.hasNextPage };
        });
      rows.push(...result.items);
      if (!result.more) return rows;
    }
    throw new ApiError('contract', null, 'SNAPSHOT_PAGE_LIMIT', operation);
  }

  synchronize(): ActiveState {
    this.#snapshot = null;
    const vehicles = this.pages('/vehicles/reservations?status=active', 'vehicles.reservations', (data): VehicleHold => {
      const row = object(data);
      if (text(row, 'userId') !== this.account.id) throw new ApiError('identity');
      return { id: text(row, 'reservationId'), vehicleId: text(object(row.vehicle), 'id'),
        status: status(row, RESERVATION_STATUSES), heldUntil: text(row, 'heldUntil') };
    });
    const trip = this.get('/trips/active', 'trips.active', (data): ActiveState['trip'] => {
      if (data === null) return null;
      const row = object(data);
      if (row.status !== 'ONGOING') throw new ApiError('contract');
      return { id: text(row, 'tripId'), vehicleId: text(object(row.vehicle), 'id'), status: 'ONGOING' };
    });
    const parking = this.pages('/parking/reservations', 'parking.reservations', (data): ParkingBooking => {
      const row = object(data);
      return { id: text(row, 'id'), bookingCode: text(row, 'bookingCode'), hubId: text(row, 'hubId'),
        slotId: text(row, 'slotId'), status: status(row, RESERVATION_STATUSES) };
    });
    const charging = this.pages('/charging/reservations', 'charging.reservations', (data): ChargingBooking => {
      const row = object(data);
      if (text(row, 'userId') !== this.account.id || row.source !== 'MY_EV') throw new ApiError('identity');
      const parkingReservationId = optionalText(row, 'parkingReservationId');
      const parkingBookingCode = optionalText(row, 'parkingBookingCode');
      if ((parkingReservationId === null) !== (parkingBookingCode === null)) throw new ApiError('contract');
      return { id: text(row, 'reservationId'), bookingCode: text(row, 'id'), hubId: text(row, 'hubId'),
        chargerId: text(row, 'chargerId'), status: status(row, CHARGING_STATUSES),
        sessionId: optionalText(row, 'chargingSessionId'), parkingReservationId, parkingBookingCode };
    });
    // Publish only complete results. Separate endpoint reads are not a DB transaction.
    this.#snapshot = {
      vehicleReservations: vehicles.filter((row) => ACTIVE.has(row.status)), trip,
      parkingReservations: parking.filter((row) => ACTIVE.has(row.status)),
      chargingReservations: charging.filter((row) => ['PENDING', 'CONFIRMED', 'CHARGING'].includes(row.status)),
    };
    return this.#snapshot;
  }
}
