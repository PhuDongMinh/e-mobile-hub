import type { Prisma } from '../../src/generated/prisma/index.js';
import { DispatchOrderStatus } from '../../src/generated/prisma/index.js';
import { relativeOffset, timeOffset } from './seed-time.js';

// Explicit seed records. Edit this file, then run the database seed to apply changes.
export const DISPATCH_ORDERS: Array<Prisma.DispatchOrderUncheckedCreateInput> = [
  {
    id: 'dispatch-1',
    code: 'DO-K7M3P9',
    fromHubId: 'hub-1',
    toHubId: 'hub-3',
    createdBy: 'user-system-operator-1',
    assignedTo: 'user-maintenance-1',
    status: DispatchOrderStatus.COMPLETED,
    scheduledDeparture: timeOffset(-2.0),
    actualDeparture: timeOffset(-1.8),
    completedAt: timeOffset(-1.3),
    notes: 'Điều phối bổ sung xe giờ cao điểm sáng sang Ga Metro ĐHQG',
    createdAt: timeOffset(-2.0),
    updatedAt: timeOffset(-1.3),
  },
  {
    id: 'dispatch-2',
    code: 'DO-N4R8W2',
    fromHubId: 'hub-1',
    toHubId: 'hub-2',
    createdBy: 'user-system-operator-1',
    assignedTo: 'user-maintenance-1',
    status: DispatchOrderStatus.PENDING,
    scheduledDeparture: relativeOffset(1, 30),
    actualDeparture: null,
    completedAt: null,
    notes: 'Chuẩn bị điều phối 2 xe sang Hub KTX B (1 xe cần sạc ưu tiên theo Departure First)',
    createdAt: relativeOffset(0, -15),
    updatedAt: relativeOffset(0, -15),
  },
];
