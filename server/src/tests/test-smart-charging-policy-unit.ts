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
import type { IChargingPolicyRepository } from '../modules/charging/repository/charging-policy.repo.js';
import type { IChargingRepository } from '../modules/charging/repository/charging.repo.js';
import type { IParkingRepository } from '../modules/parking/repository/parking.repo.js';
import type { ParkingSpace } from '../modules/parking/parking.model.js';
import type { Vehicle } from '../modules/vehicles/vehicle.model.js';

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
    async setPolicyActive(id: string, isActive: boolean) {
      const existing = store.get(id);
      if (!existing) return null;
      const updated = { ...existing, isActive, updatedAt: new Date() };
      store.set(id, updated);
      return updated;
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
      minimumVehicleBatteryPercent: 20, // Even if stale DB has 20, resolver enforces immutable 30%
    },
    isActive: true,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
  };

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

  // 2. Precedence: Custom > Default; Hub-scoped > Network-wide; Narrower window > Wider; updatedAt DESC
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
    isActive: true,
    createdAt: baseDate,
    updatedAt: new Date('2026-11-16T10:00:00Z'),
  };
  const hubScoped: SmartChargingPolicy = {
    id: 'POL-004',
    hubId: 'hub-1',
    name: 'Hub-1 Surge',
    parameters: {
      startTime: '08:00',
      endTime: '22:00',
      days: ['Mon'],
      priority: 'departure_first',
      minimumVehicleBatteryPercent: 40,
    },
    isActive: true,
    createdAt: baseDate,
    updatedAt: new Date('2026-11-16T09:00:00Z'),
  };

  // For hub-1 at Monday 17:30: hubScoped beats narrowNetwork and wideNetwork
  assert.equal(resolveActivePolicyFromList([defaultPolicy, wideNetwork, narrowNetwork, hubScoped], 'hub-1', baseDate).id, 'POL-004');
  // For hub-2 at Monday 17:30: narrowNetwork (210 min) beats wideNetwork (840 min)
  assert.equal(resolveActivePolicyFromList([defaultPolicy, wideNetwork, narrowNetwork, hubScoped], 'hub-2', baseDate).id, 'POL-003');
  // On Sunday 17:30: none of custom policies match -> falls back to immutable POL-001 (FIFO, 30%)
  const sundayEff = resolveActivePolicyFromList([defaultPolicy, wideNetwork, narrowNetwork, hubScoped], 'hub-1', new Date('2026-11-15T17:30:00+07:00'));
  assert.equal(sundayEff.id, 'POL-001');
  assert.equal(sundayEff.priority, 'fifo');
  assert.equal(sundayEff.minimumVehicleBatteryPercent, 30);

  // 3. Multi-Tier Weighted Scoring (50 / 40 / 8 / 2)
  const batPolicy = { priority: ChargingPolicyPriority.BATTERY_FIRST, minimumVehicleBatteryPercent: 20 };

  // Case 1: Vehicle A & Vehicle B both at 18% SoC (below 20%); B arrived 30m earlier, A has departure in 1h vs B in 6h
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
  assert.ok(vehA.priorityScore > vehB.priorityScore, `Expected A (${vehA.priorityScore}) > B (${vehB.priorityScore}) so A swaps ahead of B`);

  // Case 2: Vehicle B has much lower battery (5% vs 18%) -> B beats A despite A's earlier departure
  const vehALow = computeFleetQueuePriority(
    {
      batteryPercent: 18,
      departureTime: new Date(baseDate.getTime() + 30 * 60_000),
      createdAt: baseDate,
    },
    batPolicy,
    baseDate
  );
  const vehBCritical = computeFleetQueuePriority(
    {
      batteryPercent: 5,
      departureTime: new Date(baseDate.getTime() + 6 * 60 * 60_000),
      createdAt: baseDate,
    },
    batPolicy,
    baseDate
  );
  assert.ok(vehBCritical.priorityScore > vehALow.priorityScore, 'Much lower battery (Tier 2 = 40 pts) outweighs departure (Tier 3 = 8 pts)');

  // Case 3: Vehicle below threshold (29%) beats vehicle above threshold (35%) under FIFO
  const fifoPolicy = { priority: ChargingPolicyPriority.FIFO, minimumVehicleBatteryPercent: 30 };
  const below = computeFleetQueuePriority({ batteryPercent: 29, createdAt: baseDate }, fifoPolicy, baseDate);
  const above = computeFleetQueuePriority(
    { batteryPercent: 35, createdAt: new Date(baseDate.getTime() - 120 * 60_000) },
    fifoPolicy,
    baseDate
  );
  assert.ok(below.priorityScore > above.priorityScore, 'Tier 1 (+50 pts) puts below-threshold ahead of above-threshold');

  // 4. ChargingPolicyService independent activation, immutable POL-001, hard delete
  const repo = createInMemoryPolicyRepo([defaultPolicy, wideNetwork, narrowNetwork]);
  const service = new ChargingPolicyService(repo);

  await assert.rejects(
    () => service.updatePolicy('POL-001', { minimumVehicleBatteryPercent: 10 }),
    (err: any) => err.errorCode === ChargingErrorCode.DEFAULT_POLICY_IMMUTABLE
  );
  await assert.rejects(
    () => service.deactivatePolicy('POL-001'),
    (err: any) => err.errorCode === ChargingErrorCode.DEFAULT_POLICY_IMMUTABLE
  );
  await assert.rejects(
    () => service.deletePolicy('POL-001'),
    (err: any) => err.errorCode === ChargingErrorCode.DEFAULT_POLICY_IMMUTABLE
  );

  await service.deactivatePolicy('POL-002');
  assert.equal((await service.getPolicy('POL-003')).isActive, true);
  assert.equal((await service.getPolicy('POL-001')).isActive, true);

  await service.activatePolicy('POL-002');
  assert.equal((await service.getPolicy('POL-002')).isActive, true);
  assert.equal((await service.getPolicy('POL-003')).isActive, true);

  const deleted = await service.deletePolicy('POL-002');
  assert.equal(deleted.deleted, true);
  await assert.rejects(
    () => service.getPolicy('POL-002'),
    (err: any) => err.errorCode === ChargingErrorCode.POLICY_NOT_FOUND
  );

  // 4b. Unseeded / empty DB still exposes immutable POL-001 first & reserves POL-001 ID
  const emptyService = new ChargingPolicyService(createInMemoryPolicyRepo([]));
  const unseededList = await emptyService.listPolicies();
  assert.equal(unseededList.length, 1);
  assert.equal(unseededList[0]?.id, DEFAULT_POLICY_ID);
  assert.equal(unseededList[0]?.isDefault, true);
  assert.equal(unseededList[0]?.isActive, true);
  assert.equal(unseededList[0]?.minimumVehicleBatteryPercent, 30);

  const fetchedDefault = await emptyService.getPolicy(DEFAULT_POLICY_ID);
  assert.equal(fetchedDefault.id, DEFAULT_POLICY_ID);
  assert.equal(fetchedDefault.isDefault, true);

  const createdFromEmpty = await emptyService.createPolicy({
    name: 'Custom after empty DB',
    startTime: '08:00',
    endTime: '12:00',
    days: ['Mon'],
    priority: ChargingPolicyPriority.BATTERY_FIRST,
    minimumVehicleBatteryPercent: 25,
  });
  assert.equal(createdFromEmpty.id, 'POL-002', 'New custom policy must start at POL-002, never overwrite POL-001');

  console.log('✅ Part 1–4: Policy engine, 50/40/8/2 scoring & independent CRUD passed!');

  // 5. ChargingService Strategy 1 (O(1) DB Write + In-Memory Projection + No Override)
  const reservations = new Map<string, ChargingReservation>();
  const sessions = new Map<string, ChargingSession>();
  const vehicles = new Map<string, Vehicle>([
    ['veh-a', { id: 'veh-a', vehicleTypeId: 'type-1', code: 'EB-01', plateNumber: null, currentHubId: 'hub-1', currentParkingSpaceId: null, status: VehicleStatus.AVAILABLE, currentBatterySoc: 18, totalDistanceKm: 10, createdAt: baseDate, updatedAt: baseDate }],
    ['veh-b', { id: 'veh-b', vehicleTypeId: 'type-1', code: 'EB-02', plateNumber: null, currentHubId: 'hub-1', currentParkingSpaceId: null, status: VehicleStatus.AVAILABLE, currentBatterySoc: 18, totalDistanceKm: 10, createdAt: baseDate, updatedAt: baseDate }],
    ['veh-c', { id: 'veh-c', vehicleTypeId: 'type-1', code: 'EB-03', plateNumber: null, currentHubId: 'hub-1', currentParkingSpaceId: null, status: VehicleStatus.AVAILABLE, currentBatterySoc: 5, totalDistanceKm: 10, createdAt: baseDate, updatedAt: baseDate }],
  ]);
  const spaces = new Map<string, ParkingSpace>([
    ['sp-priv', { id: 'sp-priv', hubId: 'hub-1', slotNumber: 'P-P01', allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, status: ParkingSpaceStatus.AVAILABLE, createdAt: baseDate, updatedAt: baseDate }],
    ['sp-flex', { id: 'sp-flex', hubId: 'hub-1', slotNumber: 'P-F01', allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_BIKE, status: ParkingSpaceStatus.AVAILABLE, createdAt: baseDate, updatedAt: baseDate }],
  ]);
  const chargers = new Map<string, ChargingPoint>([
    ['cp-1', { id: 'cp-1', hubId: 'hub-1', parkingSpaceId: 'sp-priv', code: 'CP-01', model: 'Fast', maxPowerKw: 7, status: ChargingPointStatus.AVAILABLE, createdAt: baseDate, updatedAt: baseDate }],
    ['cp-2', { id: 'cp-2', hubId: 'hub-1', parkingSpaceId: 'sp-flex', code: 'CP-02', model: 'Fast', maxPowerKw: 7, status: ChargingPointStatus.AVAILABLE, createdAt: baseDate, updatedAt: baseDate }],
  ]);

  let dbCreateWrites = 0;
  const mockChargingRepo = {
    async findHubById(id: string) {
      return id === 'hub-1'
        ? { id: 'hub-1', name: 'Campus Core', latitude: 10.8, longitude: 106.8, totalParkingCapacity: 10, status: HubStatus.ACTIVE, createdAt: baseDate, updatedAt: baseDate }
        : null;
    },
    async findVehicleById(id: string) {
      return vehicles.get(id) ?? null;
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
    async createFleetRequestTx(params: { reservation: ChargingReservation; vehicleId: string; batterySoc: number }) {
      dbCreateWrites += 1;
      reservations.set(params.reservation.id, { ...params.reservation });
      const v = vehicles.get(params.vehicleId)!;
      v.status = VehicleStatus.UNAVAILABLE;
      v.currentBatterySoc = params.batterySoc;
      return params.reservation;
    },
    async listReservations(filter: { hubId?: string; source?: string; statuses?: ReservationStatus[] }) {
      const items = [...reservations.values()]
        .filter((r) => (!filter.hubId || r.hubId === filter.hubId) && (!filter.source || r.source === filter.source) && (!filter.statuses || filter.statuses.includes(r.status)))
        .map((r) => {
          const ch = chargers.get(r.chargingPointId) ?? null;
          const sp = ch?.parkingSpaceId ? spaces.get(ch.parkingSpaceId) ?? null : null;
          return {
            ...r,
            vehicle: r.vehicleId ? vehicles.get(r.vehicleId) ?? null : null,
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
    async findVehicleDepartureDeadlines() {
      return new Map<string, Date>();
    },
    async findReservationByIdOrCode(idOrCode: string) {
      return [...reservations.values()].find((r) => r.id === idOrCode || r.bookingCode === idOrCode) ?? null;
    },
    async findSessionByReservationId(resId: string) {
      return [...sessions.values()].find((s) => s.chargingReservationId === resId) ?? null;
    },
    async plugInFleetTx(params: { chargingReservationId: string; chargingPointId: string; parkingSpaceId?: string | null; vehicleId: string; newChargingSession: ChargingSession }) {
      const r = reservations.get(params.chargingReservationId)!;
      r.chargingPointId = params.chargingPointId;
      r.status = ReservationStatus.CHECKED_IN;
      sessions.set(params.newChargingSession.id, { ...params.newChargingSession });
      vehicles.get(params.vehicleId)!.status = VehicleStatus.CHARGING;
      if (params.parkingSpaceId) spaces.get(params.parkingSpaceId)!.status = ParkingSpaceStatus.OCCUPIED;
      chargers.get(params.chargingPointId)!.status = ChargingPointStatus.CHARGING;
      return params.newChargingSession;
    },
    async stopFleetTx(params: { chargingReservationId: string; chargingSessionId: string; chargingPointId: string; parkingSpaceId?: string | null; vehicleId: string; endedAt: Date; finalBattery: number; totalEnergyKwh: number; nextVehicleStatus: VehicleStatus; nextParkingStatus: ParkingSpaceStatus; nextChargerStatus: ChargingPointStatus }) {
      const s = sessions.get(params.chargingSessionId)!;
      s.status = ChargingSessionStatus.COMPLETED;
      s.endedAt = params.endedAt;
      s.finalBattery = params.finalBattery;
      reservations.get(params.chargingReservationId)!.status = ReservationStatus.COMPLETED;
      const v = vehicles.get(params.vehicleId)!;
      v.status = params.nextVehicleStatus;
      v.currentBatterySoc = params.finalBattery;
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
      name: 'Evening peak priority',
      parameters: {
        startTime: '16:00',
        endTime: '20:00',
        days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        priority: 'battery_first',
        minimumVehicleBatteryPercent: 20,
      },
      isActive: true,
      createdAt: baseDate,
      updatedAt: baseDate,
    },
  ]);

  const chargingSvc = new ChargingService(mockChargingRepo, mockParkingRepo, servicePolicyRepo);
  const sysActor = { id: 'sys-1', email: 'sys@demo.com', role: Role.SYSTEM_OPERATOR, fullName: 'Sys', managedHubId: null };

  // Enqueue veh-b (18%, no deadline) at t=0, then veh-a (18%, leaveBy +45m) at t=+1m, then veh-c (10%) at t=+2m
  const reqB = await chargingSvc.createFleetChargingRequest({ vehicleId: 'veh-b', hubId: 'hub-1' }, sysActor, baseDate);
  const reqA = await chargingSvc.createFleetChargingRequest(
    { vehicleId: 'veh-a', hubId: 'hub-1', leaveBy: new Date(baseDate.getTime() + 45 * 60_000).toISOString() },
    sysActor,
    new Date(baseDate.getTime() + 60_000)
  );
  const reqC = await chargingSvc.createFleetChargingRequest(
    { vehicleId: 'veh-c', hubId: 'hub-1', leaveBy: new Date(baseDate.getTime() + 6 * 60 * 60_000).toISOString() },
    sysActor,
    new Date(baseDate.getTime() + 120_000)
  );
  assert.equal(dbCreateWrites, 3);

  // Verify Strategy 1 in-memory projection does NOT mutate earlier DB startTime placeholders on Swap
  const dbReqB = reservations.get(reqB.reservationId)!;
  assert.equal(dbReqB.startTime.getTime(), baseDate.getTime(), 'Strategy 1 keeps O(1) DB placeholder untouched');

  // Verify queue order in memory: veh-c (10%) > veh-a (18%, leaveBy) > veh-b (18%, no deadline)
  const queueNow = await chargingSvc.listFleetQueue('hub-1', sysActor, new Date(baseDate.getTime() + 120_000));
  assert.equal(queueNow.appliedPolicy.id, 'POL-004');
  assert.equal(queueNow.appliedPolicy.minimumVehicleBatteryPercent, 20);
  assert.equal(queueNow.availableFleetChargersCount, 1);
  assert.equal(queueNow.recommendedNextSessionId, reqC.sessionId);
  assert.deepEqual(queueNow.items.map((i) => i.vehicleId), ['veh-c', 'veh-a', 'veh-b']);
  assert.equal(queueNow.items[0]!.canPlugInNow, true);
  assert.equal(queueNow.items[1]!.canPlugInNow, false);
  assert.equal(queueNow.items[2]!.canPlugInNow, false);

  // Strict No Override: plugging in #2 (veh-a) while #1 (veh-c) is ahead must reject
  await assert.rejects(
    () => chargingSvc.plugInFleetSession(reqA.sessionId, undefined, sysActor, new Date(baseDate.getTime() + 125_000)),
    (err: any) => err.errorCode === ChargingErrorCode.CHARGING_PORTS_FULL
  );

  // Plug in #1 (veh-c) succeeds, occupies cp-2 -> queue now blocks veh-a while cp-2 is busy
  const pluggedC = await chargingSvc.plugInFleetSession(reqC.sessionId, undefined, sysActor, new Date(baseDate.getTime() + 130_000));
  assert.equal(pluggedC.status, ChargingSessionStatus.CHARGING);
  await assert.rejects(
    () => chargingSvc.plugInFleetSession(reqA.sessionId, undefined, sysActor, new Date(baseDate.getTime() + 135_000)),
    (err: any) => err.errorCode === ChargingErrorCode.CHARGING_PORTS_FULL
  );

  // Stop veh-c at 85% -> frees cp-2 -> veh-a (#1 pending) becomes Ready!
  await chargingSvc.stopFleetSession(reqC.sessionId, { finalBattery: 85 }, sysActor, new Date(baseDate.getTime() + 600_000));
  const afterStop = await chargingSvc.listFleetQueue('hub-1', sysActor, new Date(baseDate.getTime() + 600_000));
  assert.equal(afterStop.recommendedNextSessionId, reqA.sessionId);
  assert.equal(afterStop.items[0]!.canPlugInNow, true);

  // Remove veh-b from queue
  const removedB = await chargingSvc.cancelFleetQueueItem(reqB.sessionId, sysActor, new Date(baseDate.getTime() + 610_000));
  assert.equal(removedB.status, 'CANCELLED');

  console.log('✅ All Smart Charging Policy & Strategy 1 ChargingService unit tests passed!');
}

runUnitTests().catch((err) => {
  console.error('❌ Unit test failed:', err);
  process.exit(1);
});
