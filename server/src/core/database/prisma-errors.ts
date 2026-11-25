import { Prisma } from '../../generated/prisma/index.js';

/**
 * Checks whether a Prisma error indicates the target record was not found (`P2025`),
 * allowing update/delete queries to skip redundant pre-update `findUnique` round-trips.
 */
export function isPrismaRecordNotFound(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}

/**
 * Checks whether a Prisma error indicates a unique constraint violation (`P2002`).
 */
export function isPrismaUniqueConstraint(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
