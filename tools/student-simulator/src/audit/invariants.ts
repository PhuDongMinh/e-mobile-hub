import { isRecord } from '../config.ts';

export type Row = Record<string, unknown>;
export interface Finding { code: string; ids: string[]; detail?: string }
export type Verdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'NOT EXECUTED';
export interface Rule { id: string; status: Verdict; basis: string; findings: Finding[] }

export const str = (value: unknown): string => typeof value === 'string' ? value : '';
export const num = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? value : NaN;
export const records = (value: unknown): Row[] => Array.isArray(value) ? value.filter(isRecord) : [];
export const record = (value: unknown): Row => isRecord(value) ? value : {};
export const instant = (value: unknown): number => typeof value === 'string' ? Date.parse(value) : num(value);

export function group<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    if (!id) continue;
    const list = groups.get(id);
    if (list) list.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

export function duplicates(rows: Row[], key: string, code: string): Finding[] {
  const findings: Finding[] = [];
  for (const [resource, claims] of group(rows, (row) => str(row[key]))) {
    const ids = [...new Set(claims.map((row) => str(row.id)))].sort();
    if (ids.length > 1) findings.push({ code, ids: [resource, ...ids] });
  }
  return findings;
}

/** Return witnesses of overlap for half-open intervals. Touching boundaries are legal. */
export function overlaps(rows: Row[], key: string, code: string): Finding[] {
  const findings: Finding[] = [];
  for (const [resource, claims] of group(rows, (row) => str(row[key]))) {
    const windows = claims.map((row) => ({ id: str(row.id), from: instant(row.start), to: instant(row.end) }))
      .filter((row) => row.from < row.to).sort((a, b) => a.from - b.from);
    let furthest: typeof windows[number] | undefined;
    for (const window of windows) {
      if (furthest && window.from < furthest.to && window.id !== furthest.id) {
        findings.push({ code, ids: [resource, ...[furthest.id, window.id].sort()] });
      }
      if (!furthest || window.to > furthest.to) furthest = window;
    }
  }
  return findings;
}

export const dbChecks = {
  allocation: 'One active shared vehicle claim per vehicle and student, one physical occupant per parking space.',
  schedule: 'Active parking and charger bookings must not overlap on the same resource.',
  capacity: 'Physical claims per hub must fit its configured capacity and number of registered spaces.',
  trip_link: 'An ongoing trip must link to its own CHECKED_IN reservation and vehicle.',
} as const;
type DbCheck = keyof typeof dbChecks;
const fields = ['hubs', 'spaces', 'chargers', 'vehicles', 'holds', 'trips', 'parking', 'charging'] as const;

export function validSnapshot(value: unknown): value is Row {
  if (!isRecord(value) || value.version !== 1 || !str(value.database) || !str(value.serverStartedAt) ||
    !Number.isFinite(instant(value.capturedAt))) return false;
  const schema: Record<typeof fields[number], string[]> = {
    hubs: [], spaces: ['hubId', 'status'], chargers: ['hubId', 'status'], vehicles: ['status'],
    holds: ['vehicleId', 'accountId'], trips: ['vehicleId', 'accountId', 'reservationId'],
    parking: ['slotId', 'hubId', 'accountId', 'status'], charging: ['chargerId', 'hubId', 'status', 'source'],
  };
  return fields.every((field) => {
    const rows = value[field];
    if (!Array.isArray(rows) || rows.some((row) => !isRecord(row) || !str(row.id) ||
      schema[field].some((key) => !str(row[key])))) return false;
    if (new Set(rows.map((row) => row.id)).size !== rows.length) return false;
    if (field === 'parking' || field === 'charging') return rows.every((row) => instant(row.start) < instant(row.end));
    if (field === 'hubs') return rows.every((row) => Number.isInteger(row.capacity) && row.capacity >= 0);
    return true;
  });
}

/** A resource can be reallocated during the run. Check for a claim, not an AVAILABLE flag alone. */
export function resourceLeaks(snapshot: Row, receipts: Row[]): Finding[] {
  const vehicles = new Map(records(snapshot.vehicles).map((row) => [row.id, row]));
  const spaces = new Map(records(snapshot.spaces).map((row) => [row.id, row]));
  const chargers = new Map(records(snapshot.chargers).map((row) => [row.id, row]));
  const holds = new Set(records(snapshot.holds).map((row) => row.vehicleId));
  const trips = new Set(records(snapshot.trips).map((row) => row.vehicleId));
  const parkedVehicles = new Set(records(snapshot.vehicles).map((row) => row.slotId));
  const booked = new Set(records(snapshot.parking).map((row) => row.slotId));
  const parked = new Set(records(snapshot.parking).filter((row) => row.status === 'CHECKED_IN').map((row) => row.slotId));
  const charging = new Set(records(snapshot.charging).map((row) => row.chargerId));
  const findings: Finding[] = [];
  for (const row of receipts) {
    const booking = record(row.booking);
    const vehicle = vehicles.get(row.vehicleId);
    const slot = spaces.get(booking.slotId);
    const charger = chargers.get(booking.chargerId);
    if (vehicle && ((vehicle.status === 'RESERVED' && !holds.has(vehicle.id)) ||
      (vehicle.status === 'IN_USE' && !trips.has(vehicle.id)))) {
      findings.push({ code: 'VEHICLE_STATUS_WITHOUT_ACTIVE_CLAIM', ids: [str(vehicle.id), str(row.reservationId)] });
    }
    if (slot && !parkedVehicles.has(slot.id) && ((slot.status === 'OCCUPIED' && !parked.has(slot.id)) ||
      (slot.status === 'RESERVED' && !booked.has(slot.id)))) {
      findings.push({ code: 'PARKING_STATUS_WITHOUT_ACTIVE_CLAIM', ids: [str(slot.id), str(booking.parkingId)] });
    }
    if (charger?.status === 'CHARGING' && !charging.has(charger.id)) {
      findings.push({ code: 'CHARGER_STATUS_WITHOUT_ACTIVE_CLAIM', ids: [str(charger.id), str(booking.id)] });
    }
  }
  return findings;
}

export function inspectDb(snapshot: Row): { counts: Record<string, number>; findings: Record<DbCheck, Finding[]> } {
  const hubs = records(snapshot.hubs), spaces = records(snapshot.spaces), vehicles = records(snapshot.vehicles);
  const holds = records(snapshot.holds), trips = records(snapshot.trips);
  const parking = records(snapshot.parking), charging = records(snapshot.charging);
  // CONFIRMED vehicle holds and ongoing trips are separate exclusive allocations.
  const claims = [...holds, ...trips];
  const parkingOccupants = parking.filter((row) => row.status === 'CHECKED_IN');
  const physicalClaims = [...vehicles.filter((row) => row.slotId), ...parkingOccupants];
  const counts: Record<string, number> = {};
  for (const field of fields) counts[field] = records(snapshot[field]).length;
  const slots = new Map(spaces.map((row) => [str(row.id), row]));
  const used = group(physicalClaims, (row) => str(slots.get(str(row.slotId))?.hubId));
  const slotsByHub = group(spaces, (row) => str(row.hubId));
  const tripLinks: Finding[] = [];
  const vehiclesById = new Map(vehicles.map((row) => [str(row.id), row]));
  for (const trip of trips) {
    const vehicle = vehiclesById.get(str(trip.vehicleId));
    if (trip.accountId !== trip.reservationAccountId || trip.vehicleId !== trip.reservationVehicleId ||
      trip.reservationStatus !== 'CHECKED_IN') {
      tripLinks.push({ code: 'ONGOING_TRIP_RESERVATION_MISMATCH',
        ids: [str(trip.id), str(trip.reservationId), str(trip.vehicleId)],
        detail: 'Expected a CHECKED_IN reservation with the same owner and vehicle.' });
    }
    if (!vehicle || vehicle.status !== 'IN_USE' || vehicle.slotId !== null || vehicle.hubId !== null) {
      tripLinks.push({ code: 'ONGOING_TRIP_VEHICLE_MISMATCH', ids: [str(trip.id), str(trip.vehicleId)],
        detail: 'Vehicle state ' + (vehicle?.status ?? 'missing') + ', hub ' + (vehicle?.hubId ?? '-') +
          ', slot ' + (vehicle?.slotId ?? '-') + '. Expected IN_USE without a hub or slot.' });
    }
  }
  const capacity: Finding[] = [];
  for (const hub of hubs) {
    const id = str(hub.id);
    const occupants = used.get(id) ?? [];
    const registered = slotsByHub.get(id)?.length ?? 0;
    if (occupants.length > Math.min(num(hub.capacity), registered)) {
      capacity.push({ code: 'HUB_OVER_CAPACITY', ids: [id],
        detail: occupants.length + ' occupied, ' + registered + ' spaces, configured ' + hub.capacity });
    }
  }
  for (const row of physicalClaims) {
    const slot = slots.get(str(row.slotId));
    if (!slot || slot.hubId !== row.hubId) {
      capacity.push({ code: 'OCCUPANT_SLOT_HUB_MISMATCH', ids: [str(row.id), str(row.slotId)] });
    }
  }
  return { counts, findings: {
    allocation: [...duplicates(claims, 'vehicleId', 'DUPLICATE_VEHICLE_CLAIM'),
      ...duplicates(claims, 'accountId', 'DUPLICATE_STUDENT_VEHICLE_CLAIM'),
      ...duplicates(physicalClaims, 'slotId', 'DUPLICATE_PHYSICAL_OCCUPANCY')],
    schedule: [...overlaps(parking, 'slotId', 'OVERLAPPING_PARKING'),
      ...overlaps(charging, 'chargerId', 'OVERLAPPING_CHARGING')],
    capacity, trip_link: tripLinks,
  } };
}

export function classifyDb(before: Row, after: Row): Rule[] {
  const pre = inspectDb(before).findings;
  const post = inspectDb(after).findings;
  return (Object.keys(dbChecks) as DbCheck[]).map((id) => {
    const key = (item: Finding): string => item.code + ':' + item.ids.join('|');
    const baseline = new Set(pre[id].map(key));
    const introduced = post[id].filter((item) => !baseline.has(key(item)));
    if (introduced.length) return { id, status: 'FAIL', basis: 'New finding in the post-run database snapshot.', findings: introduced };
    if (pre[id].length || post[id].length) {
      return { id, status: 'INCONCLUSIVE', basis: 'The database baseline already contained a violation.', findings: pre[id] };
    }
    return { id, status: 'PASS', basis: 'Both atomic database snapshots agree with this rule.', findings: [] };
  });
}
