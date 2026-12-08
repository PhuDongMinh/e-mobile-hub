import { Request, Response, NextFunction } from 'express';

const WORKER_ID = process.env.WORKER_ID || 'backend';
/** Tắt màu khi đặt NO_COLOR (vd. ghi log ra file). */
const USE_COLOR = !process.env.NO_COLOR;

const paint = (code: number, text: string) => (USE_COLOR ? `\x1b[${code}m${text}\x1b[0m` : text);

function statusColor(status: number): number {
  if (status >= 500) return 31;
  if (status >= 400) return 33;
  if (status >= 300) return 36;
  return 32;
}

/**
 * Bật bằng LOG_REQUESTS=true: in mỗi request một dòng khi trả lời xong, vd.
 * `[backend-2] GET /api/v1/trips/active 200 4.1ms`.
 * Mặc định tắt để không ảnh hưởng khi chạy bình thường hoặc đo hiệu năng.
 */
export function requestLoggerMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const path = req.originalUrl.split('?')[0];
    console.log(
      `${paint(90, `[${WORKER_ID}]`)} ${req.method.padEnd(6)} ${path} ${paint(statusColor(res.statusCode), String(res.statusCode))} ${ms.toFixed(1)}ms`
    );
  });
  next();
}

export const requestLoggingEnabled = process.env.LOG_REQUESTS === 'true';
