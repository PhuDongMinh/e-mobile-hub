import { config } from '../../../core/configs/config.js';
import { IDispatchRepository } from './dispatch.repo.js';
import { dispatchMockRepository } from './dispatch.mock.repo.js';
import { dispatchPrismaRepository } from './dispatch.prisma.repo.js';

export const dispatchRepository: IDispatchRepository =
  config.database.type === 'postgres'
    ? dispatchPrismaRepository
    : dispatchMockRepository;

export type {
  IDispatchRepository,
  DispatchOrderAggregate,
  DispatchOrderFilter,
  DispatchOrderItemVehicleDetail,
  CreateDispatchOrderRecordInput,
} from './dispatch.repo.js';
export { dispatchMockRepository, dispatchPrismaRepository };
export default dispatchRepository;
