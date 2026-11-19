import { Prisma, User as PrismaUser } from '../../../generated/prisma/index.js';
import { Role, UserStatus } from '@e-mobile-hub/shared/domain/enum';
import { AuthErrorCode, HubErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import prisma from '../../../core/database/prisma.js';
import { ConflictError, NotFoundError } from '../../../core/errors/app.error.js';
import { User } from '../user.model.js';
import { IUserRepository } from './user.repo.js';

function toUserModel(row: PrismaUser): User {
  return {
    id: row.id,
    email: row.email,
    phoneNumber: row.phoneNumber ?? null,
    passwordHash: row.passwordHash,
    fullName: row.fullName,
    studentId: row.studentId ?? null,
    role: row.role as Role,
    managedHubId: row.managedHubId ?? null,
    status: row.status as UserStatus,
    blockedUntil: row.blockedUntil ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapPrismaUserError(error: unknown, managedHubId?: string | null): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      const metaText = JSON.stringify(error.meta ?? '').toLowerCase();
      if (metaText.includes('student_id') || metaText.includes('studentid')) {
        throw new ConflictError(
          'An account with this studentId already exists',
          AuthErrorCode.STUDENT_ID_ALREADY_EXISTS
        );
      }
      throw new ConflictError(
        'An account with this email already exists',
        AuthErrorCode.EMAIL_ALREADY_EXISTS
      );
    }

    if (error.code === 'P2003') {
      throw new NotFoundError(
        `Managed hub '${managedHubId ?? ''}' not found`,
        HubErrorCode.HUB_NOT_FOUND
      );
    }
  }
  throw error;
}

/**
 * Prisma/PostgreSQL implementation of IUserRepository supporting Auth & Users flows.
 */
export class UserPrismaRepository implements IUserRepository {
  async findAll(): Promise<User[]> {
    const rows = await prisma.user.findMany({
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toUserModel);
  }

  async findById(id: string): Promise<User | null> {
    const row = await prisma.user.findUnique({ where: { id } });
    return row ? toUserModel(row) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const row = await prisma.user.findUnique({
      where: { email: email.trim() },
    });
    return row ? toUserModel(row) : null;
  }

  async findByRole(role: Role): Promise<User[]> {
    const rows = await prisma.user.findMany({
      where: { role },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toUserModel);
  }

  async create(data: Partial<User>): Promise<User> {
    try {
      const created = await prisma.user.create({
        data: {
          ...(data.id ? { id: data.id } : {}),
          email: data.email!,
          phoneNumber: data.phoneNumber ?? null,
          passwordHash: data.passwordHash!,
          fullName: data.fullName!,
          studentId: data.studentId ?? null,
          role: data.role ?? Role.STUDENT,
          managedHubId: data.managedHubId ?? null,
          status: data.status ?? UserStatus.ACTIVE,
          blockedUntil: data.blockedUntil ?? null,
        },
      });
      return toUserModel(created);
    } catch (error) {
      mapPrismaUserError(error, data.managedHubId);
    }
  }

  async update(id: string, data: Partial<User>): Promise<User | null> {
    try {
      const updated = await prisma.user.update({
        where: { id },
        data: {
          ...(data.email !== undefined ? { email: data.email } : {}),
          ...(data.phoneNumber !== undefined ? { phoneNumber: data.phoneNumber } : {}),
          ...(data.passwordHash !== undefined ? { passwordHash: data.passwordHash } : {}),
          ...(data.fullName !== undefined ? { fullName: data.fullName } : {}),
          ...(data.studentId !== undefined ? { studentId: data.studentId } : {}),
          ...(data.role !== undefined ? { role: data.role } : {}),
          ...(data.managedHubId !== undefined ? { managedHubId: data.managedHubId } : {}),
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.blockedUntil !== undefined ? { blockedUntil: data.blockedUntil } : {}),
        },
      });
      return toUserModel(updated);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        return null;
      }
      mapPrismaUserError(error, data.managedHubId);
    }
  }

  async delete(id: string): Promise<boolean> {
    try {
      await prisma.user.delete({ where: { id } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        return false;
      }
      throw error;
    }
  }
}
