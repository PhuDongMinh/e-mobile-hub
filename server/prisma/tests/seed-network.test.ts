import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { HUB_NETWORK } from '../data/hub-network.js';
import {
  HUBS, PARKING_SPACES, CHARGING_POINTS, VEHICLES, USERS, VEHICLE_RESERVATIONS,
  PARKING_RESERVATIONS, CHARGING_RESERVATIONS, TRIPS, DISPATCH_ORDERS, INCIDENTS,
  MAINTENANCE_TASKS, MAINTENANCE_TEAMS,
} from '../data/seed-data.js';
import { validateSeedNetwork } from '../data/validate-network.js';
import { VEHICLES as CONFIGURED_VEHICLES } from '../data/vehicles.js';
import { PARKING_SPACES as CONFIGURED_PARKING } from '../data/parking-spaces.js';
import { CHARGING_POINTS as CONFIGURED_CHARGING } from '../data/charging-points.js';

const network = { hubs: HUBS, parkingSpaces: PARKING_SPACES, chargingPoints: CHARGING_POINTS, vehicles: VEHICLES };

test('seed consumes explicit inventory directly and validation preserves configured fields', () => {
  assert.strictEqual(VEHICLES, CONFIGURED_VEHICLES);
  assert.strictEqual(PARKING_SPACES, CONFIGURED_PARKING);
  assert.strictEqual(CHARGING_POINTS, CONFIGURED_CHARGING);
  const configured = structuredClone(network);
  const first = configured.vehicles[0];
  assert.ok(first);
  first.currentBatterySoc = 17;
  first.totalDistanceKm = 1234.56;
  first.status = 'MAINTENANCE';
  const before = structuredClone(configured);
  validateSeedNetwork(configured);
  assert.deepEqual(configured, before);
  configured.vehicles.shift();
  assert.throws(() => validateSeedNetwork(configured), /Fleet size mismatch/);
});

test('campus inventory has eight usable hubs at the requested scale', () => {
  validateSeedNetwork(network);
  assert.equal(HUBS.length, 8);
  assert.equal(VEHICLES.length, 4000);
  assert.equal(PARKING_SPACES.length, 4620);
  assert.equal(CHARGING_POINTS.length, 320);
  for (const site of HUB_NETWORK) {
    const hub = HUBS.find((row) => row.id === site.id);
    assert.ok(hub?.totalParkingCapacity !== undefined && hub.totalParkingCapacity >= 500 && hub.totalParkingCapacity <= 600);
    assert.ok(typeof hub?.maxHubPowerKw === 'number' && hub.maxHubPowerKw >= 30);
    assert.equal(site.fleetSize, 500);
    for (const type of ['type-1', 'type-2', 'type-3'] as const) {
      assert.ok(VEHICLES.some((row) => row.currentHubId === site.id && row.vehicleTypeId === type && row.status === 'AVAILABLE'));
      assert.ok(PARKING_SPACES.some((row) => row.hubId === site.id && row.status === 'AVAILABLE' &&
        row.allowedVehicleType === ({ 'type-1': 'E_BIKE', 'type-2': 'E_MOTORCYCLE', 'type-3': 'E_MOPED' }[type])));
    }
    assert.ok(CHARGING_POINTS.some((row) => row.hubId === site.id && row.status === 'AVAILABLE' &&
      PARKING_SPACES.some((bay) => bay.id === row.parkingSpaceId && bay.allocationType !== 'SHARED_ONLY' && bay.status === 'AVAILABLE')));
  }
  assert.equal(VEHICLES.some((row) => !/^vehicle-H0[1-8]-\d{3}$/.test(row.id ?? '')), false);
  assert.equal(CHARGING_POINTS.some((row) => !/^charging-H0[1-8]-\d{3}$/.test(row.id ?? '')), false);
  assert.equal(PARKING_SPACES.some((row) => !/^parking-H0[1-8]-(fleet|private)-\d{3}$/.test(row.id ?? '')), false);
  const clearBayChargers = CHARGING_POINTS.filter(
    (cp) => cp.hubId === 'hub-1' && cp.status === 'OCCUPIED' &&
      PARKING_SPACES.some((bay) => bay.id === cp.parkingSpaceId && bay.status === 'OCCUPIED'),
  );
  assert.equal(clearBayChargers.length, 6);
});

test('retained demo scenarios and maintenance teams reference existing hubs and bays', () => {
  const hubs = new Set(HUBS.map((row) => row.id));
  const bays = new Set(PARKING_SPACES.map((row) => row.id));
  const vehicles = new Set(VEHICLES.map((row) => row.id));
  const records: object[] = [...USERS, ...VEHICLE_RESERVATIONS, ...PARKING_RESERVATIONS,
    ...CHARGING_RESERVATIONS, ...TRIPS, ...DISPATCH_ORDERS, ...INCIDENTS, ...MAINTENANCE_TASKS];
  for (const record of records) {
    const row = record as Record<string, unknown>;
    for (const key of ['hubId', 'managedHubId', 'pickupHubId', 'destinationHubId', 'startHubId', 'endHubId', 'fromHubId', 'toHubId']) {
      if (typeof row[key] === 'string') assert.ok(hubs.has(row[key]), `Unknown ${key} in ${row.id}`);
    }
    for (const key of ['parkingSpaceId', 'startParkingSpaceId', 'endParkingSpaceId']) {
      if (typeof row[key] === 'string') assert.ok(bays.has(row[key]), `Unknown ${key} in ${row.id}`);
    }
    if (typeof row.vehicleId === 'string') assert.ok(vehicles.has(row.vehicleId), `Unknown vehicle in ${row.id}`);
  }
  for (const team of MAINTENANCE_TEAMS) assert.deepEqual(team.hubIds, HUB_NETWORK.map((site) => site.id));
});

test('preflight rejects double parking and a capacity that disagrees with actual bays', () => {
  const invalidVehicles = structuredClone(network);
  const [first, second] = invalidVehicles.vehicles.filter((row) => row.currentHubId === 'hub-1' && row.currentParkingSpaceId);
  assert.ok(first && second);
  second.currentParkingSpaceId = first.currentParkingSpaceId ?? null;
  second.vehicleTypeId = first.vehicleTypeId;
  assert.throws(() => validateSeedNetwork(invalidVehicles), /Two vehicles share bay/);
  const invalidCapacity = structuredClone(network);
  assert.ok(invalidCapacity.hubs[0]);
  invalidCapacity.hubs[0].totalParkingCapacity = 1;
  assert.throws(() => validateSeedNetwork(invalidCapacity), /Parking capacity mismatch/);
});

type Point = [number, number]; // longitude, latitude
interface Way { id: string; tags: Record<string, string>; coordinates: Point[] }
interface Evidence {
  sites: Array<{ id: string; latitude: number; longitude: number; siteWayId: string | null }>;
  ways: Way[];
}
const evidence = JSON.parse(readFileSync(new URL('../data/hub-site-evidence.json', import.meta.url), 'utf8')) as Evidence;

function inside([x, y]: Point, ring: Point[]): boolean {
  let result = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]; const b = ring[j];
    if (a && b && (a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) result = !result;
  }
  return result;
}

function distanceToWay(point: Point, coordinates: Point[]): number {
  const xScale = 111195 * Math.cos(point[1] * Math.PI / 180);
  const project = ([x, y]: Point): Point => [(x - point[0]) * xScale, (y - point[1]) * 111195];
  let nearest = Infinity;
  for (let index = 1; index < coordinates.length; index += 1) {
    const start = coordinates[index - 1]; const end = coordinates[index];
    if (!start || !end) continue;
    const [ax, ay] = project(start); const [bx, by] = project(end);
    const dx = bx - ax; const dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0;
    nearest = Math.min(nearest, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return nearest;
}

test('ground pins stay in their mapped site and outside mapped water, buildings and traffic lanes', () => {
  assert.equal(evidence.sites.length, 8);
  for (const site of HUBS) {
    assert.ok(site.latitude >= 10.84 && site.latitude <= 10.915 && site.longitude >= 106.75 && site.longitude <= 106.84);
    const proof = evidence.sites.find((row) => row.id === site.id);
    assert.ok(proof);
    assert.equal(site.latitude, proof.latitude);
    assert.equal(site.longitude, proof.longitude);
    const point: Point = [site.longitude, site.latitude];
    if (proof.siteWayId) {
      const boundary = evidence.ways.find((way) => way.id === proof.siteWayId);
      assert.ok(boundary && inside(point, boundary.coordinates), `${site.id} is outside its site`);
    }
    for (const way of evidence.ways) {
      const tags = way.tags;
      if (tags.natural === 'water' || tags.waterway === 'riverbank') {
        assert.ok(!inside(point, way.coordinates) && distanceToWay(point, way.coordinates) >= 7.9, `${site.id} overlaps water ${way.id}`);
      }
      if (tags.building) {
        assert.ok(!inside(point, way.coordinates) && distanceToWay(point, way.coordinates) >= 1.9, `${site.id} overlaps building ${way.id}`);
      }
      if (tags.highway) {
        const pedestrian = ['footway', 'path', 'steps', 'pedestrian', 'cycleway'].includes(tags.highway);
        const clearance = pedestrian ? 1.9 : tags.highway === 'service' ? 4.9 : 6.9;
        assert.ok(distanceToWay(point, way.coordinates) >= clearance, `${site.id} overlaps a mapped lane ${way.id}`);
      }
    }
  }
});
