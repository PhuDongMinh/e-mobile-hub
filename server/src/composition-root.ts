import { AuthController } from './modules/auth/auth.controller.js';
import { createAuthRoutes } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import { TripsController } from './modules/bookings/trips/trips.controller.js';
import { createTripsRoutes } from './modules/bookings/trips/trips.routes.js';
import { TripPrismaRepository } from './modules/bookings/trips/repository/trips.prisma.repo.js';
import { TripsService } from './modules/bookings/trips/trips.service.js';
import { ChargingPolicyController } from './modules/charging/charging-policy.controller.js';
import { ChargingPolicyService } from './modules/charging/charging-policy.service.js';
import { ChargingController } from './modules/charging/charging.controller.js';
import { createChargingRoutes } from './modules/charging/charging.routes.js';
import { ChargingService } from './modules/charging/charging.service.js';
import { ChargingWorker } from './modules/charging/charging.worker.js';
import { ChargingPolicyPrismaRepository } from './modules/charging/repository/charging-policy.prisma.repo.js';
import { ChargingPrismaRepository } from './modules/charging/repository/charging.prisma.repo.js';
import { HubsController } from './modules/hubs/hubs.controller.js';
import { createHubsRoutes } from './modules/hubs/hubs.routes.js';
import { HubsService } from './modules/hubs/hubs.service.js';
import { HubPrismaRepository } from './modules/hubs/repository/hubs.prisma.repo.js';
import { IncidentController } from './modules/incidents/incident.controller.js';
import { createIncidentRoutes } from './modules/incidents/incident.routes.js';
import { IncidentService } from './modules/incidents/incident.service.js';
import { IncidentPrismaRepository } from './modules/incidents/repository/incident.prisma.repo.js';
import { ParkingController } from './modules/parking/parking.controller.js';
import { createParkingRoutes } from './modules/parking/parking.routes.js';
import { ParkingService } from './modules/parking/parking.service.js';
import { ParkingSweeperWorker } from './modules/parking/parking.worker.js';
import { ParkingPrismaRepository } from './modules/parking/repository/parking.prisma.repo.js';
import { UserPrismaRepository } from './modules/users/repository/user.prisma.repo.js';
import { UserController } from './modules/users/user.controller.js';
import { createUserRoutes } from './modules/users/user.routes.js';
import { UserService } from './modules/users/user.service.js';
import { VehiclePrismaRepository } from './modules/vehicles/repository/vehicle.prisma.repo.js';
import { VehicleController } from './modules/vehicles/vehicle.controller.js';
import { createVehicleRoutes } from './modules/vehicles/vehicle.routes.js';
import { VehicleService } from './modules/vehicles/vehicle.service.js';
// ADDED: Import PostgreSQL dashboard & dispatch repositories, services, controllers, and routes
import { DashboardController } from './modules/dashboard/dashboard.controller.js';
import { DashboardPrismaRepository } from './modules/dashboard/dashboard.repository.js';
import { createDashboardRoutes } from './modules/dashboard/dashboard.routes.js';
import { DashboardService } from './modules/dashboard/dashboard.service.js';
import { DispatchController } from './modules/dispatch/dispatch.controller.js';
import { createDispatchRoutes } from './modules/dispatch/dispatch.routes.js';
import { DispatchService } from './modules/dispatch/dispatch.service.js';
import { DispatchPrismaRepository } from './modules/dispatch/repository/dispatch.prisma.repo.js';
// ADDED: Import MaintenancePrismaRepository, MaintenanceService, MaintenanceController, and createMaintenanceRoutes
import { eventBus } from './core/events/EventBus.js';
import { MaintenanceController } from './modules/maintenance/maintenance.controller.js';
import { createMaintenanceRoutes } from './modules/maintenance/maintenance.routes.js';
import { MaintenanceService } from './modules/maintenance/maintenance.service.js';
import { MaintenancePrismaRepository } from './modules/maintenance/repository/maintenance.prisma.repo.js';

/**
 * Centralized Pure DI Composition Root.
 * All concrete repository implementations and cross-module dependencies are wired here
 * so services remain strictly decoupled (importing repository interfaces via `import type` only).
 */

// 1. Repositories (PostgreSQL / Prisma)
const userRepository = new UserPrismaRepository();
const hubRepository = new HubPrismaRepository();
const vehicleRepository = new VehiclePrismaRepository();
const parkingRepository = new ParkingPrismaRepository();
const chargingRepository = new ChargingPrismaRepository();
const chargingPolicyRepository = new ChargingPolicyPrismaRepository();
const tripRepository = new TripPrismaRepository();
const incidentRepository = new IncidentPrismaRepository();
// ADDED: Instantiate PostgreSQL dashboard, dispatch & maintenance repositories
const dashboardRepository = new DashboardPrismaRepository();
const dispatchRepository = new DispatchPrismaRepository();
const maintenanceRepository = new MaintenancePrismaRepository();

// 2. Domain Services
export const authService = new AuthService(userRepository);
export const userService = new UserService(userRepository);
export const hubsService = new HubsService(hubRepository, chargingPolicyRepository);
export const incidentService = new IncidentService(incidentRepository);
export const parkingService = new ParkingService(
  parkingRepository,
  chargingRepository,
  chargingPolicyRepository
);
export const chargingService = new ChargingService(
  chargingRepository,
  parkingRepository,
  chargingPolicyRepository
);
export const chargingPolicyService = new ChargingPolicyService(chargingPolicyRepository);

// Live power rebalance whenever SmartChargingPolicy ranks, schedules or active states change (EC-01)
eventBus.on('charging.policyChanged', (payload: { hubId?: string | null } | undefined) => {
  chargingService.rebalanceActiveHubsOnPolicyChange(payload?.hubId ?? null).catch((err) => {
    console.error('[ChargingService] Failed to rebalance active hubs on policy change:', err);
  });
});
export const vehicleService = new VehicleService(vehicleRepository, chargingService);
export const tripsService = new TripsService(tripRepository, chargingService);
// ADDED: Instantiate dashboardService, dispatchService & maintenanceService with Prisma repositories
export const dashboardService = new DashboardService(dashboardRepository);
export const dispatchService = new DispatchService(dispatchRepository);
export const maintenanceService = new MaintenanceService(maintenanceRepository);

// 3. Controllers
export const authController = new AuthController(authService);
export const userController = new UserController(userService);
export const hubsController = new HubsController(hubsService);
export const vehicleController = new VehicleController(vehicleService);
export const tripsController = new TripsController(tripsService);
export const parkingController = new ParkingController(parkingService);
export const chargingController = new ChargingController(chargingService);
export const chargingPolicyController = new ChargingPolicyController(chargingPolicyService);
export const incidentController = new IncidentController(incidentService);
// ADDED: Instantiate dashboardController, dispatchController & maintenanceController
export const dashboardController = new DashboardController(dashboardService);
export const dispatchController = new DispatchController(dispatchService);
export const maintenanceController = new MaintenanceController(maintenanceService);

// 4. Background Workers
export const parkingSweeperWorker = new ParkingSweeperWorker(parkingService);
export const chargingWorker = new ChargingWorker(chargingService);

// 5. Express Routers
export const authRoutes = createAuthRoutes(authController);
export const userRoutes = createUserRoutes(userController);
export const hubsRoutes = createHubsRoutes(hubsController);
export const vehicleRoutes = createVehicleRoutes(vehicleController);
export const tripsRoutes = createTripsRoutes(tripsController);
export const parkingRoutes = createParkingRoutes(parkingController);
export const chargingRoutes = createChargingRoutes(
  chargingPolicyController,
  chargingController
);
export const incidentRoutes = createIncidentRoutes(incidentController);
// ADDED: Export PostgreSQL-wired dashboardRoutes, dispatchRoutes & maintenanceRoutes
export const dashboardRoutes = createDashboardRoutes(dashboardController);
export const dispatchRoutes = createDispatchRoutes(dispatchController);
export const maintenanceRoutes = createMaintenanceRoutes(maintenanceController);
