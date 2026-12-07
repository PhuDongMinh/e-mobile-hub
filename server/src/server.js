import 'dotenv/config';
import { createApp } from './app.js';
import { chargingWorker, parkingSweeperWorker } from './composition-root.js';
import prisma from './core/database/prisma.js';
import { closeRedis, connectRedis } from './core/redis/redis.js';
import { config } from './core/configs/config.js';

// Thiếu Redis thì các backend không đồng bộ được với nhau, nên dừng hẳn thay vì chạy lệch
try {
  await connectRedis();
  console.log(`[redis] connected to ${config.redis.url}`);
} catch (err) {
  console.error(`[redis] cannot connect to ${config.redis.url}: ${err instanceof Error ? err.message : err}`);
  await closeRedis();
  process.exit(1);
}

const { app, httpServer, io } = createApp();

const PORT = Number(process.env.PORT || 4000);

// Cắt request treo quá lâu để không giữ worker và kết nối DB khi hệ thống quá tải
httpServer.requestTimeout = Number(process.env.HTTP_REQUEST_TIMEOUT_MS || 30_000);
httpServer.headersTimeout = Math.max(httpServer.requestTimeout + 5_000, 35_000);
httpServer.keepAliveTimeout = Number(process.env.HTTP_KEEP_ALIVE_TIMEOUT_MS || 5_000);

httpServer.listen(PORT, () => {
  console.log(`E-Mobile Hub server listening on http://localhost:${PORT}`);
  if (process.env.ENABLE_WORKERS !== 'false') {
    parkingSweeperWorker.start();
    chargingWorker.start();
    console.log('[Workers] ParkingSweeperWorker and ChargingWorker started.');
  }
});

const SHUTDOWN_CLOSE_TIMEOUT_MS = 8_000;

let isShuttingDown = false;
async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  const who = process.env.WORKER_ID ? `[${process.env.WORKER_ID}]` : '[Server]';
  console.log(`${who} Received ${signal}. Stopping workers and closing server...`);
  parkingSweeperWorker.stop();
  chargingWorker.stop();

  // io.close() ngắt socket và đóng httpServer; request đang chạy được hoàn tất trong thời hạn, sau đó bị cắt
  const closed = new Promise((resolve) => io.close(() => resolve()));
  httpServer.closeIdleConnections();
  const forceClose = setTimeout(() => httpServer.closeAllConnections(), SHUTDOWN_CLOSE_TIMEOUT_MS);
  await closed;
  clearTimeout(forceClose);

  await closeRedis();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

export { app };
