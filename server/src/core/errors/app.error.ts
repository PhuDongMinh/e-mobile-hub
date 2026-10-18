import { ErrorCode } from '@e-mobile-hub/shared/domain/error-codes';

export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly errorCode: ErrorCode
  ) {
    super(message);
    this.name = this.constructor.name;
    // Thu thập Stack Trace để debug khi phát triển (chỉ lưu ở phía BE)
    Error.captureStackTrace?.(this, this.constructor);
  }
}

// Error 400
export class BadRequestError extends AppError {
  constructor(message: string, errorCode: ErrorCode) {
    super(message, 400, errorCode);
  }
}

// Error 401
export class UnauthorizedError extends AppError {
  constructor(message: string, errorCode: ErrorCode) {
    super(message, 401, errorCode);
  }
}

// Error 403
export class ForbiddenError extends AppError {
  constructor(message: string, errorCode: ErrorCode) {
    super(message, 403, errorCode);
  }
}

// Error 404
export class NotFoundError extends AppError {
  constructor(message: string, errorCode: ErrorCode) {
    super(message, 404, errorCode);
  }
}

// Error 409
export class ConflictError extends AppError {
  constructor(message: string, errorCode: ErrorCode) {
    super(message, 409, errorCode);
  }
}

// Error 503
export class ServiceUnavailableError extends AppError {
  constructor(message: string, errorCode: ErrorCode) {
    super(message, 503, errorCode);
  }
}