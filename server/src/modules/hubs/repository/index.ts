import { config } from '../../../core/configs/config.js';
import { IHubRepository } from './hubs.repo.js';
import { hubMockRepository } from './hubs.mock.repo.js';
import { hubPrismaRepository } from './hubs.prisma.repo.js';

export const hubRepository: IHubRepository =
  config.database.type === 'postgres' ? hubPrismaRepository : hubMockRepository;

export type { IHubRepository };
export { hubMockRepository, hubPrismaRepository };
export default hubRepository;
