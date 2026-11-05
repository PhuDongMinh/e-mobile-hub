import { Request, Response, NextFunction } from 'express';
import { AppError } from './app.error.js';
import { SystemErrorCode } from '@e-mobile-hub/shared/domain/error-codes';

export const errorMiddleware = (
  error: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
) => {
  if (error instanceof AppError) {
    res.status(error.statusCode).json({
      success: false,
      code: error.errorCode,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
      error: {
        code: error.errorCode,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
    });
    return;
  }

  console.error('SYSTEM ERROR:', error);
  res.status(500).json({
    success: false,
    code: SystemErrorCode.INTERNAL_SERVER_ERROR,
    message: 'Something went wrong on the server',
    error: {
      code: SystemErrorCode.INTERNAL_SERVER_ERROR,
      message: 'Something went wrong on the server',
    },
  });
};
