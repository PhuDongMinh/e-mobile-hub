import { ErrorCode } from '@e-mobile-hub/shared/domain/error-codes';

export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly errorCode: ErrorCode,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = this.constructor.name;
    // Thu thập Stack Trace để debug khi phát triển (chỉ lưu ở phía BE)
    Error.captureStackTrace?.(this, this.constructor);
  }
}

// Error 400
export class BadRequestError extends AppError {
  constructor(message: string, errorCode: ErrorCode, details?: unknown) {
    super(message, 400, errorCode, details);
  }
}

// Error 401
export class UnauthorizedError extends AppError {
  constructor(message: string, errorCode: ErrorCode, details?: unknown) {
    super(message, 401, errorCode, details);
  }
}

// Error 403
export class ForbiddenError extends AppError {
  constructor(message: string, errorCode: ErrorCode, details?: unknown) {
    super(message, 403, errorCode, details);
  }
}

// Error 404
export class NotFoundError extends AppError {
  constructor(message: string, errorCode: ErrorCode, details?: unknown) {
    super(message, 404, errorCode, details);
  }
}

// Error 409
export class ConflictError extends AppError {
  constructor(message: string, errorCode: ErrorCode, details?: unknown) {
    super(message, 409, errorCode, details);
  }
}

// Error 422
export class UnprocessableError extends AppError {
  constructor(message: string, errorCode: ErrorCode, details?: unknown) {
    super(message, 422, errorCode, details);
  }
}

// Error 503
export class ServiceUnavailableError extends AppError {
  constructor(message: string, errorCode: ErrorCode, details?: unknown) {
    super(message, 503, errorCode, details);
  }
}
