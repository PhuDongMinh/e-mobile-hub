import { Role, UserStatus } from '@e-mobile-hub/shared/domain/enum';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { BadRequestError, ConflictError } from '../../core/errors/app.error.js';
import { AdminErrorCode } from '@e-mobile-hub/shared/domain/error-codes';

export class AdminService {
  constructor(private readonly usersCollection: any[]) {}

  async createSysOp(email: string, password: string, fullName: string) {
    if (!email || !password || !fullName) {
      throw new BadRequestError(
        'Missing required system operator fields: email, password, fullName',
        AdminErrorCode.MISSING_REQUIRED_FIELDS
      );
    }

    const existingUser = this.usersCollection.find((u) => u.email === email);
    if (existingUser) {
      throw new ConflictError(
        'An account with this email already exists',
        AdminErrorCode.EMAIL_ALREADY_EXISTS
      );
    }

    console.log(`[Admin] Đang tạo System Operator với email: ${email}`);
    
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);
    
    const newOperator = {
      id: crypto.randomUUID(),
      email,
      passwordHash,
      fullName,
      role: Role.SYSTEM_OPERATOR,
      status: UserStatus.ACTIVE,
      phoneNumber: null,
      studentId: null,
      managedHubId: null,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    
    this.usersCollection.push(newOperator);
    return newOperator;
  }
}