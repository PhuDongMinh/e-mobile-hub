import type { Prisma } from '../../src/generated/prisma/index.js';
import { DispatchOrderStatus } from '../../src/generated/prisma/index.js';
import { timeOffset } from './seed-time.js';

// Explicit seed records. Edit this file, then run the database seed to apply changes.
export const DISPATCH_ORDERS: Array<Prisma.DispatchOrderUncheckedCreateInput> = [
  {
    id: 'dispatch-1',
    code: 'DO-20261028-001',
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
];
