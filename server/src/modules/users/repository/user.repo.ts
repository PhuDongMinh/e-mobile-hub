import { User } from '../user.model.js';
import { IBaseRepository } from '../../../core/interfaces/base.repository.js';
import { Role } from '@e-mobile-hub/shared/domain/enum';

export interface IUserRepository extends IBaseRepository<User> {
  findByEmail(email: string): Promise<User | null>;
  findByRole(role: Role): Promise<User[]>;
}