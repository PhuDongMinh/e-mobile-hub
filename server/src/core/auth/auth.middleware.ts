import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { UnauthorizedError, ForbiddenError } from '../errors/app.error.js';
import { AuthErrorCode, SystemErrorCode } from '@e-mobile-hub/shared/domain/error-codes';

export interface AuthUserPayload {
  id: string;
  email: string;
  role: Role;
  fullName: string;
  managedHubId?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
    }
  }
}

export function verifyToken(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(
      new UnauthorizedError(
        'Access token is missing or invalid format (Bearer token required)',
        AuthErrorCode.INVALID_TOKEN
      )
    );
  }

  const token = authHeader.split(' ')[1];
  if (!token) {
    return next(
      new UnauthorizedError(
        'Access token is missing',
        AuthErrorCode.INVALID_TOKEN
      )
    );
  }

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error('Missing JWT_SECRET configuration');
  }

  try {
    const decoded = jwt.verify(token, jwtSecret) as unknown as AuthUserPayload;
    req.user = decoded;
    next();
  } catch (error) {
    return next(
      new UnauthorizedError(
        'Invalid or expired token',
        AuthErrorCode.INVALID_TOKEN
      )
    );
  }
}

export function requireRole(allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const userRole = req.user?.role;

    if (!userRole || !allowedRoles.includes(userRole)) {
      return next(
        new ForbiddenError(
          'Forbidden: insufficient role permissions',
          SystemErrorCode.FORBIDDEN
        )
      );
    }

    next();
  };
}
