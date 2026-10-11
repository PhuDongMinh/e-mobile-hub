import bcrypt from 'bcrypt';
import { Role, UserStatus } from '@e-mobile-hub/shared/domain/enum';
import { IUserRepository } from './repository/user.repo.js';
import { userMockRepository } from './repository/user.mock.repo.js';
import { CreateStaffRequestDto } from './user.dto.js';
import { User } from './user.model.js';
import { UserErrorCode, AuthErrorCode } from '@e-mobile-hub/shared/domain/error-codes'; 
import { BadRequestError, ConflictError, NotFoundError } from '../../core/errors/app.error.js';

export class UserService {
  constructor(private readonly userRepo: IUserRepository = userMockRepository) {}

  async createStaffAccount(dto: CreateStaffRequestDto): Promise<Omit<User, 'passwordHash'>> {
    const { email, password, fullName, role, managedHubId, phoneNumber } = dto;

    if (!email || !password || !fullName || !role) {
      throw new BadRequestError(
        'Missing required staff fields: email, password, fullName, role',
        UserErrorCode.MISSING_REQUIRED_FIELDS
      );
    }

    if (role !== Role.HUB_OPERATOR && role !== Role.MAINTENANCE_STAFF) {
      throw new BadRequestError(
        'Staff role must be either HUB_OPERATOR or MAINTENANCE_STAFF',
        UserErrorCode.INVALID_STAFF_ROLE
      );
    }

    if (role === Role.HUB_OPERATOR && !managedHubId) {
      throw new BadRequestError(
        'HubId is required when creating a HUB_OPERATOR',
        UserErrorCode.MISSING_MANAGED_HUB_ID
      );
    }

    const existingUser = await this.userRepo.findByEmail(email);
    if (existingUser) {
      throw new ConflictError(
        'An account with this email already exists',
        AuthErrorCode.EMAIL_ALREADY_EXISTS
      );
    }

    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    const newStaff = await this.userRepo.create({
      email,
      passwordHash,
      fullName,
      role,
      status: UserStatus.ACTIVE,
      managedHubId: role === Role.HUB_OPERATOR ? (managedHubId || null) : null,
      phoneNumber: phoneNumber || null,
      studentId: null,
    });

    const { passwordHash: _, ...safeUser } = newStaff;
    return safeUser;
  }

  async getAllUsers(): Promise<Omit<User, 'passwordHash'>[]> {
    const users = await this.userRepo.findAll();
    return users.map(({ passwordHash, ...safeUser }) => safeUser);
  }

  async getUserById(id: string): Promise<Omit<User, 'passwordHash'> | null> {
    const user = await this.userRepo.findById(id);
    if (!user) {
      throw new NotFoundError('User not found', UserErrorCode.USER_NOT_FOUND);
    };
    const { passwordHash, ...safeUser } = user;
    return safeUser;
  }
}

export const userService = new UserService();