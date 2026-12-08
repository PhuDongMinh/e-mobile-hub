import { PrismaClient } from '../../generated/prisma/index.js';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { config } from '../configs/config.js';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Mỗi backend có pool riêng, nên tổng kết nối = pool × số backend (BACKEND_COUNT).
 * Mặc định chia ngân sách DB_TOTAL_CONNECTIONS (60, chừa chỗ dưới max_connections=100 của Postgres)
 * cho các backend; đặt DB_POOL_MAX để ghi đè.
 */
function resolvePoolMax(): number {
  const workers = Math.max(1, Number(process.env.BACKEND_COUNT || 1));
  const budget = Math.max(1, Number(process.env.DB_TOTAL_CONNECTIONS || 60));
  const explicit = Number(process.env.DB_POOL_MAX);
  if (explicit > 0) {
    if (explicit * workers > budget) {
      console.warn(
        `[DB] DB_POOL_MAX=${explicit} × ${workers} backends = ${explicit * workers} connections, above DB_TOTAL_CONNECTIONS=${budget}`
      );
    }
    return explicit;
  }
  return Math.max(2, Math.min(20, Math.floor(budget / workers)));
}

const pool = new pg.Pool({
  connectionString: config.database.url,
  max: resolvePoolMax(),
  idleTimeoutMillis: Number(process.env.DB_IDLE_TIMEOUT_MS || 30000),
  connectionTimeoutMillis: Number(process.env.DB_CONN_TIMEOUT_MS || 5000),
  // Postgres tự hủy query chạy quá lâu, tránh giữ kết nối khi DB nghẽn
  statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS || 10_000),
});
const adapter = new PrismaPg(pool);

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export default prisma;
