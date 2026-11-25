import { Request, Response, NextFunction } from 'express';
import { AppError } from './app.error.js';
import { SystemErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { analyticsService } from '../../modules/analytics/analytics.service.js';
import { ReservationType, VehicleCategory } from '../../generated/prisma/index.js';

function captureFailedBookingAttempt(req: Request, statusCode: number, reasonCode: string): void {
  if (req.method !== 'POST') return;
  const path = req.originalUrl || req.url || '';
  const isRide = path.includes('/vehicles/reservations') || path.includes('/vehicles/pickup');
  const isParking = path.includes('/parking/reservations');
  const isCharging = path.includes('/charging/reservations');
  if (!isRide && !isParking && !isCharging) return;

  const isResourceRejection = statusCode === 409 || statusCode === 422;
  const isTechError = statusCode >= 500;
  if (!isResourceRejection && !isTechError) return;

  const body = (req.body ?? {}) as Record<string, unknown>;
  const hubId = String(body.hubId || body.pickupHubId || req.query?.hubId || 'hub-1');
  const destinationHubId = body.destinationHubId ? String(body.destinationHubId) : null;
  const rawCat = String(body.vehicleCategory || 'E_BIKE');
  const vehicleCategory = (['E_BIKE', 'E_MOPED', 'E_MOTORCYCLE'].includes(rawCat)
    ? rawCat
    : 'E_BIKE') as VehicleCategory;
  const serviceType = isParking
    ? ReservationType.PRIVATE_PARKING
    : isCharging
      ? ReservationType.PRIVATE_CHARGING
      : ReservationType.SHARED_VEHICLE;

  void analyticsService
    .recordAttempt({
      hubId,
      destinationHubId,
      serviceType,
      vehicleCategory,
      outcome: isTechError ? 'TECHNICAL_ERROR' : 'REJECTED_RESOURCE',
      reasonCode,
      isSynthetic: false,
    })
    .catch(() => {});
}

export const errorMiddleware = (
  error: Error,
  req: Request,
  res: Response,
  _next: NextFunction
) => {
  if (error instanceof AppError) {
    captureFailedBookingAttempt(req, error.statusCode, String(error.errorCode));
    res.status(error.statusCode).json({
      success: false,
      code: error.errorCode,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    });
    return;
  }

  captureFailedBookingAttempt(req, 500, String(SystemErrorCode.INTERNAL_SERVER_ERROR));
  console.error('SYSTEM ERROR:', error);
  res.status(500).json({
    success: false,
    code: SystemErrorCode.INTERNAL_SERVER_ERROR,
    message: 'Something went wrong on the server',
  });
};
