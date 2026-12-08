import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HubStatus, TripStatus } from '@e-mobile-hub/shared/domain/enum';
import { TripErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import type { AppError } from '../core/errors/app.error.js';
import type { Hub } from '../modules/hubs/hub.model.js';
import type { ParkingSpace } from '../modules/parking/parking.model.js';
import type {
  ConfirmReturnTxParams,
  ITripRepository,
  TripPositionRecord,
  TripRecord,
} from '../modules/bookings/trips/repository/trips.repo.js';
import { TripsService } from '../modules/bookings/trips/trips.service.js';

// Hub đích hub-2; 0.0001 độ vĩ ≈ 11.1 m
const HUB_2 = { lat: 10.7821, lng: 106.6592 };
const hub = (id: string, lat: number, lng: number): Hub => ({
  id, name: `Hub ${id}`, latitude: lat, longitude: lng, totalParkingCapacity: 10, maxHubPowerKw: 40,
  status: HubStatus.ACTIVE, createdAt: new Date(0), updatedAt: new Date(0),
});
const hubs: Record<string, Hub> = {
  'hub-1': hub('hub-1', 10.7721, 106.6592),
  'hub-2': hub('hub-2', HUB_2.lat, HUB_2.lng),
};
const bay = { id: 'space-9', hubId: 'hub-2', slotNumber: 'B-09' } as ParkingSpace;

interface FakeState {
  position: TripPositionRecord | null;
  locked: boolean | null;
  bays: ParkingSpace[];
}

function setup(state: Partial<FakeState> = {}) {
  const s: FakeState = {
    position: { latitude: HUB_2.lat + 0.0001, longitude: HUB_2.lng, timestamp: new Date() }, // ~11 m
    locked: true,
    bays: [bay],
    ...state,
  };
  const trip = {
    id: 'trip-1', userId: 'student-1', vehicleId: 'vehicle-1', reservationId: 'res-1',
    startHubId: 'hub-1', startParkingSpaceId: 'space-1', startTime: new Date(Date.now() - 10 * 60000),
    startBatterySoc: 80, endHubId: 'hub-2', distanceKm: 0, status: TripStatus.ONGOING,
    createdAt: new Date(0), updatedAt: new Date(0), startHub: hubs['hub-1'],
  } as TripRecord;
  const positionQueries: { tripId: string; vehicleId: string }[] = [];
  const txCalls: ConfirmReturnTxParams[] = [];
  const repo = {
    findByIdDetailed: async (id: string) => (id === trip.id ? trip : null),
    findHubById: async (id: string) => hubs[id] ?? null,
    listActiveHubs: async () => Object.values(hubs),
    findAvailableReturnSpaces: async () => s.bays,
    findLatestTripPosition: async (tripId: string, vehicleId: string) => {
      positionQueries.push({ tripId, vehicleId });
      return s.position;
    },
    findVehicleLockState: async () => s.locked,
    confirmReturnTx: async (params: ConfirmReturnTxParams) => {
      txCalls.push(params);
      return { trip: { ...trip, status: TripStatus.COMPLETED, endTime: params.endTime }, assignedSpace: bay };
    },
  } as unknown as ITripRepository;
  const service = new TripsService(repo, undefined, 200);
  return { service, trip, state: s, positionQueries, txCalls };
}

const rejectsWith = (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, (err: AppError) => {
    assert.equal(err.errorCode, code);
    return true;
  });

test('return checks: latest telemetry within 200 m, parking free and locked → ready', async () => {
  const { service, positionQueries } = setup();
  const res = await service.checkReturnConditions('trip-1');
  assert.equal(res.returnHubId, 'hub-2');
  assert.equal(res.isPositionAvailable, true);
  assert.ok(res.distanceToHubM !== null && res.distanceToHubM > 10 && res.distanceToHubM < 12, String(res.distanceToHubM));
  assert.equal(res.returnZoneRadiusM, 200);
  assert.equal(res.isWithinReturnZone, true);
  assert.equal(res.isVehicleLocked, true);
  assert.equal(res.isReadyToReturn, true);
  assert.equal(res.assignedParkingSpaceId, 'space-9');
  assert.deepEqual(positionQueries, [{ tripId: 'trip-1', vehicleId: 'vehicle-1' }]);
});

test('return checks: latest telemetry farther than 200 m → out of zone, not ready', async () => {
  const { service } = setup({
    position: { latitude: HUB_2.lat + 0.0019, longitude: HUB_2.lng, timestamp: new Date() }, // ~211 m
  });
  const res = await service.checkReturnConditions('trip-1', 'hub-2');
  assert.equal(res.isPositionAvailable, true);
  assert.ok(res.distanceToHubM! > 200);
  assert.equal(res.isWithinReturnZone, false);
  assert.equal(res.isReadyToReturn, false);
});

test('return checks: no telemetry for the trip → position unavailable, not ready', async () => {
  const { service } = setup({ position: null });
  const res = await service.checkReturnConditions('trip-1');
  assert.equal(res.isPositionAvailable, false);
  assert.equal(res.distanceToHubM, null);
  assert.equal(res.isWithinReturnZone, false);
  assert.equal(res.isReadyToReturn, false);
});

test('return checks: vehicle unlocked → not ready even inside the zone', async () => {
  const { service } = setup({ locked: false });
  const res = await service.checkReturnConditions('trip-1');
  assert.equal(res.isWithinReturnZone, true);
  assert.equal(res.isVehicleLocked, false);
  assert.equal(res.isReadyToReturn, false);
});

test('return checks: a hub other than the destination is rejected', async () => {
  const { service } = setup();
  await rejectsWith(service.checkReturnConditions('trip-1', 'hub-1'), TripErrorCode.WRONG_RETURN_HUB);
});

test('return checks: falls back to the reservation destination when trip.endHubId is empty', async () => {
  const { service, trip } = setup();
  trip.endHubId = null;
  trip.reservation = { destinationHubId: 'hub-2' } as TripRecord['reservation'];
  const res = await service.checkReturnConditions('trip-1');
  assert.equal(res.returnHubId, 'hub-2');
  await rejectsWith(service.checkReturnConditions('trip-1', 'hub-1'), TripErrorCode.WRONG_RETURN_HUB);
});

test('confirmReturn rejects out-of-zone, missing position, unlocked and wrong hub without touching the DB', async () => {
  const far = setup({ position: { latitude: HUB_2.lat + 0.0019, longitude: HUB_2.lng, timestamp: new Date() } });
  await rejectsWith(far.service.confirmReturn('trip-1', { returnHubId: 'hub-2' }), TripErrorCode.OUTSIDE_RETURN_ZONE);

  const blind = setup({ position: null });
  await rejectsWith(blind.service.confirmReturn('trip-1', { returnHubId: 'hub-2' }), TripErrorCode.OUTSIDE_RETURN_ZONE);

  const unlocked = setup({ locked: false });
  await rejectsWith(unlocked.service.confirmReturn('trip-1', { returnHubId: 'hub-2' }), TripErrorCode.VEHICLE_NOT_LOCKED);

  const wrongHub = setup();
  await rejectsWith(wrongHub.service.confirmReturn('trip-1', { returnHubId: 'hub-1' }), TripErrorCode.WRONG_RETURN_HUB);

  for (const ctx of [far, blind, unlocked, wrongHub]) assert.equal(ctx.txCalls.length, 0);
});

test('confirmReturn completes the trip at the destination hub when all checks pass', async () => {
  const { service, txCalls } = setup();
  const summary = await service.confirmReturn('trip-1', { returnHubId: 'hub-2', parkingSpaceId: 'space-9' });
  assert.equal(summary.status, TripStatus.COMPLETED);
  assert.equal(txCalls.length, 1);
  assert.equal(txCalls[0]!.returnHubId, 'hub-2');
  assert.equal(txCalls[0]!.vehicleId, 'vehicle-1');
  assert.equal(txCalls[0]!.preferredSpaceId, 'space-9');
});
