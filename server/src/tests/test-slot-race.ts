/**
 * Đặt trùng chỗ đỗ / trụ sạc khi nhiều request đến cùng lúc (PostgreSQL thật, cần seed).
 * Chạy: DATABASE_URL=<db thử nghiệm> npx tsx src/tests/test-slot-race.ts
 */
import assert from 'node:assert/strict';
import {
  ChargingPointStatus,
  ChargingSessionStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  Role,
} from '@e-mobile-hub/shared/domain/enum';
import { ParkingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { chargingService, parkingService } from '../composition-root.js';
import prisma from '../core/database/prisma.js';
import { AppError } from '../core/errors/app.error.js';
import { ChargingPrismaRepository } from '../modules/charging/repository/charging.prisma.repo.js';

const HUB = 'hub-1';
const PLAIN_SLOT = 'parking-H01-private-043';
const MINUTE = 60_000;
const ROUNDS = 10;
const startedAt = new Date();
const base = Date.now() + 72 * 60 * MINUTE;

const student = (n: number) => ({
  id: `user-sim-student-${String(n).padStart(4, '0')}`,
  email: `race-${n}@test.local`,
  role: Role.STUDENT,
  fullName: `Race ${n}`,
  managedHubId: null,
});
const users = Array.from({ length: 12 }, (_, i) => student(i + 1));
/** Mỗi vòng dùng một khung giờ riêng, cách nhau đủ xa để không ảnh hưởng nhau. */
let slotIndex = 0;
const nextStart = () => base + slotIndex++ * 12 * 60 * MINUTE;
const iso = (ms: number) => new Date(ms).toISOString();

/** Trong lúc tranh chấp chỉ chấp nhận từ chối nghiệp vụ (AppError); deadlock hay lỗi DB là hỏng. */
async function race<T>(calls: Array<() => Promise<T>>): Promise<T[]> {
  const results = await Promise.allSettled(calls.map((call) => call()));
  const won: T[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') won.push(result.value);
    else assert.ok(result.reason instanceof AppError, `unexpected error: ${result.reason}`);
  }
  return won;
}

async function overlaps(): Promise<{ parking: number; charging: number }> {
  const [row] = await prisma.$queryRaw<Array<{ parking: number; charging: number }>>`
    SELECT
      (SELECT count(*)::int FROM parking_reservations a JOIN parking_reservations b
        ON a.parking_space_id = b.parking_space_id AND a.id < b.id
        AND a.start_time < b.end_time AND a.end_time > b.start_time
        WHERE a.created_at >= ${startedAt} AND b.created_at >= ${startedAt}
        AND a.status IN ('PENDING','CONFIRMED','CHECKED_IN') AND b.status IN ('PENDING','CONFIRMED','CHECKED_IN')) AS parking,
      (SELECT count(*)::int FROM charging_reservations a JOIN charging_reservations b
        ON a.charging_point_id = b.charging_point_id AND a.id < b.id
        AND a.start_time < b.end_time AND a.end_time > b.start_time
        WHERE a.created_at >= ${startedAt} AND b.created_at >= ${startedAt}
        AND a.status IN ('PENDING','CONFIRMED','CHECKED_IN') AND b.status IN ('PENDING','CONFIRMED','CHECKED_IN')) AS charging`;
  return row!;
}

const failures: string[] = [];
async function step(name: string, run: () => Promise<void>): Promise<void> {
  const before = await overlaps();
  try {
    await run();
    const after = await overlaps();
    assert.deepEqual(after, before, `new overlaps: ${JSON.stringify({ before, after })}`);
    console.log(`✅ ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`❌ ${name}: ${error instanceof Error ? error.message.split('\n')[0] : error}`);
  }
}

async function main() {
  const chargers = await prisma.chargingPoint.findMany({
    where: {
      hubId: HUB,
      status: ChargingPointStatus.AVAILABLE,
      parkingSpace: { allocationType: 'PRIVATE_ONLY', status: ParkingSpaceStatus.AVAILABLE },
    },
    orderBy: { id: 'asc' },
    take: 3,
  });
  assert.equal(chargers.length, 3, 'seed must provide 3 free private charging bays');
  const [first, second, third] = chargers as [typeof chargers[0], typeof chargers[0], typeof chargers[0]];

  /** Các trụ mà handleBayFault sẽ thử trước khi chuyển chỗ. */
  const bays = (
    await prisma.chargingPoint.findMany({
      where: {
        hubId: HUB,
        status: ChargingPointStatus.AVAILABLE,
        id: { not: second.id },
        parkingSpace: { allocationType: { in: ['PRIVATE_ONLY', 'FLEXIBLE'] }, status: ParkingSpaceStatus.AVAILABLE },
      },
      orderBy: { parkingSpace: { slotNumber: 'asc' } },
      take: 5,
    })
  ).map((charger) => charger.id);

  const charge = (user: typeof users[0], chargerId: string, start: number) => () =>
    chargingService.createChargingRequest(
      { hubId: HUB, chargerId, startTime: iso(start), endTime: iso(start + 35 * MINUTE) },
      user.id
    );
  const park = (user: typeof users[0], start: number, minutes = 35) => () =>
    parkingService.createReservation(
      { hubId: HUB, slotId: PLAIN_SLOT, startTime: iso(start), endTime: iso(start + minutes * MINUTE) },
      user.id
    );

  const fleetIds: string[] = [];
  const vehicle = await prisma.vehicle.findFirstOrThrow({
    where: { currentHubId: HUB, status: 'AVAILABLE' },
    orderBy: { id: 'asc' },
  });

  try {
    await step('12 students book the same charger at once: exactly one wins', async () => {
      for (let i = 0; i < ROUNDS; i += 1) {
        const start = nextStart();
        const won = await race(users.map((user, n) => charge(user, first.id, start + n * 1000)));
        assert.equal(won.length, 1, `winners=${won.length}`);
      }
    });

    await step('12 students book the same plain space at once: exactly one wins', async () => {
      for (let i = 0; i < ROUNDS; i += 1) {
        const start = nextStart();
        const won = await race(users.map((user) => park(user, start)));
        assert.equal(won.length, 1, `winners=${won.length}`);
      }
    });

    await step('rescheduling onto a bay while others book it', async () => {
      for (let i = 0; i < ROUNDS; i += 1) {
        const start = nextStart();
        const target = start + 120 * MINUTE;
        const a = await charge(users[0]!, second.id, start)();
        const b = await charge(users[1]!, third.id, start)();
        const move = (code: string, user: typeof users[0]) => () =>
          chargingService.rescheduleSession(
            code,
            { startTime: iso(target), endTime: iso(target + 35 * MINUTE), chargerId: first.id },
            user
          );
        await race<unknown>([
          move(a.sessionId, users[0]!),
          move(b.sessionId, users[1]!),
          ...users.slice(2, 6).map((user) => charge(user, first.id, target)),
        ]);
      }
    });

    await step('extending parking while others book the following window', async () => {
      for (let i = 0; i < ROUNDS; i += 1) {
        const start = nextStart();
        const held = await park(users[0]!, start)();
        await race<unknown>([
          () => parkingService.extendReservation(held.bookingCode, { extensionMinutes: 60 }, users[0]!),
          ...users.slice(1, 6).map((user) => park(user, start + 40 * MINUTE)),
        ]);
      }
    });

    await step('changing parking time while others book the new window', async () => {
      for (let i = 0; i < ROUNDS; i += 1) {
        const start = nextStart();
        const target = start + 120 * MINUTE;
        const held = await park(users[0]!, start)();
        await race<unknown>([
          () =>
            parkingService.changeReservationTime(
              held.bookingCode,
              { startTime: iso(target), endTime: iso(target + 35 * MINUTE) },
              users[0]!
            ),
          ...users.slice(1, 6).map((user) => park(user, target)),
        ]);
      }
    });

    await step('check-in and plug-in are refused while another vehicle is still in the space', async () => {
      const start = nextStart();
      const late = start + 60 * MINUTE;
      const stay = await park(users[0]!, start)();
      await parkingService.checkIn(stay.bookingCode, users[0]!, new Date(start));
      const next = await park(users[1]!, late)();
      await assert.rejects(
        parkingService.checkIn(next.bookingCode, users[1]!, new Date(late)),
        (error: AppError) => error.errorCode === ParkingErrorCode.PARKING_SLOT_UNAVAILABLE
      );
      await parkingService.endParking(stay.bookingCode, users[0]!, new Date(late));
      await parkingService.checkIn(next.bookingCode, users[1]!, new Date(late));

      const plugged = await charge(users[2]!, third.id, start)();
      await chargingService.plugInSession(plugged.sessionId, users[2]!, new Date(start));
      const waiting = await charge(users[3]!, third.id, late)();
      await assert.rejects(
        chargingService.plugInSession(waiting.sessionId, users[3]!, new Date(late)),
        (error: AppError) => error.errorCode === ParkingErrorCode.PARKING_SLOT_UNAVAILABLE
      );
    });

    await step('a hub vehicle and students take the same free charger: exactly one wins', async () => {
      const repo = new ChargingPrismaRepository();
      for (let i = 0; i < ROUNDS; i += 1) {
        const start = nextStart();
        const id = `race-fleet-${startedAt.getTime()}-${i}`;
        fleetIds.push(id);
        // Queued on another charger, then plugged into the one students are booking.
        await prisma.chargingReservation.create({
          data: {
            id, vehicleId: vehicle.id, hubId: HUB, chargingPointId: second.id, source: 'HUB_VEHICLE',
            status: ReservationStatus.PENDING,
            startTime: new Date(start), endTime: new Date(start + 45 * MINUTE),
          },
        });
        const won = await race<unknown>([
          ...users.slice(0, 3).map((user) => charge(user, first.id, start)),
          () =>
            repo.plugInFleetTx({
              chargingReservationId: id,
              chargingPointId: first.id,
              parkingSpaceId: first.parkingSpaceId,
              vehicleId: vehicle.id,
              windowEnd: new Date(start + 45 * MINUTE),
              newChargingSession: {
                id: `${id}-session`, chargingReservationId: id, startedAt: new Date(start), endedAt: null,
                totalEnergyKwh: 0, status: ChargingSessionStatus.CHARGING,
                createdAt: new Date(start), updatedAt: new Date(start),
              },
            }),
          ...users.slice(3, 6).map((user) => charge(user, first.id, start)),
        ]);
        assert.equal(won.length, 1, `winners=${won.length}`);
      }
    });

    await step('a faulty bay moves its booking while others book the alternatives', async () => {
      for (let i = 0; i < 3; i += 1) {
        const start = nextStart();
        const held = await charge(users[0]!, second.id, start)();
        await race<unknown>([
          () => parkingService.handleBayFault(second.parkingSpaceId!, { reason: 'race test' }),
          ...users.slice(1, 12).map((user, n) => charge(user, bays[n % bays.length]!, start)),
        ]);
        const moved = await prisma.parkingReservation.findUniqueOrThrow({ where: { id: held.parkingReservationId } });
        assert.ok(moved.status === 'CANCELLED' || moved.parkingSpaceId !== second.parkingSpaceId, 'still on the faulty bay');
        await prisma.parkingSpace.update({ where: { id: second.parkingSpaceId! }, data: { status: 'AVAILABLE' } });
        await prisma.chargingPoint.update({ where: { id: second.id }, data: { status: 'AVAILABLE' } });
      }
    });
  } finally {
    await prisma.chargingSession.deleteMany({ where: { chargingReservationId: { in: fleetIds } } });
    await prisma.chargingReservation.deleteMany({ where: { id: { in: fleetIds } } });
    await prisma.vehicle.update({
      where: { id: vehicle.id },
      data: { status: vehicle.status, currentParkingSpaceId: vehicle.currentParkingSpaceId },
    });
    const mine = { createdAt: { gte: startedAt }, userId: { in: users.map((user) => user.id) } };
    await prisma.chargingSession.deleteMany({ where: { reservation: mine } });
    await prisma.chargingReservation.deleteMany({ where: mine });
    await prisma.parkingSession.deleteMany({ where: { reservation: mine } });
    await prisma.parkingReservation.deleteMany({ where: mine });
    await prisma.parkingSpace.updateMany({
      where: { id: { in: [PLAIN_SLOT, ...chargers.map((c) => c.parkingSpaceId!)] } },
      data: { status: ParkingSpaceStatus.AVAILABLE },
    });
    await prisma.chargingPoint.updateMany({
      where: { id: { in: chargers.map((c) => c.id) } },
      data: { status: ChargingPointStatus.AVAILABLE },
    });
    await prisma.$disconnect();
  }
  if (failures.length) throw new Error(`${failures.length} step(s) failed`);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
);
