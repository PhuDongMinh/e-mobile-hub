import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import {
  ChargingPointStatus,
  ParkingSpaceStatus,
  SpaceAllocationType,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import prisma from '../core/database/prisma.js';

interface CliOptions {
  hubId: string;
  sourceHubId: string;
  apiBaseUrl: string;
  auto: boolean;
  delayMs: number;
  step: string | null;
}

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    hubId: 'hub-1',
    sourceHubId: 'hub-2',
    apiBaseUrl: process.env.SIM_API_URL || 'http://localhost:4000/api/v1',
    auto: false,
    delayMs: 3000,
    step: null,
  };

  for (const arg of argv) {
    if (arg === '--auto') opts.auto = true;
    else if (arg.startsWith('--hub=')) opts.hubId = arg.slice('--hub='.length);
    else if (arg.startsWith('--source-hub=')) opts.sourceHubId = arg.slice('--source-hub='.length);
    else if (arg.startsWith('--api=')) opts.apiBaseUrl = arg.slice('--api='.length);
    else if (arg.startsWith('--delay=')) {
      const parsed = Number(arg.slice('--delay='.length));
      if (Number.isFinite(parsed) && parsed >= 0) opts.delayMs = parsed;
    } else if (arg.startsWith('--step=')) {
      opts.step = arg.slice('--step='.length).toLowerCase();
    }
  }

  if (opts.sourceHubId === opts.hubId) {
    opts.sourceHubId = opts.hubId === 'hub-2' ? 'hub-3' : 'hub-2';
  }
  return opts;
}

async function apiRequest<T = any>(
  baseUrl: string,
  path: string,
  init: { method?: string; token?: string; body?: unknown } = {}
): Promise<T> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }

  if (!res.ok) {
    const msg = json?.error?.message || json?.message || `HTTP ${res.status}`;
    throw new Error(`[API ${init.method ?? 'GET'} ${path}] ${res.status}: ${msg}`);
  }
  return json?.data !== undefined ? json.data : json;
}

async function login(baseUrl: string, email: string, password: string): Promise<string> {
  const data = await apiRequest<{ token: string }>(baseUrl, '/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  if (!data?.token) {
    throw new Error(`Login failed for ${email}: no token returned`);
  }
  return data.token;
}

async function waitForNextPhase(rl: ReturnType<typeof createInterface>, opts: CliOptions, label: string) {
  if (opts.auto) {
    console.log(`\n⏳ [AUTO] Chờ ${opts.delayMs}ms trước khi chạy: ${label}...`);
    await new Promise((r) => setTimeout(r, opts.delayMs));
    return;
  }
  await rl.question(`\n👉 Nhấn [Enter] để chạy tiếp: ${label} (mở sẵn /system/charging-policy chọn ${opts.hubId})...`);
}

function pad(val: string | number | null | undefined, len: number): string {
  const s = String(val ?? '-');
  return s.length >= len ? s.slice(0, len) : s + ' '.repeat(len - s.length);
}

async function printQueueSnapshot(baseUrl: string, hubId: string, token: string, title: string) {
  const q = await apiRequest<any>(baseUrl, `/charging/fleet-queue?hubId=${encodeURIComponent(hubId)}`, {
    token,
  });

  console.log(`\n================================================================================`);
  console.log(`📊 ${title} (${q.hubId})`);
  console.log(
    `   Policy: ${q.appliedPolicy?.name} [${q.appliedPolicy?.priority}, <${q.appliedPolicy?.minimumVehicleBatteryPercent}%]`
  );
  console.log(
    `   Power: ${Number(q.totalAllocatedPowerKw ?? 0).toFixed(2)} / ${Number(q.maxHubPowerKw ?? 0).toFixed(1)} kW` +
      ` (Requested: ${Number(q.totalRequestedPowerKw ?? 0).toFixed(1)} kW | Sharing: ${q.isPowerSharingActive ? 'ON' : 'OFF'})`
  );
  console.log(
    `   Chargers: Active=${q.activeChargingCount} | FreeNow=${q.availableFleetChargersCount}/${q.usableFleetChargersCount}` +
      ` | ReadyToPlugIn=${q.readyToPlugInCount} | AwaitingClear=${q.baysAwaitingClear?.length ?? 0}`
  );

  const items: any[] = q.items ?? [];
  const chargingItems = items.filter((i) => i.status === 'CHARGING');
  const pendingItems = items.filter((i) => i.status === 'PENDING');

  if (chargingItems.length > 0) {
    console.log(`\n   ⚡ ACTIVE CHARGING (${chargingItems.length}):`);
    console.log(`   ${pad('Session', 12)} ${pad('Vehicle', 10)} ${pad('Cat', 13)} ${pad('Bat%', 6)} ${pad('Alloc kW', 10)} ${pad('Bay/Charger', 22)} ${pad('Forced', 6)}`);
    for (const item of chargingItems.slice(0, 12)) {
      console.log(
        `   ${pad(item.sessionId, 12)} ${pad(item.vehicleCode, 10)} ${pad(item.vehicleCategory, 13)} ${pad(Math.round(item.currentBattery) + '%', 6)} ${pad(Number(item.allocatedPowerKw ?? 0).toFixed(2) + ' kW', 10)} ${pad(`${item.slotNumber ?? '-'} · ${item.chargerCode}`, 22)} ${pad(item.isForced ? 'YES' : 'no', 6)}`
      );
    }
    if (chargingItems.length > 12) {
      console.log(`   ... và ${chargingItems.length - 12} xe đang sạc khác (xem đầy đủ trên UI-15).`);
    }
  }

  if (pendingItems.length > 0) {
    console.log(`\n   🕒 PENDING QUEUE (${pendingItems.length}):`);
    console.log(`   ${pad('Rank', 5)} ${pad('Vehicle', 10)} ${pad('Cat', 13)} ${pad('Bat%', 6)} ${pad('Score', 7)} ${pad('Force', 6)} ${pad('PlugNow', 8)} ${pad('Projected Bay/Charger', 24)}`);
    for (const item of pendingItems) {
      console.log(
        `   ${pad('#' + item.rank, 5)} ${pad(item.vehicleCode, 10)} ${pad(item.vehicleCategory, 13)} ${pad(item.batteryStart + '%', 6)} ${pad(item.priorityScore, 7)} ${pad(item.isForced ? 'YES' : 'no', 6)} ${pad(item.canPlugInNow ? 'READY' : 'WAIT', 8)} ${pad(`${item.slotNumber ?? '-'} · ${item.chargerCode}`, 24)}`
      );
    }
  } else {
    console.log(`\n   🕒 PENDING QUEUE: (Trống)`);
  }

  if ((q.baysAwaitingClear?.length ?? 0) > 0) {
    console.log(`\n   🧹 BAYS AWAITING CLEAR (${q.baysAwaitingClear.length}):`);
    for (const b of q.baysAwaitingClear) {
      console.log(`   - ${b.slotNumber} · ${b.chargerCode} (occupied by ${b.vehicleCode} [${b.vehicleStatus}])`);
    }
  }
  console.log(`================================================================================`);
  return q;
}

async function resetHubSimulation(hubId: string, sourceHubId: string) {
  console.log(`\n🔄 [Step 0] Reset sạch dữ liệu mô phỏng cho ${hubId} & tài khoản sim.student...`);

  const simStudentIds = Array.from({ length: 10 }, (_, idx) => `user-sim-student-${String(idx + 1).padStart(4, '0')}`);

  await prisma.$transaction(async (tx) => {
    // 1. Remove trips & vehicle reservations belonging to sim students 0001..0010
    await tx.trip.deleteMany({ where: { userId: { in: simStudentIds } } });
    await tx.vehicleReservation.deleteMany({ where: { userId: { in: simStudentIds } } });

    // 2. Remove all fleet charging sessions & reservations at target hub
    const hubFleetReservations = await tx.chargingReservation.findMany({
      where: { hubId, source: 'HUB_VEHICLE' },
      select: { id: true, vehicleId: true },
    });
    const resIds = hubFleetReservations.map((r) => r.id);
    if (resIds.length > 0) {
      await tx.chargingSession.deleteMany({ where: { chargingReservationId: { in: resIds } } });
      await tx.chargingReservation.deleteMany({ where: { id: { in: resIds } } });
    }

    // 3. Delete any [SIM] policies
    await tx.smartChargingPolicy.deleteMany({
      where: { name: { startsWith: '[SIM]' } },
    });

    // 4. Release FLEXIBLE chargers & spaces at target hub (keep MAINTENANCE/FAULTED untouched)
    const flexSpaces = await tx.parkingSpace.findMany({
      where: { hubId, allocationType: SpaceAllocationType.FLEXIBLE },
      select: { id: true, status: true },
    });
    const nonMaintSpaceIds = flexSpaces
      .filter((s) => s.status !== ParkingSpaceStatus.MAINTENANCE)
      .map((s) => s.id);

    if (nonMaintSpaceIds.length > 0) {
      await tx.vehicle.updateMany({
        where: { currentParkingSpaceId: { in: nonMaintSpaceIds } },
        data: { currentParkingSpaceId: null, status: VehicleStatus.AVAILABLE, currentBatterySoc: 85 },
      });
      await tx.parkingSpace.updateMany({
        where: { id: { in: nonMaintSpaceIds } },
        data: { status: ParkingSpaceStatus.AVAILABLE },
      });
      await tx.chargingPoint.updateMany({
        where: {
          hubId,
          parkingSpaceId: { in: nonMaintSpaceIds },
          status: { notIn: [ChargingPointStatus.MAINTENANCE, ChargingPointStatus.FAULTED, ChargingPointStatus.OFFLINE] },
        },
        data: { status: ChargingPointStatus.AVAILABLE },
      });
    }

    // 5. Restore UNAVAILABLE vehicles at target hub (that have no active dispatch) back to AVAILABLE
    await tx.vehicle.updateMany({
      where: { currentHubId: hubId, status: VehicleStatus.UNAVAILABLE },
      data: { status: VehicleStatus.AVAILABLE, currentBatterySoc: 85 },
    });

    // 6. Ensure sourceHub has plenty of AVAILABLE E_MOTORCYCLE vehicles with 85% SoC parked on SHARED_ONLY
    const sourceBays = await tx.parkingSpace.findMany({
      where: {
        hubId: sourceHubId,
        allocationType: SpaceAllocationType.SHARED_ONLY,
        allowedVehicleType: VehicleCategory.E_MOTORCYCLE,
        status: ParkingSpaceStatus.AVAILABLE,
        parkedVehicle: { is: null },
      },
      take: 10,
      orderBy: { slotNumber: 'asc' },
    });
    const strayVehicles = await tx.vehicle.findMany({
      where: {
        currentHubId: { in: [hubId, sourceHubId] },
        status: VehicleStatus.AVAILABLE,
        currentParkingSpaceId: null,
        vehicleType: { category: VehicleCategory.E_MOTORCYCLE },
      },
      take: sourceBays.length,
    });
    for (let i = 0; i < Math.min(sourceBays.length, strayVehicles.length); i++) {
      const bay = sourceBays[i]!;
      const veh = strayVehicles[i]!;
      await tx.parkingSpace.update({
        where: { id: bay.id },
        data: { status: ParkingSpaceStatus.OCCUPIED },
      });
      await tx.vehicle.update({
        where: { id: veh.id },
        data: {
          currentHubId: sourceHubId,
          currentParkingSpaceId: bay.id,
          currentBatterySoc: 85,
          status: VehicleStatus.AVAILABLE,
        },
      });
    }
  });

  console.log(`✅ Đã reset sạch ${hubId}: 25 trụ FLEXIBLE về AVAILABLE, không còn đơn [SIM] hay fleet PENDING.`);
}

async function runStudentTripReturn(
  baseUrl: string,
  studentToken: string,
  vehicleCode: string,
  targetHubId: string,
  endBatterySoc: number
) {
  const pickup = await apiRequest<{ tripId: string }>(baseUrl, '/vehicles/pickup', {
    method: 'POST',
    token: studentToken,
    body: { vehicleCode, destinationHubId: targetHubId },
  });
  const ret = await apiRequest<any>(baseUrl, `/trips/${pickup.tripId}/return`, {
    method: 'POST',
    token: studentToken,
    body: { returnHubId: targetHubId, endBatterySoc },
  });
  return { tripId: pickup.tripId, returnResult: ret };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const rl = createInterface({ input, output });

  try {
    console.log(`\n🚀 SMART CHARGING WORKFLOW SIMULATOR`);
    console.log(`   API: ${opts.apiBaseUrl} | Target Hub: ${opts.hubId} | Source Hub: ${opts.sourceHubId}`);

    // Verify API server is up
    let sysToken: string;
    let hubOpToken: string;
    try {
      sysToken = await login(opts.apiBaseUrl, 'sys@demo.com', 'StaffPassword123!');
      hubOpToken = await login(opts.apiBaseUrl, 'hub@demo.com', 'StaffPassword123!');
    } catch (err: any) {
      console.error(`\n❌ Không kết nối được API server tại ${opts.apiBaseUrl}.`);
      console.error(`   Hãy chạy 'npm run dev:server' trước rồi chạy lại lệnh này.`);
      throw err;
    }

    if (opts.step === 'reset') {
      await resetHubSimulation(opts.hubId, opts.sourceHubId);
      await printQueueSnapshot(opts.apiBaseUrl, opts.hubId, sysToken, 'Sau khi Reset');
      return;
    }

    const studentTokens = await Promise.all(
      Array.from({ length: 7 }, (_, i) =>
        login(opts.apiBaseUrl, `sim.student000${i + 1}@hcmut.edu.vn`, 'StudentPassword123!')
      )
    );

    const runAll = !opts.step;

    // -------------------------------------------------------------------------
    // STEP 0: Reset cleanly
    // -------------------------------------------------------------------------
    if (runAll || opts.step === '0') {
      await resetHubSimulation(opts.hubId, opts.sourceHubId);
    }

    // -------------------------------------------------------------------------
    // STEP 1: Create Policy + 3 Student Trips returning to hubId
    // -------------------------------------------------------------------------
    if (runAll || opts.step === '1') {
      await waitForNextPhase(rl, opts, 'Step 1 — Tạo Policy mới (<60%, battery_first) & 3 Trip trả xe vào Queue');

      const createdPolicy = await apiRequest<any>(opts.apiBaseUrl, '/charging/policies', {
        method: 'POST',
        token: sysToken,
        body: {
          name: '[SIM] Peak Recharge < 60%',
          hubId: opts.hubId,
          startTime: '00:00',
          endTime: '23:59',
          days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
          priority: 'battery_first',
          minimumVehicleBatteryPercent: 60,
          isActive: true,
          priorityRank: 1,
        },
      });
      console.log(`✅ Đã tạo Policy: ${createdPolicy.name} (id=${createdPolicy.id}, rank=#${createdPolicy.priorityRank})`);

      const tripVehicles = await prisma.vehicle.findMany({
        where: {
          currentHubId: opts.sourceHubId,
          status: VehicleStatus.AVAILABLE,
          vehicleType: { category: VehicleCategory.E_MOTORCYCLE },
        },
        take: 3,
        orderBy: { code: 'asc' },
      });
      if (tripVehicles.length < 3) {
        throw new Error(`Không đủ 3 xe E_MOTORCYCLE AVAILABLE tại ${opts.sourceHubId}`);
      }

      const returnBatts = [52, 38, 46];
      for (let i = 0; i < 3; i++) {
        const v = tripVehicles[i]!;
        const res = await runStudentTripReturn(
          opts.apiBaseUrl,
          studentTokens[i]!,
          v.code,
          opts.hubId,
          returnBatts[i]!
        );
        const ac = res.returnResult?.autoCharging;
        console.log(
          `   🛵 Trip ${i + 1}: ${v.code} trả về ${opts.hubId} với ${returnBatts[i]}% -> ` +
            `Queued=${ac?.triggered} | Bay=${ac?.slotNumber ?? '-'} · ${ac?.chargerCode ?? '-'}`
        );
      }

      await printQueueSnapshot(opts.apiBaseUrl, opts.hubId, sysToken, 'Step 1 — Sau 3 Trip trả xe');
    }

    // -------------------------------------------------------------------------
    // STEP 2: Force 1 healthy vehicle (72%) -> jumps to Rank #1
    // -------------------------------------------------------------------------
    if (runAll || opts.step === '2') {
      await waitForNextPhase(rl, opts, 'Step 2 — Ép Force 1 xe pin 72% -> Nhảy lên Rank #1 & đảo Pool');

      const forceCandidate = await prisma.vehicle.findFirst({
        where: {
          currentHubId: opts.hubId,
          status: VehicleStatus.AVAILABLE,
          vehicleType: { category: VehicleCategory.E_MOTORCYCLE },
        },
        orderBy: { code: 'asc' },
      });
      if (!forceCandidate) {
        throw new Error(`Không tìm thấy xe E_MOTORCYCLE AVAILABLE tại ${opts.hubId} cho Step 2`);
      }

      const forcedReq = await apiRequest<any>(opts.apiBaseUrl, '/charging/fleet-requests', {
        method: 'POST',
        token: sysToken,
        body: {
          vehicleId: forceCandidate.id,
          hubId: opts.hubId,
          force: true,
          batterySoc: 72,
        },
      });
      console.log(`⚡ Đã Force xe ${forceCandidate.code} (72%) -> Session ${forcedReq.sessionId} (Rank #${forcedReq.rank})`);

      await printQueueSnapshot(opts.apiBaseUrl, opts.hubId, sysToken, 'Step 2 — Sau khi ép Force 72%');
    }

    // -------------------------------------------------------------------------
    // STEP 3: Saturate 23/25 FLEXIBLE chargers, leaving exactly 2 E_MOTORCYCLE chargers AVAILABLE
    // -------------------------------------------------------------------------
    if (runAll || opts.step === '3') {
      await waitForNextPhase(rl, opts, 'Step 3 — Lấp đầy 23/25 trụ sạc (chừa lại đúng 2 trụ E_MOTORCYCLE trống)');

      // Plug in existing PENDING items first on non-reserved chargers
      const hubChargers = await prisma.chargingPoint.findMany({
        where: {
          hubId: opts.hubId,
          status: ChargingPointStatus.AVAILABLE,
          parkingSpace: { allocationType: SpaceAllocationType.FLEXIBLE },
        },
        include: { parkingSpace: true },
        orderBy: { code: 'asc' },
      });

      const motoChargers = hubChargers.filter((c) => c.parkingSpace?.allowedVehicleType === VehicleCategory.E_MOTORCYCLE);
      if (motoChargers.length < 2) {
        throw new Error(`Cần ít nhất 2 trụ E_MOTORCYCLE AVAILABLE tại ${opts.hubId}, hiện có ${motoChargers.length}`);
      }
      const reservedTwoChargers = motoChargers.slice(-2);
      const reservedTwoIds = new Set(reservedTwoChargers.map((c) => c.id));
      console.log(`   🔒 Chừa lại 2 trụ trống cho Step 4: ${reservedTwoChargers.map((c) => c.code).join(', ')}`);

      // Plug in any existing PENDING queue items onto non-reserved chargers
      const currentQ = await apiRequest<any>(opts.apiBaseUrl, `/charging/fleet-queue?hubId=${opts.hubId}`, { token: sysToken });
      const pendingNow: any[] = (currentQ.items ?? []).filter((i: any) => i.status === 'PENDING');
      const fillChargers = hubChargers.filter((c) => !reservedTwoIds.has(c.id));

      for (const item of pendingNow) {
        const matchIdx = fillChargers.findIndex(
          (c) =>
            c.status === ChargingPointStatus.AVAILABLE &&
            (!item.vehicleCategory || c.parkingSpace?.allowedVehicleType === item.vehicleCategory)
        );
        if (matchIdx >= 0) {
          const target = fillChargers.splice(matchIdx, 1)[0]!;
          await apiRequest(opts.apiBaseUrl, `/charging/fleet-queue/${item.sessionId}/plug-in`, {
            method: 'POST',
            token: hubOpToken,
            body: { chargerId: target.id },
          });
        }
      }

      // Refresh remaining non-reserved AVAILABLE chargers and fill them using hub vehicles
      const remainingChargers = await prisma.chargingPoint.findMany({
        where: {
          hubId: opts.hubId,
          id: { notIn: [...reservedTwoIds] },
          status: ChargingPointStatus.AVAILABLE,
          parkingSpace: { allocationType: SpaceAllocationType.FLEXIBLE },
        },
        include: { parkingSpace: true },
        orderBy: { code: 'asc' },
      });

      const batchItems: Array<{ vehicleId: string; force: boolean; batterySoc: number; chargerId: string }> = [];
      const usedVehIds = new Set<string>();

      for (const ch of remainingChargers) {
        const cat = ch.parkingSpace?.allowedVehicleType ?? VehicleCategory.E_MOTORCYCLE;
        const candidate = await prisma.vehicle.findFirst({
          where: {
            currentHubId: opts.hubId,
            status: VehicleStatus.AVAILABLE,
            id: { notIn: [...usedVehIds] },
            vehicleType: { category: cat },
          },
          orderBy: { code: 'asc' },
        });
        if (!candidate) continue;
        usedVehIds.add(candidate.id);
        batchItems.push({
          vehicleId: candidate.id,
          force: true,
          batterySoc: 35 + (batchItems.length % 45),
          chargerId: ch.id,
        });
      }

      if (batchItems.length > 0) {
        await apiRequest(opts.apiBaseUrl, '/charging/fleet-requests/batch', {
          method: 'POST',
          token: sysToken,
          body: {
            hubId: opts.hubId,
            items: batchItems.map(({ vehicleId, force, batterySoc }) => ({ vehicleId, force, batterySoc })),
          },
        });

        const afterBatch = await apiRequest<any>(opts.apiBaseUrl, `/charging/fleet-queue?hubId=${opts.hubId}`, {
          token: sysToken,
        });
        const newPending = (afterBatch.items ?? []).filter((i: any) => i.status === 'PENDING');
        for (const item of newPending) {
          const matched = batchItems.find((b) => b.vehicleId === item.vehicleId);
          await apiRequest(opts.apiBaseUrl, `/charging/fleet-queue/${item.sessionId}/plug-in`, {
            method: 'POST',
            token: hubOpToken,
            body: matched ? { chargerId: matched.chargerId } : {},
          });
        }
      }

      await printQueueSnapshot(opts.apiBaseUrl, opts.hubId, sysToken, 'Step 3 — Hub đầy 23/25 trụ (còn đúng 2 trụ trống)');
    }

    // -------------------------------------------------------------------------
    // STEP 4: 5 concurrent PENDING orders (1 Force + 4 Trips) fighting for 2 free chargers
    // -------------------------------------------------------------------------
    if (runAll || opts.step === '4') {
      await waitForNextPhase(
        rl,
        opts,
        'Step 4 — Đưa 5 đơn mới (1 Force 64% + 4 Trip nhả về 49%, 24%, 41%, 16%) vào tranh 2 trụ cuối'
      );

      // 1 Force order at target hub
      const forceVeh = await prisma.vehicle.findFirst({
        where: {
          currentHubId: opts.hubId,
          status: VehicleStatus.AVAILABLE,
          vehicleType: { category: VehicleCategory.E_MOTORCYCLE },
        },
        orderBy: { code: 'asc' },
      });
      if (!forceVeh) throw new Error(`Không đủ xe E_MOTORCYCLE AVAILABLE tại ${opts.hubId}`);

      await apiRequest(opts.apiBaseUrl, '/charging/fleet-requests', {
        method: 'POST',
        token: sysToken,
        body: { vehicleId: forceVeh.id, hubId: opts.hubId, force: true, batterySoc: 64 },
      });
      console.log(`   ⚡ Đơn #1 (Force): ${forceVeh.code} (64%)`);

      // 4 Student Trips returning from sourceHubId -> hubId
      const tripVehicles = await prisma.vehicle.findMany({
        where: {
          currentHubId: opts.sourceHubId,
          status: VehicleStatus.AVAILABLE,
          vehicleType: { category: VehicleCategory.E_MOTORCYCLE },
        },
        take: 4,
        orderBy: { code: 'asc' },
      });
      if (tripVehicles.length < 4) {
        throw new Error(`Không đủ 4 xe E_MOTORCYCLE AVAILABLE tại ${opts.sourceHubId} cho Step 4`);
      }

      const fourBatts = [49, 24, 41, 16];
      for (let i = 0; i < 4; i++) {
        const v = tripVehicles[i]!;
        const res = await runStudentTripReturn(
          opts.apiBaseUrl,
          studentTokens[i + 3]!,
          v.code,
          opts.hubId,
          fourBatts[i]!
        );
        const ac = res.returnResult?.autoCharging;
        console.log(
          `   🛵 Trip ${i + 1}: ${v.code} trả về ${fourBatts[i]}% -> Assigned Bay=${ac?.slotNumber ?? 'F-pool'} · ${ac?.chargerCode ?? 'Pool'}`
        );
      }

      await printQueueSnapshot(opts.apiBaseUrl, opts.hubId, sysToken, 'Step 4 — Bảng xếp hạng 5 đơn tranh 2 trụ cuối');
    }

    // -------------------------------------------------------------------------
    // STEP 5: Plug in top 2 -> 25/25 charging -> Inspect Power Sharing
    // -------------------------------------------------------------------------
    if (runAll || opts.step === '5') {
      await waitForNextPhase(rl, opts, 'Step 5 — Cắm nốt 2 đơn đầu bảng (25/25 trụ sạc) -> Kiểm chứng Chia công suất');

      const plugRes = await apiRequest<any>(opts.apiBaseUrl, '/charging/fleet-queue/plug-in/batch', {
        method: 'POST',
        token: hubOpToken,
        body: { hubId: opts.hubId },
      });
      console.log(`✅ Đã cắm ${plugRes.pluggedCount ?? 2} xe đầu bảng vào 2 trụ cuối.`);

      await printQueueSnapshot(opts.apiBaseUrl, opts.hubId, sysToken, 'Step 5 — Full 25/25 trụ & Chia tải công suất');
    }

    // -------------------------------------------------------------------------
    // STEP 6: Stop 6 sessions (>5 rows Clear Bay), Auto-Swap 1 PENDING, Clear Bay
    // -------------------------------------------------------------------------
    if (runAll || opts.step === '6') {
      await waitForNextPhase(rl, opts, 'Step 6 — Stop 6 xe (test Clear Bay 6 dòng), Auto-Swap & Clear Bay');

      const qBeforeStop = await apiRequest<any>(opts.apiBaseUrl, `/charging/fleet-queue?hubId=${opts.hubId}`, {
        token: sysToken,
      });
      const activeToStop = (qBeforeStop.items ?? []).filter((i: any) => i.status === 'CHARGING').slice(0, 6);

      for (const item of activeToStop) {
        await apiRequest(opts.apiBaseUrl, `/charging/fleet-queue/${item.sessionId}/stop`, {
          method: 'POST',
          token: hubOpToken,
          body: { finalBattery: 88 },
        });
      }
      console.log(`🛑 Đã Stop ${activeToStop.length} xe -> chuyển sang Bays awaiting physical clearance.`);

      const qAfterStop = await printQueueSnapshot(
        opts.apiBaseUrl,
        opts.hubId,
        sysToken,
        'Step 6a — Sau khi Stop 6 xe (Kiểm tra phân trang Clear Bay < > & Queue Ready)'
      );

      const nextReady = (qAfterStop.items ?? []).find((i: any) => i.status === 'PENDING' && i.canPlugInNow);
      if (nextReady) {
        await apiRequest(opts.apiBaseUrl, `/charging/fleet-queue/${nextReady.sessionId}/plug-in`, {
          method: 'POST',
          token: hubOpToken,
          body: {},
        });
        console.log(`🔁 Đã Auto-Swap cắm ngay ${nextReady.vehicleCode} (${nextReady.batteryStart}%) vào chuồng vừa sạc xong!`);
      }

      const qAfterSwap = await printQueueSnapshot(
        opts.apiBaseUrl,
        opts.hubId,
        sysToken,
        'Step 6b — Sau khi Auto-Swap 1 xe & chuẩn bị Clear Bay thủ công'
      );

      for (const bay of qAfterSwap.baysAwaitingClear ?? []) {
        await apiRequest(opts.apiBaseUrl, `/charging/points/${bay.chargerId}/clear-bay`, {
          method: 'POST',
          token: hubOpToken,
          body: {},
        });
      }
      console.log(`🧹 Đã Clear Bay toàn bộ ${qAfterSwap.baysAwaitingClear?.length ?? 0} chuồng còn lại về AVAILABLE.`);
      await printQueueSnapshot(opts.apiBaseUrl, opts.hubId, sysToken, 'Step 6c — Hoàn tất chu trình');
    }

    console.log(`\n🎉 Mô phỏng Smart Charging hoàn tất! (Chạy 'npm run sim:charging -- --step=reset' nếu muốn dọn lại Hub).`);
  } finally {
    rl.close();
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('\n❌ Simulation failed:', err);
  process.exit(1);
});
