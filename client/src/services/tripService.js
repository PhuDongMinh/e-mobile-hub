// UI-07 trips (29 Trip, 21 Return Vehicle, 22 Trip Summary, 30 Trip Detail).
// Planned endpoints (docs/ui06-ui10.md §UI07): GET /trips/active, GET /trips/{id}/return-checks,
// POST /trips/{id}/return, GET /trips/{id}/summary. Until they exist the completed trips are stored
// on this device and the active trip comes from reservationService (started at pickup, UI-06).
import { distanceMeters, fetchHubResources, vehicleType } from './hubService.js';
import { endTrip } from './reservationService.js';
import { load, newCode, pushNotification, save, simulateRequest } from './studentStore.js';
import { MINUTE } from '../utils/time.js';

const TRIPS = 'trips';

export const listTrips = () => [...load(TRIPS, [])].sort((a, b) => b.endedAt - a.endedAt);
export const getTrip = (id) => listTrips().find((t) => t.id === id) ?? null;

export const elapsedMinutes = (trip, now = Date.now()) => Math.max(0, Math.floor((now - trip.startedAt) / MINUTE));

// No live telemetry reaches the student app yet: the battery drains about 1% every 2 minutes of riding.
export function tripBattery(trip, now = Date.now()) {
  return Math.max(5, Math.round((trip.startBattery ?? 100) - (now - trip.startedAt) / (2 * MINUTE)));
}

export const vehicleLabel = (vehicle) => `${vehicleType(vehicle).label} ${vehicle.code}`;

const point = (hub) => ({ lat: hub.latitude, lng: hub.longitude });

// GET /trips/{id}/return-checks — the return zone, a free shared bay at the return hub, the lock.
export async function checkReturn(hubId) {
  const { hubs, parking } = await fetchHubResources();
  const hub = hubs.find((h) => h.id === hubId);
  if (!hub) throw new Error('Return hub not found');
  // Shared vehicles go back to shared or flexible bays; private bays are for students' own EVs.
  const freeBays = parking.filter((p) => p.hubId === hub.id && p.status === 'AVAILABLE' && p.allocationType !== 'PRIVATE_ONLY');
  // Zone and lock come from the hub's geofence and lock sensors, which the app does not receive yet;
  // they are treated as satisfied so the bay check (the one the server can answer) decides.
  const withinZone = true;
  const locked = true;
  return {
    hub,
    hubs,
    withinZone,
    locked,
    parkingAvailable: freeBays.length > 0,
    slot: freeBays[0]?.slotNumber ?? null,
    ready: withinZone && locked && freeBays.length > 0,
  };
}

// POST /trips/{id}/return — closes the trip and keeps the summary (22).
export async function confirmReturn(trip, check, now = Date.now()) {
  await simulateRequest();
  const minutes = Math.max(1, Math.round((now - trip.startedAt) / MINUTE));
  const pickup = trip.pickupHub;
  const returnHub = check.hub;
  const between =
    Number.isFinite(pickup.latitude) && Number.isFinite(returnHub.latitude)
      ? (distanceMeters(point(pickup), point(returnHub)) / 1000) * 1.3 // streets are ~30% longer than a straight line
      : 0;
  // Returning to the pickup hub: estimate from riding time at ~6 km/h average including stops.
  const distanceKm = Math.max(0.1, Math.round((between > 0.2 ? between : minutes * 0.1) * 10) / 10);
  const record = {
    id: newCode('TRIP', 6),
    vehicle: { id: trip.vehicle.id, code: trip.vehicle.code, label: vehicleLabel(trip.vehicle) },
    pickupHub: { id: pickup.id, name: pickup.name },
    returnHub: { id: returnHub.id, name: returnHub.name },
    slot: check.slot,
    startedAt: trip.startedAt,
    endedAt: now,
    durationMinutes: minutes,
    distanceKm,
    batteryUsed: Math.max(0, (trip.startBattery ?? 100) - tripBattery(trip, now)),
  };
  save(TRIPS, [record, ...load(TRIPS, [])]);
  endTrip();
  pushNotification({
    title: 'Trip completed',
    body: `${record.vehicle.label} returned at ${returnHub.name}${check.slot ? ` · ${check.slot}` : ''}.`,
    to: `/student/trip/${record.id}`,
  });
  return record;
}

export async function informHubOperator(hub) {
  await simulateRequest();
  pushNotification({
    title: 'Hub operator informed',
    body: `${hub.name} has no free space. Staff will free one or point you to another hub.`,
    to: '/student/trip/return',
    dedupeKey: `hub-full-${hub.id}-${new Date().toDateString()}`,
  });
}
