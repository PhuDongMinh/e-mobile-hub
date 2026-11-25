import type { Prisma } from '../../src/generated/prisma/index.js';
import {
  ParkingReservationOrigin,
  ReservationStatus,
} from '../../src/generated/prisma/index.js';
import { relativeOffset } from './seed-time.js';

// Explicit seed records. Historical EXPIRED records explain noshow penalty on user-student-noshow.
export const PARKING_RESERVATIONS: Prisma.ParkingReservationUncheckedCreateInput[] = [
  {
    id: 'parking-res-noshow-1',
    bookingCode: 'PK-A2B3C4',
    userId: 'user-student-noshow',
    hubId: 'hub-1',
    parkingSpaceId: 'parking-H01-private-042',
    origin: ParkingReservationOrigin.DIRECT_PARKING,
    vehicleCategory: 'E_MOTORCYCLE',
    chargingRequested: false,
    startTime: relativeOffset(-72, 0),
    endTime: relativeOffset(-70, 0),
    status: ReservationStatus.EXPIRED,
    createdAt: relativeOffset(-73, 0),
    updatedAt: relativeOffset(-71, -45),
  },
  {
    id: 'parking-res-noshow-2',
    bookingCode: 'PK-D5E6F7',
    userId: 'user-student-noshow',
    hubId: 'hub-1',
    parkingSpaceId: 'parking-H01-private-042',
    origin: ParkingReservationOrigin.DIRECT_PARKING,
    vehicleCategory: 'E_MOTORCYCLE',
    chargingRequested: false,
    startTime: relativeOffset(-48, 0),
    endTime: relativeOffset(-46, 0),
    status: ReservationStatus.EXPIRED,
    createdAt: relativeOffset(-49, 0),
    updatedAt: relativeOffset(-47, -45),
  },
  {
    id: 'parking-res-noshow-3',
    bookingCode: 'PK-G8H9J2',
    userId: 'user-student-noshow',
    hubId: 'hub-1',
    parkingSpaceId: 'parking-H01-private-042',
    origin: ParkingReservationOrigin.DIRECT_PARKING,
    vehicleCategory: 'E_MOTORCYCLE',
    chargingRequested: false,
    startTime: relativeOffset(-24, 0),
    endTime: relativeOffset(-22, 0),
    status: ReservationStatus.EXPIRED,
    createdAt: relativeOffset(-25, 0),
    updatedAt: relativeOffset(-23, -45),
  },
];
