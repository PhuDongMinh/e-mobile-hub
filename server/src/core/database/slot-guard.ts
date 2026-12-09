import { ReservationStatus } from '@e-mobile-hub/shared/domain/enum';
import { ChargingErrorCode, ParkingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { Prisma } from '../../generated/prisma/index.js';
import { ConflictError } from '../errors/app.error.js';

/**
 * Chống đặt trùng chỗ đỗ / trụ sạc. Mọi transaction ghi lịch phải gọi `lockSlots` trước rồi mới kiểm tra trùng:
 * kiểm tra mà không khóa thì hai request đồng thời cùng thấy chỗ trống và cùng ghi.
 */

const ACTIVE_STATUSES: ReservationStatus[] = [
  ReservationStatus.PENDING,
  ReservationStatus.CONFIRMED,
  ReservationStatus.CHECKED_IN,
];

type MaybeId = string | null | undefined;

function uniqueIds(ids: MaybeId[] = []): string[] {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}

/**
 * Khóa theo thứ tự cố định (đặt đỗ → chỗ đỗ → trụ sạc, mỗi nhóm theo id) để các transaction không deadlock nhau.
 * NO KEY UPDATE: vẫn loại trừ lẫn nhau nhưng không chặn các INSERT chỉ tham chiếu khóa ngoại tới dòng này.
 */
export async function lockSlots(
  tx: Prisma.TransactionClient,
  target: { parkingReservationId?: MaybeId; parkingSpaceIds?: MaybeId[]; chargingPointIds?: MaybeId[] }
): Promise<void> {
  if (target.parkingReservationId) {
    await tx.$queryRaw`SELECT id FROM "parking_reservations" WHERE id = ${target.parkingReservationId} FOR NO KEY UPDATE`;
  }
  const spaceIds = uniqueIds(target.parkingSpaceIds);
  if (spaceIds.length > 0) {
    await tx.$queryRaw`SELECT id FROM "parking_spaces" WHERE id IN (${Prisma.join(spaceIds)}) ORDER BY id FOR NO KEY UPDATE`;
  }
  const chargerIds = uniqueIds(target.chargingPointIds);
  if (chargerIds.length > 0) {
    await tx.$queryRaw`SELECT id FROM "charging_points" WHERE id IN (${Prisma.join(chargerIds)}) ORDER BY id FOR NO KEY UPDATE`;
  }
}

export async function assertSpaceFree(
  tx: Prisma.TransactionClient,
  params: { parkingSpaceId: string; startTime: Date; endTime: Date; excludeReservationId?: MaybeId },
  message: string,
  errorCode: ParkingErrorCode | ChargingErrorCode = ParkingErrorCode.PARKING_SCHEDULE_CONFLICT
): Promise<void> {
  const conflict = await tx.parkingReservation.findFirst({
    where: {
      parkingSpaceId: params.parkingSpaceId,
      status: { in: ACTIVE_STATUSES },
      startTime: { lt: params.endTime },
      endTime: { gt: params.startTime },
      ...(params.excludeReservationId ? { id: { not: params.excludeReservationId } } : {}),
    },
    select: { id: true },
  });
  if (conflict) throw new ConflictError(message, errorCode);
}

export async function assertChargerFree(
  tx: Prisma.TransactionClient,
  params: {
    chargingPointId: string;
    startTime: Date;
    endTime: Date;
    excludeReservationId?: MaybeId;
    /** Bỏ qua lượt sạc gắn với chính đặt đỗ này. */
    excludeParkingReservationId?: MaybeId;
    /** Yêu cầu sạc xe của hub còn đang xếp hàng thì chưa giữ trụ. */
    ignoreFleetPending?: boolean;
  },
  message: string
): Promise<void> {
  const and: Prisma.ChargingReservationWhereInput[] = [];
  if (params.excludeParkingReservationId) {
    // `not` trên cột NULL sẽ loại luôn lượt sạc xe của hub (không có đặt đỗ), nên phải giữ NULL lại.
    and.push({
      OR: [
        { parkingReservationId: null },
        { parkingReservationId: { not: params.excludeParkingReservationId } },
      ],
    });
  }
  if (params.ignoreFleetPending) {
    and.push({ NOT: { status: ReservationStatus.PENDING, source: 'HUB_VEHICLE' } });
  }
  const conflict = await tx.chargingReservation.findFirst({
    where: {
      chargingPointId: params.chargingPointId,
      status: { in: ACTIVE_STATUSES },
      startTime: { lt: params.endTime },
      endTime: { gt: params.startTime },
      ...(params.excludeReservationId ? { id: { not: params.excludeReservationId } } : {}),
      AND: and,
    },
    select: { id: true },
  });
  if (conflict) throw new ConflictError(message, ChargingErrorCode.CHARGING_SCHEDULE_CONFLICT);
}

/** Xe trước có thể ở lại quá giờ đặt, nên lúc nhận chỗ phải xét xe đang đỗ chứ không chỉ xét lịch. */
export async function assertSpaceVacant(
  tx: Prisma.TransactionClient,
  parkingSpaceId: string,
  reservationId: string
): Promise<void> {
  const occupant = await tx.parkingReservation.findFirst({
    where: {
      parkingSpaceId,
      status: ReservationStatus.CHECKED_IN,
      id: { not: reservationId },
    },
    select: { id: true },
  });
  if (occupant) {
    throw new ConflictError(
      'Another vehicle is still checked in at this parking space',
      ParkingErrorCode.PARKING_SLOT_UNAVAILABLE
    );
  }
}
