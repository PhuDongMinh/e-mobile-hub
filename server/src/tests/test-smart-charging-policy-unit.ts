import assert from 'node:assert/strict';
import {
  ChargingPointStatus,
  ChargingPolicyPriority,
  ChargingSessionStatus,
  HubStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  Role,
  SmartChargingPolicyStatus,
  SpaceAllocationType,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { ChargingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import {
  generateRandomBase32Code,
  parsePolicyNumber,
} from '../core/utils/code-generator.util.js';
import {
  allocateHubChargingPower,
  estimateBatterySocProgress,
  resolveSafeObcFloorKw,
} from '../modules/charging/charging-physics.util.js';
import {
  ChargingPoint,
  ChargingReservation,
  ChargingSession,
  SmartChargingPolicy,
} from '../modules/charging/charging.model.js';
import { ChargingService } from '../modules/charging/charging.service.js';
import {
  ChargingPolicyService,
  computeFleetQueuePriority,
  DEFAULT_POLICY_ID,
  getPolicyWindowDurationMinutes,
  isPolicyInScheduleWindow,
  resolveActivePolicyFromList,
} from '../modules/charging/charging-policy.service.js';
import type { IChargingPolicyRepository, PolicyRankMutation } from '../modules/charging/repository/charging-policy.repo.js';
import type { IChargingRepository } from '../modules/charging/repository/charging.repo.js';
import type { IParkingRepository } from '../modules/parking/repository/parking.repo.js';
import type { ParkingSpace } from '../modules/parking/parking.model.js';
import type { Vehicle, VehicleType } from '../modules/vehicles/vehicle.model.js';
import { estimateRouteBatteryRequirement } from '../modules/vehicles/vehicle.service.js';

function createInMemoryPolicyRepo(initial: SmartChargingPolicy[]): IChargingPolicyRepository {
  const store = new Map<string, SmartChargingPolicy>(initial.map((p) => [p.id, structuredClone(p)]));
  return {
    async findAllPolicies() {
      return [...store.values()].sort((a, b) => a.id.localeCompare(b.id));
    },
    async findActivePolicies() {
      return [...store.values()].filter((p) => p.isActive).sort((a, b) => a.id.localeCompare(b.id));
    },
    async findPolicyById(id: string) {
      return store.get(id) ?? null;
    },
    async findHubById(hubId: string) {
      return ['hub-1', 'hub-2', 'hub-3'].includes(hubId) ? { id: hubId } : null;
    },
    async createPolicy(policy: SmartChargingPolicy) {
      store.set(policy.id, structuredClone(policy));
      return policy;
    },
    async updatePolicy(id: string, changes: Partial<SmartChargingPolicy>) {
      const existing = store.get(id);
      if (!existing) return null;
      const updated = { ...existing, ...changes, updatedAt: new Date() };
      store.set(id, updated);
      return updated;
    },
    async setPolicyActive(id: string, isActive: boolean, priorityRank?: number | null) {
      const existing = store.get(id);
      if (!existing) return null;
      const updated = {
        ...existing,
        isActive,
        priorityRank: priorityRank !== undefined ? priorityRank : existing.priorityRank ?? null,
        updatedAt: new Date(),
      };
      store.set(id, updated);
      return updated;
    },
    async applyRankMutationsTx(mutations: PolicyRankMutation[]) {
      for (const m of mutations) {
        const existing = store.get(m.id);
        if (!existing) continue;
        store.set(m.id, {
          ...existing,
          ...m.changes,
          updatedAt: new Date(),
        });
      }
    },
    async deletePolicy(id: string) {
      return store.delete(id);
    },
  };
}

async function runUnitTests() {
  const baseDate = new Date('2026-11-16T17:30:00+07:00'); // Monday 17:30 VN

  const defaultPolicy: SmartChargingPolicy = {
    id: DEFAULT_POLICY_ID,
    hubId: null,
    name: 'Default policy',
    parameters: {
      startTime: '00:00',
      endTime: '23:59',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      priority: 'fifo',
      minimumVehicleBatteryPercent: 30,
    },
    isActive: true,
    priorityRank: 999,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
  };

  // 0. Base32 Code Generator & POL-XXX parsing
  for (const prefix of ['CHG', 'FLT', 'PK', 'DO']) {
    const code = generateRandomBase32Code(prefix, 6);
    assert.match(code, new RegExp(`^${prefix}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$`));
  }
  assert.equal(parsePolicyNumber('POL-010'), 10);
  assert.equal(parsePolicyNumber('POL-002'), 2);

  // 1. Free-style time windows & duration calculation
  assert.equal(getPolicyWindowDurationMinutes('16:15', '20:45'), 270);
  assert.equal(getPolicyWindowDurationMinutes('22:30', '05:45'), 435);
  assert.equal(getPolicyWindowDurationMinutes('00:00', '00:00'), 1440);

  const crossMidnightPolicy = {
    id: 'POL-002',
    hubId: null,
    name: 'Overnight',
    isActive: true,
    status: SmartChargingPolicyStatus.ACTIVE,
    isDefault: false,
    startTime: '22:30',
    endTime: '05:45',
    days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    priority: ChargingPolicyPriority.BATTERY_FIRST,
    minimumVehicleBatteryPercent: 20,
  };
  assert.equal(isPolicyInScheduleWindow(crossMidnightPolicy, new Date('2026-11-16T23:15:00+07:00')), true);
  assert.equal(isPolicyInScheduleWindow(crossMidnightPolicy, new Date('2026-11-16T04:00:00+07:00')), true);
  assert.equal(isPolicyInScheduleWindow(crossMidnightPolicy, new Date('2026-11-16T12:00:00+07:00')), false);

  const fullDaySameTime = { ...crossMidnightPolicy, startTime: '00:00', endTime: '00:00' };
  assert.equal(isPolicyInScheduleWindow(fullDaySameTime, baseDate), true);

  // 2. Strict Manual Priority Rank Index (1 > 2 > 3... > POL-001 at 999), scoped to matching hub & schedule
  const wideNetwork: SmartChargingPolicy = {
    id: 'POL-002',
    hubId: null,
    name: 'Daytime Network',
    parameters: {
      startTime: '07:00',
      endTime: '21:00',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      priority: 'fifo',
      minimumVehicleBatteryPercent: 25,
    },
    priorityRank: 2,
    isActive: true,
    createdAt: baseDate,
    updatedAt: new Date('2026-11-16T12:00:00Z'),
  };
  const narrowNetwork: SmartChargingPolicy = {
    id: 'POL-003',
    hubId: null,
    name: 'Peak Network',
    parameters: {
      startTime: '16:15',
      endTime: '19:45',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      priority: 'battery_first',
      minimumVehicleBatteryPercent: 20,
    },
    priorityRank: 1,
    isActive: true,
    createdAt: baseDate,
    updatedAt: new Date('2026-11-16T10:00:00Z'),
  };
  const hubScoped: SmartChargingPolicy = {
    id: 'POL-004',
    hubId: 'hub-1',
    name: 'Hub-1 Dispatch Surge',
    parameters: {
      startTime: '08:00',
      endTime: '22:00',
      days: ['Mon'],
      priority: 'departure_first',
      minimumVehicleBatteryPercent: 40,
    },
    priorityRank: 1,
    isActive: true,
    createdAt: baseDate,
    updatedAt: new Date('2026-11-16T09:00:00Z'),
  };

  const hubScopedLowerRank: SmartChargingPolicy = {
    ...hubScoped,
    priorityRank: 2,
  };
  assert.equal(resolveActivePolicyFromList([defaultPolicy, wideNetwork, narrowNetwork, hubScoped], 'hub-1', baseDate).id, 'POL-004');
  assert.equal(
    resolveActivePolicyFromList([defaultPolicy, wideNetwork, narrowNetwork, hubScopedLowerRank], 'hub-1', baseDate).id,
    'POL-004',
    'Option 1: Hub-scoped policy always overrides Global policy in matching schedule window regardless of numeric rank'
  );
  assert.equal(resolveActivePolicyFromList([defaultPolicy, wideNetwork, narrowNetwork, hubScoped], 'hub-2', baseDate).id, 'POL-003');
  const sundayEff = resolveActivePolicyFromList([defaultPolicy, wideNetwork, narrowNetwork, hubScoped], 'hub-1', new Date('2026-11-15T17:30:00+07:00'));
  assert.equal(sundayEff.id, 'POL-001');
  assert.equal(sundayEff.priority, 'fifo');
  assert.equal(sundayEff.minimumVehicleBatteryPercent, 30);

  // 3. Multi-Tier Weighted Scoring normalized [0..100] (Force [70..100] > Non-forced [0..70))
  const batPolicy = { priority: ChargingPolicyPriority.BATTERY_FIRST, minimumVehicleBatteryPercent: 20 };
  const vehA = computeFleetQueuePriority(
    {
      batteryPercent: 18,
      departureTime: new Date(baseDate.getTime() + 60 * 60_000),
      createdAt: baseDate,
    },
    batPolicy,
    baseDate
  );
  const vehB = computeFleetQueuePriority(
    {
      batteryPercent: 18,
      departureTime: new Date(baseDate.getTime() + 6 * 60 * 60_000),
      createdAt: new Date(baseDate.getTime() - 30 * 60_000),
    },
    batPolicy,
    baseDate
  );
  assert.ok(vehA.priorityScore > vehB.priorityScore);

  const forcedHighBat = computeFleetQueuePriority(
    { batteryPercent: 75, createdAt: baseDate, isForced: true },
    batPolicy,
    baseDate
  );
  assert.ok(
    forcedHighBat.priorityScore >= 70 &&
      forcedHighBat.priorityScore <= 100 &&
      forcedHighBat.priorityScore > vehA.priorityScore,
    'Tier 0 Force [70..100] strictly outranks non-forced below-threshold vehicles [0..70)'
  );

  // 3b. FIFO strict ordering: Force > Normal; within same tier, earlier arrival strictly beats lower battery
  const fifoPolicy = { priority: ChargingPolicyPriority.FIFO, minimumVehicleBatteryPercent: 60 };
  const fifoEarlierHigherBat = computeFleetQueuePriority(
    { batteryPercent: 45, createdAt: new Date(baseDate.getTime() - 5 * 60_000), isForced: false },
    fifoPolicy,
    baseDate
  );
  const fifoLaterLowerBat = computeFleetQueuePriority(
    { batteryPercent: 20, createdAt: new Date(baseDate.getTime() - 1 * 60_000), isForced: false },
    fifoPolicy,
    baseDate
  );
  const fifoForcedLater = computeFleetQueuePriority(
    { batteryPercent: 55, createdAt: baseDate, isForced: true },
    fifoPolicy,
    baseDate
  );
  assert.ok(
    fifoEarlierHigherBat.priorityScore > fifoLaterLowerBat.priorityScore,
    'FIFO: earlier arrival must outrank later arrival even with higher battery SoC'
  );
  assert.ok(
    fifoForcedLater.priorityScore >= 70 && fifoForcedLater.priorityScore > fifoEarlierHigherBat.priorityScore,
    'FIFO: Force vehicle still strictly outranks non-forced vehicles'
  );

  // 4. ChargingPolicyService: No RAM fallback when POL-001 absent; numeric ID sort
  const emptyService = new ChargingPolicyService(createInMemoryPolicyRepo([]));
  await assert.rejects(
    () => emptyService.getPolicy(DEFAULT_POLICY_ID),
    (err: any) => err.errorCode === ChargingErrorCode.POLICY_NOT_FOUND
  );
  assert.throws(
    () => resolveActivePolicyFromList([], 'hub-1', baseDate),
    (err: any) => err.errorCode === ChargingErrorCode.POLICY_NOT_FOUND
  );

  const repo = createInMemoryPolicyRepo([defaultPolicy, wideNetwork, narrowNetwork]);
  const service = new ChargingPolicyService(repo);
  await assert.rejects(
    () => service.updatePolicy('POL-001', { minimumVehicleBatteryPercent: 10 }),
    (err: any) => err.errorCode === ChargingErrorCode.DEFAULT_POLICY_IMMUTABLE
  );
  await assert.rejects(
    () => service.deletePolicy('POL-001'),
    (err: any) => err.errorCode === ChargingErrorCode.DEFAULT_POLICY_IMMUTABLE
  );

  // Verify strict priorityRank sorting: active rank 1 (POL-003), rank 2 (POL-002), fallback 999 (POL-001), then inactive (POL-010)
  await repo.createPolicy({ ...wideNetwork, id: 'POL-010', name: 'Tenth', isActive: false, priorityRank: null });
  const listedIds = (await service.listPolicies()).map((p) => p.id);
  assert.deepEqual(listedIds, ['POL-003', 'POL-002', 'POL-001', 'POL-010']);

  const activated10 = await service.activatePolicy('POL-010');
  assert.equal(activated10.priorityRank, 3, 'Activating from inactive appends to K + 1 (ranks 1,2 occupied -> 3)');
  await service.updatePolicy('POL-010', { priorityRank: 1 });
  assert.equal((await service.getPolicy('POL-010')).priorityRank, 1);
  assert.equal((await service.getPolicy('POL-003')).priorityRank, 2);
  assert.equal((await service.getPolicy('POL-002')).priorityRank, 3);
  await service.deactivatePolicy('POL-010');
  assert.equal((await service.getPolicy('POL-010')).priorityRank, null);
  assert.equal((await service.getPolicy('POL-003')).priorityRank, 1, 'Deactivating rank 1 compacts remaining ranks up');
  await service.deletePolicy('POL-010');

  // Verify EC-05 (startTime === endTime blocked) & EC-03 (unknown hubId blocked)
  await assert.rejects(
    () =>
      service.createPolicy({
        name: 'Zero Window',
        startTime: '08:00',
        endTime: '08:00',
        days: ['Mon'],
        priority: 'fifo',
        minimumVehicleBatteryPercent: 30,
      }),
    (err: any) => err.errorCode === ChargingErrorCode.INVALID_POLICY_DATA
  );
  await assert.rejects(
    () =>
      service.createPolicy({
        hubId: 'hub-999',
        name: 'Bad Hub',
        startTime: '08:00',
        endTime: '12:00',
        days: ['Mon'],
        priority: 'fifo',
        minimumVehicleBatteryPercent: 30,
      }),
    (err: any) => err.statusCode === 404
  );

  // 4a-bis. Hub Operator Policy RBAC & Scoped Independent Ranking (Option 1)
  const unitSysActor = { id: 'sys-1', email: 'sys@demo.com', role: Role.SYSTEM_OPERATOR, fullName: 'Sys', managedHubId: null };
  const unitHubOp1 = { id: 'ho-1', email: 'hub@demo.com', role: Role.HUB_OPERATOR, fullName: 'Hub1 Op', managedHubId: 'hub-1' };

  const globalInactive = await service.createPolicy(
    { name: 'Global Draft', hubId: null, startTime: '09:00', endTime: '11:00', days: ['Mon'], priority: 'fifo', minimumVehicleBatteryPercent: 30 },
    unitSysActor
  );
  const hub2Pol = await service.createPolicy(
    { name: 'Hub 2 Peak', hubId: 'hub-2', startTime: '09:00', endTime: '11:00', days: ['Mon'], priority: 'battery_first', minimumVehicleBatteryPercent: 35 },
    unitSysActor
  );
  await service.activatePolicy(hub2Pol.id, undefined, unitSysActor);

  // Hub Operator 1 creates 2 policies for hub-1; activating each inserts at rank #1 of hub-1 without touching Global ranks
  const h1PolA = await service.createPolicy(
    { name: 'Hub 1 Morning', startTime: '07:00', endTime: '10:00', days: ['Mon'], priority: 'battery_first', minimumVehicleBatteryPercent: 35 },
    unitHubOp1
  );
  assert.equal(h1PolA.hubId, 'hub-1');
  const h1PolB = await service.createPolicy(
    { name: 'Hub 1 Evening', hubId: 'hub-1', startTime: '17:00', endTime: '20:00', days: ['Mon'], priority: 'departure_first', minimumVehicleBatteryPercent: 40 },
    unitHubOp1
  );
  const actA = await service.activatePolicy(h1PolA.id, undefined, unitHubOp1);
  assert.equal(actA.priorityRank, 1, 'First active Hub policy gets rank #1 within hub-1');
  const actB = await service.activatePolicy(h1PolB.id, undefined, unitHubOp1);
  assert.equal(actB.priorityRank, 1, 'Newly activated Hub policy auto-inserts at rank #1 within hub-1');
  assert.equal((await service.getPolicy(h1PolA.id, unitHubOp1)).priorityRank, 2, 'Previous hub-1 policy shifts to rank #2');
  assert.equal((await service.getPolicy('POL-003', unitHubOp1)).priorityRank, 1, 'Global policy rank #1 remains untouched');

  // Hub Operator 1 listPolicies visibility: own hub policies + active global policies ONLY
  const hoVisibleIds = (await service.listPolicies(unitHubOp1)).map((p) => p.id);
  assert.ok(hoVisibleIds.includes(h1PolA.id) && hoVisibleIds.includes(h1PolB.id), 'Sees own hub policies');
  assert.ok(hoVisibleIds.includes('POL-003') && hoVisibleIds.includes('POL-001'), 'Sees active global policies');
  assert.ok(!hoVisibleIds.includes(globalInactive.id), 'Must NOT see inactive global policy');
  assert.ok(!hoVisibleIds.includes(hub2Pol.id), 'Must NOT see other hub policy');

  // Hub Operator 1 forbidden from reading/mutating out-of-scope or global policies
  await assert.rejects(() => service.getPolicy(globalInactive.id, unitHubOp1), (err: any) => err.statusCode === 403);
  await assert.rejects(() => service.getPolicy(hub2Pol.id, unitHubOp1), (err: any) => err.statusCode === 403);
  await assert.rejects(
    () => service.createPolicy({ name: 'Bad Global', hubId: null, startTime: '08:00', endTime: '10:00', days: ['Mon'], priority: 'fifo', minimumVehicleBatteryPercent: 30 }, unitHubOp1),
    (err: any) => err.statusCode === 403
  );
  await assert.rejects(
    () => service.createPolicy({ name: 'Bad Hub2', hubId: 'hub-2', startTime: '08:00', endTime: '10:00', days: ['Mon'], priority: 'fifo', minimumVehicleBatteryPercent: 30 }, unitHubOp1),
    (err: any) => err.statusCode === 403
  );
  await assert.rejects(() => service.updatePolicy('POL-003', { name: 'Hacked' }, unitHubOp1), (err: any) => err.statusCode === 403);
  await assert.rejects(() => service.deactivatePolicy('POL-003', unitHubOp1), (err: any) => err.statusCode === 403);
  await assert.rejects(() => service.deletePolicy(hub2Pol.id, unitHubOp1), (err: any) => err.statusCode === 403);
  await assert.rejects(() => service.updatePolicy(h1PolA.id, { hubId: null }, unitHubOp1), (err: any) => err.statusCode === 403);

  // Cleanup scoped test policies
  await service.deletePolicy(h1PolA.id, unitHubOp1);
  await service.deletePolicy(h1PolB.id, unitHubOp1);
  await service.deletePolicy(globalInactive.id, unitSysActor);
  await service.deletePolicy(hub2Pol.id, unitSysActor);

  // 4b. Dynamic Power Sharing (4 discrete weights + OCPP 40% OBC safe floor + Priority Hold 0 kW + Piecewise Checkpointing)
  assert.equal(resolveSafeObcFloorKw(3.5, VehicleCategory.E_MOTORCYCLE), 1.4);
  assert.equal(resolveSafeObcFloorKw(1.5, VehicleCategory.E_MOPED), 0.6);
  assert.equal(resolveSafeObcFloorKw(0.5, VehicleCategory.E_BIKE), 0.5);

  const shared = allocateHubChargingPower(4.0, [
    {
      reservationId: 'r-force',
      source: 'HUB_VEHICLE',
      vehicleCategory: VehicleCategory.E_MOTORCYCLE,
      chargerMaxPowerKw: 7.0,
      vehicleMaxChargingPowerKw: 3.5,
      isForced: true,
    },
    {
      reservationId: 'r-normal',
      source: 'HUB_VEHICLE',
      vehicleCategory: VehicleCategory.E_MOTORCYCLE,
      chargerMaxPowerKw: 7.0,
      vehicleMaxChargingPowerKw: 3.5,
      isForced: false,
      isBelowThreshold: false,
    },
  ]);
  assert.equal(shared.isPowerSharingActive, true);
  assert.ok(shared.totalAllocatedPowerKw <= 4.0);
  const fAlloc = shared.allocations.get('r-force')!;
  const nAlloc = shared.allocations.get('r-normal')!;
  assert.ok(fAlloc.allocatedPowerKw > nAlloc.allocatedPowerKw, 'Higher discrete weight (2.0 > 1.0) receives more kW under water-filling');
  assert.ok(nAlloc.allocatedPowerKw >= 1.4, 'Respects OCPP 40% OBC safe floor (1.40 kW)');

  const extreme = allocateHubChargingPower(2.0, [
    {
      reservationId: 'r-1',
      source: 'HUB_VEHICLE',
      vehicleCategory: VehicleCategory.E_MOTORCYCLE,
      chargerMaxPowerKw: 7.0,
      vehicleMaxChargingPowerKw: 3.5,
      isForced: true,
    },
    {
      reservationId: 'r-2',
      source: 'HUB_VEHICLE',
      vehicleCategory: VehicleCategory.E_MOTORCYCLE,
      chargerMaxPowerKw: 7.0,
      vehicleMaxChargingPowerKw: 3.5,
      isForced: false,
      isBelowThreshold: false,
    },
  ]);
  assert.equal(extreme.allocations.get('r-2')?.isPriorityHold, true);
  assert.equal(extreme.allocations.get('r-2')?.allocatedPowerKw, 0);
  assert.equal(extreme.allocations.get('r-1')?.allocatedPowerKw, 2.0);

  // Piecewise Checkpointing prevents SoC regression when power drops mid-session
  const seg1 = estimateBatterySocProgress({
    elapsedMs: 10 * 60_000,
    allocatedPowerKw: 3.5,
    startingTotalEnergyKwh: 0,
    batteryStartSoc: 20,
    targetBatterySoc: 80,
    batteryCapacityKwh: 3.9,
    speedMultiplier: 1,
  });
  const seg2 = estimateBatterySocProgress({
    elapsedMs: 10 * 60_000,
    allocatedPowerKw: 1.4,
    startingTotalEnergyKwh: seg1.nextTotalEnergyKwh,
    batteryStartSoc: 20,
    targetBatterySoc: 80,
    batteryCapacityKwh: 3.9,
    speedMultiplier: 1,
  });
  assert.ok(seg2.nextSocPercent >= seg1.nextSocPercent, 'Piecewise checkpointing guarantees monotonic SoC');

  // Route battery requirement enforces policy minimumVehicleBatteryPercent floor
  const routeReq = estimateRouteBatteryRequirement(
    { id: 'hub-1', name: 'H1', latitude: 10.88, longitude: 106.80, totalParkingCapacity: 10, maxHubPowerKw: 40, status: HubStatus.ACTIVE, createdAt: baseDate, updatedAt: baseDate },
    { id: 'hub-2', name: 'H2', latitude: 10.881, longitude: 106.801, totalParkingCapacity: 10, maxHubPowerKw: 40, status: HubStatus.ACTIVE, createdAt: baseDate, updatedAt: baseDate },
    50,
    40
  );
  assert.equal(routeReq.requiredBatterySoc, 40);

  // 5. ChargingService Strategy 1 + Tier 0 Force + departure_first + Phase 1/2 Clear Bay & Auto-Swap
  const reservations = new Map<string, ChargingReservation>();
  const sessions = new Map<string, ChargingSession>();
  const vehicleTypesList: VehicleType[] = [
    { id: 'type-2', name: 'Dat Bike Weaver++', category: VehicleCategory.E_MOTORCYCLE, batteryCapacityKwh: 3.9, maxRangeKm: 120, maxChargingPowerKw: 3.5, createdAt: baseDate, updatedAt: baseDate },
  ];
  const vehicles = new Map<string, Vehicle>([
    ['veh-a', { id: 'veh-a', vehicleTypeId: 'type-2', code: 'EM-01', plateNumber: null, currentHubId: 'hub-1', currentParkingSpaceId: null, status: VehicleStatus.RELOCATING, currentBatterySoc: 28, totalDistanceKm: 10, createdAt: baseDate, updatedAt: baseDate }],
    ['veh-b', { id: 'veh-b', vehicleTypeId: 'type-2', code: 'EM-02', plateNumber: null, currentHubId: 'hub-1', currentParkingSpaceId: null, status: VehicleStatus.AVAILABLE, currentBatterySoc: 15, totalDistanceKm: 10, createdAt: baseDate, updatedAt: baseDate }],
    ['veh-c', { id: 'veh-c', vehicleTypeId: 'type-2', code: 'EM-03', plateNumber: null, currentHubId: 'hub-1', currentParkingSpaceId: null, status: VehicleStatus.AVAILABLE, currentBatterySoc: 45, totalDistanceKm: 10, createdAt: baseDate, updatedAt: baseDate }],
  ]);
  const pendingDispatchIds = new Set<string>(['veh-a']);
  const departureDeadlines = new Map<string, Date>([
    ['veh-a', new Date(baseDate.getTime() + 45 * 60_000)],
  ]);
  const spaces = new Map<string, ParkingSpace>([
    ['sp-priv', { id: 'sp-priv', hubId: 'hub-1', slotNumber: 'P-P01', allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, status: ParkingSpaceStatus.AVAILABLE, createdAt: baseDate, updatedAt: baseDate }],
    ['sp-flex', { id: 'sp-flex', hubId: 'hub-1', slotNumber: 'P-F01', allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, status: ParkingSpaceStatus.AVAILABLE, createdAt: baseDate, updatedAt: baseDate }],
  ]);
  const chargers = new Map<string, ChargingPoint>([
    ['cp-1', { id: 'cp-1', hubId: 'hub-1', parkingSpaceId: 'sp-priv', code: 'CP-01', model: 'AC 7kW', maxPowerKw: 7, status: ChargingPointStatus.AVAILABLE, createdAt: baseDate, updatedAt: baseDate }],
    ['cp-2', { id: 'cp-2', hubId: 'hub-1', parkingSpaceId: 'sp-flex', code: 'CP-02', model: 'AC 7kW', maxPowerKw: 7, status: ChargingPointStatus.AVAILABLE, createdAt: baseDate, updatedAt: baseDate }],
  ]);

  const mockChargingRepo = {
    async findHubById(id: string) {
      return id === 'hub-1'
        ? { id: 'hub-1', name: 'Campus Core', latitude: 10.8, longitude: 106.8, totalParkingCapacity: 10, maxHubPowerKw: 4.0, status: HubStatus.ACTIVE, createdAt: baseDate, updatedAt: baseDate }
        : null;
    },
    async findVehicleById(id: string) {
      return vehicles.get(id) ?? null;
    },
    async findVehicleTypes() {
      return vehicleTypesList;
    },
    async findParkedVehiclesBySpaceIds(spaceIds: string[]) {
      const map = new Map<string, Vehicle>();
      for (const v of vehicles.values()) {
        if (v.currentParkingSpaceId && spaceIds.includes(v.currentParkingSpaceId)) {
          map.set(v.currentParkingSpaceId, v);
        }
      }
      return map;
    },
    async findPendingDispatchVehicleIds(ids: string[]) {
      return new Set(ids.filter((id) => pendingDispatchIds.has(id)));
    },
    async findActiveChargingForRebalance(hubId: string) {
      return [...sessions.values()]
        .filter((s) => s.status === ChargingSessionStatus.CHARGING)
        .map((s) => {
          const r = reservations.get(s.chargingReservationId)!;
          const ch = chargers.get(r.chargingPointId) ?? null;
          const sp = ch?.parkingSpaceId ? (spaces.get(ch.parkingSpaceId) ?? null) : null;
          const v = r.vehicleId ? (vehicles.get(r.vehicleId) ?? null) : null;
          const vt = v ? (vehicleTypesList.find((t) => t.id === v.vehicleTypeId) ?? null) : null;
          return { reservation: r, session: s, charger: ch, space: sp, linkedParking: null, vehicle: v, vehicleType: vt };
        })
        .filter((rec) => rec.reservation.hubId === hubId);
    },
    async applyPowerAllocationCheckpointsTx(updates: any[]) {
      for (const u of updates) {
        const r = reservations.get(u.reservationId);
        if (r) r.allocatedPowerKw = u.allocatedPowerKw;
        const s = sessions.get(u.sessionId);
        if (s) {
          s.totalEnergyKwh = u.totalEnergyKwh;
          if (u.currentBattery !== null) s.currentBattery = u.currentBattery;
          s.updatedAt = u.updatedAt;
        }
      }
    },
    async findActiveReservationByContext(q: { vehicleId?: string }) {
      return [...reservations.values()].find(
        (r) =>
          r.vehicleId === q.vehicleId &&
          [ReservationStatus.PENDING, ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN].includes(r.status)
      ) ?? null;
    },
    async listChargersByHub(hubId: string) {
      return [...chargers.values()].filter((c) => c.hubId === hubId);
    },
    async findChargerById(id: string) {
      return chargers.get(id) ?? null;
    },
    async findParkingSpaceById(id: string) {
      return spaces.get(id) ?? null;
    },
    async findOverlappingReservationsForCharger(
      chargerId: string,
      startTime: Date,
      endTime: Date,
      excludeCode?: string,
      options?: { ignoreFleetPending?: boolean }
    ) {
      return [...reservations.values()].filter((r) => {
        if (r.chargingPointId !== chargerId) return false;
        if (excludeCode && (r.bookingCode === excludeCode || r.id === excludeCode)) return false;
        if (![ReservationStatus.PENDING, ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN].includes(r.status)) return false;
        if (options?.ignoreFleetPending && r.status === ReservationStatus.PENDING && r.source === 'HUB_VEHICLE') return false;
        return r.startTime < endTime && r.endTime > startTime;
      });
    },
    async findOverlappingParkingForSpace() {
      return [];
    },
    async createFleetRequestTx(params: { reservation: ChargingReservation; vehicleId: string; batterySoc: number; nextVehicleStatus?: VehicleStatus }) {
      reservations.set(params.reservation.id, { ...params.reservation });
      const v = vehicles.get(params.vehicleId)!;
      v.status = params.nextVehicleStatus ?? VehicleStatus.UNAVAILABLE;
      v.currentBatterySoc = params.batterySoc;
      return params.reservation;
    },
    async listReservations(filter: { hubId?: string; source?: string; statuses?: ReservationStatus[] }) {
      const items = [...reservations.values()]
        .filter((r) => (!filter.hubId || r.hubId === filter.hubId) && (!filter.source || r.source === filter.source) && (!filter.statuses || filter.statuses.includes(r.status)))
        .map((r) => {
          const ch = chargers.get(r.chargingPointId) ?? null;
          const sp = ch?.parkingSpaceId ? (spaces.get(ch.parkingSpaceId) ?? null) : null;
          return {
            ...r,
            vehicle: r.vehicleId ? (vehicles.get(r.vehicleId) ?? null) : null,
            charger: ch,
            space: sp,
            session: [...sessions.values()].find((s) => s.chargingReservationId === r.id) ?? null,
          };
        });
      return { items, total: items.length };
    },
    async countActiveChargingSessions(hubId?: string) {
      return [...sessions.values()].filter((s) => {
        if (s.status !== ChargingSessionStatus.CHARGING) return false;
        const r = reservations.get(s.chargingReservationId);
        return !hubId || r?.hubId === hubId;
      }).length;
    },
    async findVehicleDepartureDeadlines(ids: string[]) {
      const m = new Map<string, Date>();
      for (const id of ids) {
        const d = departureDeadlines.get(id);
        if (d) m.set(id, d);
      }
      return m;
    },
    async findReservationByIdOrCode(idOrCode: string) {
      return [...reservations.values()].find((r) => r.id === idOrCode || r.bookingCode === idOrCode) ?? null;
    },
    async findSessionByReservationId(resId: string) {
      return [...sessions.values()].find((s) => s.chargingReservationId === resId) ?? null;
    },
    async plugInFleetTx(params: { chargingReservationId: string; chargingPointId: string; parkingSpaceId?: string | null; vehicleId: string; evictOccupantVehicleId?: string | null; newChargingSession: ChargingSession }) {
      const r = reservations.get(params.chargingReservationId)!;
      r.chargingPointId = params.chargingPointId;
      r.status = ReservationStatus.CHECKED_IN;
      sessions.set(params.newChargingSession.id, { ...params.newChargingSession });
      if (params.evictOccupantVehicleId) {
        vehicles.get(params.evictOccupantVehicleId)!.currentParkingSpaceId = null;
      }
      const v = vehicles.get(params.vehicleId)!;
      v.status = VehicleStatus.CHARGING;
      if (params.parkingSpaceId) {
        v.currentParkingSpaceId = params.parkingSpaceId;
        spaces.get(params.parkingSpaceId)!.status = ParkingSpaceStatus.OCCUPIED;
      }
      chargers.get(params.chargingPointId)!.status = ChargingPointStatus.CHARGING;
      return params.newChargingSession;
    },
    async stopFleetTx(params: { chargingReservationId: string; chargingSessionId: string; chargingPointId: string; parkingSpaceId?: string | null; vehicleId: string; endedAt: Date; finalBattery: number; totalEnergyKwh: number; nextVehicleStatus: VehicleStatus; nextVehicleParkingSpaceId?: string | null; nextParkingStatus: ParkingSpaceStatus; nextChargerStatus: ChargingPointStatus }) {
      const s = sessions.get(params.chargingSessionId)!;
      s.status = ChargingSessionStatus.COMPLETED;
      s.endedAt = params.endedAt;
      s.finalBattery = params.finalBattery;
      reservations.get(params.chargingReservationId)!.status = ReservationStatus.COMPLETED;
      const v = vehicles.get(params.vehicleId)!;
      v.status = params.nextVehicleStatus;
      v.currentBatterySoc = params.finalBattery;
      v.currentParkingSpaceId = params.nextVehicleParkingSpaceId !== undefined ? params.nextVehicleParkingSpaceId : null;
      if (params.parkingSpaceId) spaces.get(params.parkingSpaceId)!.status = params.nextParkingStatus;
      chargers.get(params.chargingPointId)!.status = params.nextChargerStatus;
    },
    async clearChargingBayTx(params: { vehicleId?: string | null; chargingPointId: string; parkingSpaceId?: string | null; nextParkingStatus: ParkingSpaceStatus; nextChargerStatus: ChargingPointStatus }) {
      if (params.vehicleId) vehicles.get(params.vehicleId)!.currentParkingSpaceId = null;
      if (params.parkingSpaceId) spaces.get(params.parkingSpaceId)!.status = params.nextParkingStatus;
      chargers.get(params.chargingPointId)!.status = params.nextChargerStatus;
    },
    async cancelFleetRequestTx(params: { chargingReservationId: string; vehicleId: string; nextVehicleStatus: VehicleStatus; cancelledAt: Date }) {
      const r = reservations.get(params.chargingReservationId)!;
      r.status = ReservationStatus.CANCELLED;
      r.cancelledAt = params.cancelledAt;
      vehicles.get(params.vehicleId)!.status = params.nextVehicleStatus;
    },
  } as unknown as IChargingRepository;

  const mockParkingRepo = {
    async findParkingSpacesByHubId(hubId: string) {
      return [...spaces.values()].filter((s) => s.hubId === hubId);
    },
    async findParkingSpaceById(id: string) {
      return spaces.get(id) ?? null;
    },
    async findUpcomingConfirmedReservationsBySlotId() {
      return [];
    },
    async findReservationById() {
      return null;
    },
  } as unknown as IParkingRepository;

  const servicePolicyRepo = createInMemoryPolicyRepo([
    defaultPolicy,
    {
      id: 'POL-004',
      hubId: null,
      name: 'Dispatch Peak',
      parameters: {
        startTime: '16:00',
        endTime: '20:00',
        days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        priority: 'departure_first',
        minimumVehicleBatteryPercent: 25,
      },
      isActive: true,
      createdAt: baseDate,
      updatedAt: baseDate,
    },
  ]);

  const chargingSvc = new ChargingService(mockChargingRepo, mockParkingRepo, servicePolicyRepo);
  const sysActor = { id: 'sys-1', email: 'sys@demo.com', role: Role.SYSTEM_OPERATOR, fullName: 'Sys', managedHubId: null };
  const hubOpActor = { id: 'hub-op-1', email: 'hub@demo.com', role: Role.HUB_OPERATOR, fullName: 'Hub Op', managedHubId: 'hub-1' };

  // veh-a is RELOCATING in DispatchOrder(PENDING) with 28% (force: true), veh-b is 15%, veh-c is 45% (force: true)
  const reqB = await chargingSvc.createFleetChargingRequest({ vehicleId: 'veh-b', hubId: 'hub-1' }, sysActor, baseDate);
  const reqA = await chargingSvc.createFleetChargingRequest({ vehicleId: 'veh-a', hubId: 'hub-1', force: true }, sysActor, new Date(baseDate.getTime() + 60_000));
  const reqC = await chargingSvc.createFleetChargingRequest({ vehicleId: 'veh-c', hubId: 'hub-1', force: true }, sysActor, new Date(baseDate.getTime() + 120_000));
  assert.match(reqA.sessionId, /^FLT-[A-Z2-9]{6}$/);
  assert.match(reqB.sessionId, /^FLT-[A-Z2-9]{6}$/);
  assert.equal(vehicles.get('veh-a')!.status, VehicleStatus.RELOCATING, 'Queuing keeps RELOCATING lock until plug-in');

  // Verify ranking: Forced items [70..100] ahead of veh-b (15%), and within Forced: veh-a (28% + Dispatch) > veh-c (45%)
  const qView = await chargingSvc.listFleetQueue('hub-1', sysActor, new Date(baseDate.getTime() + 120_000));
  assert.deepEqual(qView.items.map((i) => i.vehicleId), ['veh-a', 'veh-c', 'veh-b']);

  // Verify allowedVehicleType mismatch check: E_BIKE bay blocks E_MOTORCYCLE veh-a
  spaces.set('sp-ebike', {
    id: 'sp-ebike',
    hubId: 'hub-1',
    slotNumber: 'P-F02',
    allocationType: SpaceAllocationType.FLEXIBLE,
    allowedVehicleType: VehicleCategory.E_BIKE,
    status: ParkingSpaceStatus.AVAILABLE,
    createdAt: baseDate,
    updatedAt: baseDate,
  });
  chargers.set('cp-ebike', {
    id: 'cp-ebike',
    hubId: 'hub-1',
    parkingSpaceId: 'sp-ebike',
    code: 'CP-03',
    model: 'AC 7kW',
    maxPowerKw: 7,
    status: ChargingPointStatus.AVAILABLE,
    createdAt: baseDate,
    updatedAt: baseDate,
  });
  // RBAC: SYSTEM_OPERATOR is forbidden from physical bay actions (plug-in, batch plug-in, stop, clear bay)
  await assert.rejects(
    () => chargingSvc.plugInFleetSession(reqA.sessionId, undefined, sysActor, new Date(baseDate.getTime() + 125_000)),
    (err: any) => err.statusCode === 403
  );
  await assert.rejects(
    () => chargingSvc.plugInFleetSessionsBatch({ hubId: 'hub-1', sessionIds: [reqA.sessionId] }, sysActor, new Date(baseDate.getTime() + 125_000)),
    (err: any) => err.statusCode === 403
  );
  await assert.rejects(
    () => chargingSvc.stopFleetSession(reqA.sessionId, { finalBattery: 85 }, sysActor, new Date(baseDate.getTime() + 125_000)),
    (err: any) => err.statusCode === 403
  );
  await assert.rejects(
    () => chargingSvc.clearChargingBay('cp-2', sysActor, new Date(baseDate.getTime() + 125_000)),
    (err: any) => err.statusCode === 403
  );
  await assert.rejects(
    () => chargingSvc.cancelFleetQueueItem(reqA.sessionId, sysActor, new Date(baseDate.getTime() + 125_000)),
    (err: any) => err.statusCode === 403
  );

  await assert.rejects(
    () => chargingSvc.plugInFleetSession(reqA.sessionId, { chargerId: 'cp-ebike' }, hubOpActor, new Date(baseDate.getTime() + 125_000)),
    (err: any) => err.statusCode === 409 && /incompatible/i.test(err.message)
  );

  // Plug in veh-a -> stop -> Phase 1 keeps bay OCCUPIED & restores RELOCATING status because DispatchOrder still PENDING!
  await chargingSvc.plugInFleetSession(reqA.sessionId, undefined, hubOpActor, new Date(baseDate.getTime() + 130_000));
  const stopResA = await chargingSvc.stopFleetSession(reqA.sessionId, { finalBattery: 85 }, hubOpActor, new Date(baseDate.getTime() + 300_000));
  assert.equal(stopResA.parkingReleased, false);
  assert.equal(vehicles.get('veh-a')!.status, VehicleStatus.RELOCATING);
  assert.equal(vehicles.get('veh-a')!.currentParkingSpaceId, 'sp-flex');
  assert.equal(spaces.get('sp-flex')!.status, ParkingSpaceStatus.OCCUPIED);
  assert.equal(chargers.get('cp-2')!.status, ChargingPointStatus.OCCUPIED);

  // Phase 2 Auto-Swap: veh-c (#1 remaining) can immediately plug into sp-flex, automatically evicting veh-a out of sp-flex!
  const qAfterStop = await chargingSvc.listFleetQueue('hub-1', sysActor, new Date(baseDate.getTime() + 310_000));
  assert.equal(qAfterStop.baysAwaitingClear?.length, 1);
  assert.equal(qAfterStop.recommendedNextSessionId, reqC.sessionId);

  await chargingSvc.plugInFleetSession(reqC.sessionId, undefined, hubOpActor, new Date(baseDate.getTime() + 320_000));
  assert.equal(vehicles.get('veh-a')!.currentParkingSpaceId, null, 'Auto-swap moves completed occupant to hub pool');
  assert.equal(vehicles.get('veh-c')!.currentParkingSpaceId, 'sp-flex');

  // Stop veh-c -> Explicit clearChargingBay releases sp-flex & cp-2 cleanly
  await chargingSvc.stopFleetSession(reqC.sessionId, { finalBattery: 82 }, hubOpActor, new Date(baseDate.getTime() + 500_000));
  const cleared = await chargingSvc.clearChargingBay('cp-2', hubOpActor, new Date(baseDate.getTime() + 510_000));
  assert.equal(cleared.nextParkingStatus, ParkingSpaceStatus.AVAILABLE);
  assert.equal(cleared.nextChargerStatus, ChargingPointStatus.AVAILABLE);
  assert.equal(vehicles.get('veh-c')!.currentParkingSpaceId, null);

  // Hạng mục F: Self-occupied PENDING vehicle keeps its own parked charger bay & is excluded from baysAwaitingClear
  spaces.set('sp-flex-2', {
    id: 'sp-flex-2',
    hubId: 'hub-1',
    slotNumber: 'P-F03',
    allocationType: SpaceAllocationType.FLEXIBLE,
    allowedVehicleType: VehicleCategory.E_MOTORCYCLE,
    status: ParkingSpaceStatus.OCCUPIED,
    createdAt: baseDate,
    updatedAt: baseDate,
  });
  chargers.set('cp-2b', {
    id: 'cp-2b',
    hubId: 'hub-1',
    parkingSpaceId: 'sp-flex-2',
    code: 'CP-02B',
    model: 'DC 22kW',
    maxPowerKw: 22,
    status: ChargingPointStatus.OCCUPIED,
    createdAt: baseDate,
    updatedAt: baseDate,
  });
  vehicles.get('veh-b')!.currentParkingSpaceId = 'sp-flex-2';

  const qSelf = await chargingSvc.listFleetQueue('hub-1', sysActor, new Date(baseDate.getTime() + 520_000));
  const vehBItem = qSelf.items.find((i) => i.vehicleId === 'veh-b');
  assert.ok(vehBItem, 'veh-b should remain in PENDING queue');
  assert.equal(vehBItem.chargerId, 'cp-2b', 'Self-occupied PENDING vehicle should stay pinned to its own bay cp-2b instead of jumping to AVAILABLE cp-2');
  assert.equal(vehBItem.slotId, 'sp-flex-2');
  assert.equal(qSelf.baysAwaitingClear?.length, 0, 'PENDING vehicle on its own charger bay must not appear in baysAwaitingClear');

  // Higher-priority forced vehicle can still Auto-Swap cp-2b when cp-2 is unavailable
  chargers.get('cp-2')!.status = ChargingPointStatus.MAINTENANCE;
  vehicles.set('veh-d', {
    id: 'veh-d',
    code: 'EM-904',
    plateNumber: null,
    vehicleTypeId: 'type-2',
    currentHubId: 'hub-1',
    currentParkingSpaceId: null,
    status: VehicleStatus.AVAILABLE,
    currentBatterySoc: 12,
    totalDistanceKm: 10,
    createdAt: baseDate,
    updatedAt: baseDate,
  });
  const reqD = await chargingSvc.createFleetChargingRequest(
    { vehicleId: 'veh-d', hubId: 'hub-1', force: true },
    sysActor,
    new Date(baseDate.getTime() + 530_000)
  );
  const qOverride = await chargingSvc.listFleetQueue('hub-1', sysActor, new Date(baseDate.getTime() + 530_000));
  assert.deepEqual(qOverride.items.map((i) => i.vehicleId), ['veh-d', 'veh-b']);
  const vehDItem = qOverride.items.find((i) => i.reservationId === reqD.reservationId);
  assert.equal(vehDItem?.chargerId, 'cp-2b', 'Higher-priority forced vehicle should claim cp-2b via Auto-Swap when no AVAILABLE bay remains');
  assert.equal(vehDItem?.canPlugInNow, true);

  console.log('✅ All Smart Charging Policy, Power Sharing, Base32, Force/Dispatch & 2-Phase Clear Bay unit tests passed!');
}

runUnitTests().catch((err) => {
  console.error('❌ Unit test failed:', err);
  process.exit(1);
});
