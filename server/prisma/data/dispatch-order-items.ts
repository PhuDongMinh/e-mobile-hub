import type { Prisma } from '../../src/generated/prisma/index.js';
import { timeOffset } from './seed-time.js';

// Explicit seed records. Edit this file, then run the database seed to apply changes.
export const DISPATCH_ORDER_ITEMS: Array<Prisma.DispatchOrderItemUncheckedCreateInput> = [
  {
    id: 'dispatch-item-1',
    dispatchOrderId: 'dispatch-1',
    vehicleId: 'vehicle-10',
    createdAt: timeOffset(-2.0),
  },
];
