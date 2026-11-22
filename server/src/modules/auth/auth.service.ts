import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { StringValue } from 'ms';
import { Role, UserStatus } from '@e-mobile-hub/shared/domain/enum';
import type { IUserRepository } from '../users/repository/user.repo.js';
import { RegisterStudentDto, LoginDto } from './auth.dto.js';
import { User } from '../users/user.model.js';
import { AuthErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { BadRequestError, ConflictError, UnauthorizedError, ForbiddenError } from '../../core/errors/app.error.js';

const DEMO_EMAIL_BY_ROLE: Partial<Record<Role, string>> = {
  [Role.STUDENT]: 'student@hcmut.edu.vn',
  [Role.SYSTEM_OPERATOR]: 'sys@demo.com',
  [Role.HUB_OPERATOR]: 'hub@demo.com',
  [Role.MAINTENANCE_STAFF]: 'maint@demo.com',
};

export class AuthService {
  constructor(private readonly userRepo: IUserRepository) {}

  async registerStudent(dto: RegisterStudentDto): Promise<Omit<User, 'passwordHash'>> {
    const { email, password, fullName, studentId, phoneNumber } = dto;

    if (!email || !password || !fullName || !studentId) {
      throw new BadRequestError(
        'Missing required registration fields: email, password, fullName, studentId',
        AuthErrorCode.MISSING_REQUIRED_FIELDS
      );
    }

    // 1. Email Regex Validation (Strict regex check, no toLowerCase conversion)
    const UNIVERSITY_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@(hcmut\.edu\.vn|hcmussh\.edu\.vn)$/;
    if (!UNIVERSITY_EMAIL_REGEX.test(email)) {
      throw new BadRequestError(
        'Email must belong to a recognized university domain (@hcmut.edu.vn or @hcmussh.edu.vn)',
        AuthErrorCode.INVALID_EMAIL_DOMAIN
      );
    }

    // 2. Mock Email / Verification Notification
    console.log(`[Notification] Verification notification sent to student email: ${email}`);

    // 3. Check for existing account
    const existingUser = await this.userRepo.findByEmail(email);
    if (existingUser) {
      throw new ConflictError(
        'An account with this email already exists',
        AuthErrorCode.EMAIL_ALREADY_EXISTS
      );
    }

    // 4. Hash password
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    // 5. Create Student user (Auto assigned Role.STUDENT and UserStatus.ACTIVE)
    const newUser = await this.userRepo.create({
      email,
      passwordHash,
      fullName,
      studentId,
      phoneNumber: phoneNumber || null,
      role: Role.STUDENT,
      status: UserStatus.ACTIVE,
      managedHubId: null,
    });

    const { passwordHash: _, ...safeUser } = newUser;
    return safeUser;
  }

  async login(dto: LoginDto): Promise<{ token: string; user: Omit<User, 'passwordHash'> }> {
    const { email, password } = dto;

    if (!email || !password) {
      throw new BadRequestError(
        'Email and password are required',
        AuthErrorCode.MISSING_REQUIRED_FIELDS
      );
    }

    const user = await this.userRepo.findByEmail(email);
    if (!user) {
      throw new UnauthorizedError(
        'Invalid email or password',
        AuthErrorCode.INVALID_CREDENTIALS
      );
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenError(
        `Account is currently ${user.status}. Please contact administrator.`,
        AuthErrorCode.ACCOUNT_UNAVAILABLE
      );
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      throw new UnauthorizedError(
        'Invalid email or password',
        AuthErrorCode.INVALID_CREDENTIALS
      );
    }

    const token = this.generateToken(user);
    const { passwordHash: _, ...safeUser } = user;
    return {
      token,
      user: safeUser,
    };
  }

  async loginDemoUser(role: string): Promise<{ token: string; user: Omit<User, 'passwordHash'> }> {
    const normalizedRole = typeof role === 'string' ? (role.trim().toUpperCase() as Role) : undefined;
    if (!normalizedRole || !Object.values(Role).includes(normalizedRole)) {
      throw new UnauthorizedError(
        'Invalid demo account role',
        AuthErrorCode.INVALID_DEMO_ROLE
      );
    }

    const preferredEmail = DEMO_EMAIL_BY_ROLE[normalizedRole];
    let user = preferredEmail ? await this.userRepo.findByEmail(preferredEmail) : null;
    if (!user) {
      const roleMatches = await this.userRepo.findByRole(normalizedRole);
      user = roleMatches.find((u) => u.status === UserStatus.ACTIVE) ?? roleMatches[0] ?? null;
    }

    if (!user) {
      throw new UnauthorizedError(
        'Invalid demo account role',
        AuthErrorCode.INVALID_DEMO_ROLE
      );
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenError(
        `Account is currently ${user.status}. Please contact administrator.`,
        AuthErrorCode.ACCOUNT_UNAVAILABLE
      );
    }

    const token = this.generateToken(user);
    const { passwordHash: _, ...safeUser } = user;
    return {
      token,
      user: safeUser,
    };
  }

  private generateToken(user: User): string {
    const jwtSecret = process.env.JWT_SECRET;
    const jwtExpiresIn = (process.env.JWT_EXPIRES_IN || '1d') as StringValue;
    
    if (!jwtSecret) {
      throw new Error('Missing JWT_SECRET configuration');
    }

    return jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.fullName,
        managedHubId: user.managedHubId ?? null,
      },
      jwtSecret,
      { 
        algorithm: 'HS256', 
        expiresIn: jwtExpiresIn 
      }
    );
  }
}
