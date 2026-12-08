import { Router, type NextFunction, type Request, type Response } from 'express';
import { Role } from '@e-mobile-hub/shared/domain/enum';
import { SystemErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import { verifyToken, requireRole } from '../../core/auth/auth.middleware.js';
import { BadRequestError, ForbiddenError } from '../../core/errors/app.error.js';
import { eventBus } from '../../core/events/EventBus.js';
import {
  ALLOWED_CLOCK_SPEEDS,
  MAX_CLOCK_SPEED,
  systemClock,
  validateClockSpeed,
} from '../../core/time/system-clock.js';
import { shareClockState } from '../../core/time/clock-sync.js';

/**
 * Changing the clock is a debug/test feature: disabled in production unless
 * ALLOW_CLOCK_CONTROL=true is set explicitly.
 */
function requireClockControlEnabled(_req: Request, _res: Response, next: NextFunction): void {
  const enabled =
    process.env.NODE_ENV !== 'production' || process.env.ALLOW_CLOCK_CONTROL === 'true';
  if (!enabled) {
    next(new ForbiddenError('Simulation clock control is disabled in production.', SystemErrorCode.FORBIDDEN));
    return;
  }
  next();
}

export function createClockRoutes(): Router {
  const router = Router();

  /**
   * GET /api/v1/system/clock
   * Returns current business clock state (speed, anchor, simulated nowMs/nowIso).
   */
  router.get('/', (_req: Request, res: Response) => {
    res.status(200).json({
      success: true,
      status: 'success',
      data: {
        ...systemClock.getState(),
        presets: [...ALLOWED_CLOCK_SPEEDS],
        maxSpeed: MAX_CLOCK_SPEED,
      },
    });
  });

  /**
   * PATCH /api/v1/system/clock
   * Body: { speed: number } (e.g. 1, 2, 4, 8, 16)
   * Smoothly changes simulation speed without backward time jumps.
   */
  router.patch(
    '/',
    requireClockControlEnabled,
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR]),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawSpeed = req.body?.speed;
        let speed: number;
        try {
          speed = validateClockSpeed(rawSpeed);
        } catch (err) {
          throw new BadRequestError(
            err instanceof Error
              ? err.message
              : `Invalid speed. Must be between 1 and ${MAX_CLOCK_SPEED}.`,
            SystemErrorCode.INVALID_CLOCK_SPEED
          );
        }

        const state = systemClock.setSpeed(speed);
        eventBus?.emit?.(SOCKET_EVENTS.CLOCK_UPDATED, { payload: state });
        shareClockState(state);

        res.status(200).json({
          success: true,
          status: 'success',
          message: `System clock speed set to ${speed}x`,
          data: {
            ...state,
            presets: [...ALLOWED_CLOCK_SPEEDS],
            maxSpeed: MAX_CLOCK_SPEED,
          },
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /**
   * POST /api/v1/system/clock/advance
   * Body: { seconds?: number, minutes?: number }
   * Fast-forwards simulated time by an offset for quick testing.
   */
  router.post(
    '/advance',
    requireClockControlEnabled,
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR]),
    (req: Request, res: Response, next: NextFunction) => {
      try {
        const seconds = Number(req.body?.seconds ?? 0);
        const minutes = Number(req.body?.minutes ?? 0);
        const deltaMs = seconds * 1000 + minutes * 60_000;
        if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
          throw new BadRequestError(
            'Provide a positive seconds or minutes offset to advance the clock.',
            SystemErrorCode.INVALID_CLOCK_OFFSET
          );
        }

        const state = systemClock.advanceBy(deltaMs);
        eventBus?.emit?.(SOCKET_EVENTS.CLOCK_UPDATED, { payload: state });
        shareClockState(state);

        res.status(200).json({
          success: true,
          status: 'success',
          message: `System clock advanced by ${Math.round(deltaMs / 1000)}s`,
          data: {
            ...state,
            presets: [...ALLOWED_CLOCK_SPEEDS],
            maxSpeed: MAX_CLOCK_SPEED,
          },
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /**
   * POST /api/v1/system/clock/reset
   * Resets business clock back to real-world wall time at 1x speed.
   */
  router.post(
    '/reset',
    requireClockControlEnabled,
    verifyToken,
    requireRole([Role.SYSTEM_OPERATOR]),
    (_req: Request, res: Response) => {
      const state = systemClock.reset();
      eventBus?.emit?.(SOCKET_EVENTS.CLOCK_UPDATED, { payload: state });
      shareClockState(state);

      res.status(200).json({
        success: true,
        status: 'success',
        message: 'System clock reset to real-time 1x',
        data: {
          ...state,
          presets: [...ALLOWED_CLOCK_SPEEDS],
          maxSpeed: MAX_CLOCK_SPEED,
        },
      });
    }
  );

  return router;
}

export const clockRoutes = createClockRoutes();
export default clockRoutes;
