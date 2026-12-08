import type { Prisma } from '../../src/generated/prisma/index.js';
import { relativeOffset, timeOffset } from './seed-time.js';

// Explicit seed records. Edit this file, then run the database seed to apply changes.
export const DISPATCH_ORDER_ITEMS: Array<Prisma.DispatchOrderItemUncheckedCreateInput> = [
  {
    id: 'dispatch-item-1',
    dispatchOrderId: 'dispatch-1',
    vehicleId: 'vehicle-H03-011',
    createdAt: timeOffset(-2.0),
  },
  {
    id: 'dispatch-item-2',
    dispatchOrderId: 'dispatch-2',
    vehicleId: 'vehicle-H01-005',
    createdAt: relativeOffset(0, -15),
  },
  {
    id: 'dispatch-item-3',
    dispatchOrderId: 'dispatch-2',
    vehicleId: 'vehicle-H01-493',
    createdAt: relativeOffset(0, -15),
  },
];
