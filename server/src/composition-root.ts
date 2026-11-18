import { ChargingPolicyController } from './modules/charging/charging-policy.controller.js';
import { ChargingPolicyService } from './modules/charging/charging-policy.service.js';
import { ChargingController } from './modules/charging/charging.controller.js';
import { createChargingRoutes } from './modules/charging/charging.routes.js';
import { ChargingService } from './modules/charging/charging.service.js';
import { ChargingWorker } from './modules/charging/charging.worker.js';
import { ChargingPolicyPrismaRepository } from './modules/charging/repository/charging-policy.prisma.repo.js';
import { ChargingPrismaRepository } from './modules/charging/repository/charging.prisma.repo.js';
import { ParkingController } from './modules/parking/parking.controller.js';
import { createParkingRoutes } from './modules/parking/parking.routes.js';
import { ParkingService } from './modules/parking/parking.service.js';
import { ParkingSweeperWorker } from './modules/parking/parking.worker.js';
import { ParkingPrismaRepository } from './modules/parking/repository/parking.prisma.repo.js';

/**
 * Centralized Pure DI Composition Root.
 * All concrete repository implementations and cross-module dependencies are wired here
 * so services remain strictly decoupled (importing repository interfaces via `import type` only).
 */

// 1. Repositories (PostgreSQL / Prisma)
const parkingRepository = new ParkingPrismaRepository();
const chargingRepository = new ChargingPrismaRepository();
const chargingPolicyRepository = new ChargingPolicyPrismaRepository();

// 2. Domain Services
export const parkingService = new ParkingService(parkingRepository, chargingRepository);
export const chargingService = new ChargingService(
  chargingRepository,
  parkingRepository,
  chargingPolicyRepository
);
export const chargingPolicyService = new ChargingPolicyService(chargingPolicyRepository);

// 3. Controllers
export const parkingController = new ParkingController(parkingService);
export const chargingController = new ChargingController(chargingService);
export const chargingPolicyController = new ChargingPolicyController(chargingPolicyService);

// 4. Background Workers
export const parkingSweeperWorker = new ParkingSweeperWorker(parkingService);
export const chargingWorker = new ChargingWorker(chargingService);

// 5. Express Routers
export const parkingRoutes = createParkingRoutes(parkingController);
export const chargingRoutes = createChargingRoutes(
  chargingPolicyController,
  chargingController
);
