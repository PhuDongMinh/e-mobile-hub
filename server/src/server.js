import 'dotenv/config';
import { createApp } from './app.js';
import { chargingWorker, parkingSweeperWorker } from './composition-root.js';
import prisma from './core/database/prisma.js';

const { app, httpServer } = createApp();

const PORT = Number(process.env.PORT || 4000);

httpServer.listen(PORT, () => {
  console.log(`E-Mobile Hub server listening on http://localhost:${PORT}`);
  if (process.env.ENABLE_WORKERS !== 'false') {
    parkingSweeperWorker.start();
    chargingWorker.start();
    console.log('[Workers] ParkingSweeperWorker and ChargingWorker started.');
  }
});

let isShuttingDown = false;
async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[Server] Received ${signal}. Stopping workers and closing server...`);
  parkingSweeperWorker.stop();
  chargingWorker.stop();
  await new Promise((resolve) => httpServer.close(() => resolve()));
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
