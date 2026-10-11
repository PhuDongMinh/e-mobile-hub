import { 
  Role, 
  UserStatus, 
  HubStatus, 
  VehicleCategory, 
  VehicleStatus, 
  ReservationStatus,
  ParkingSpaceStatus,
  ChargingPointStatus,
  IncidentSeverity,
  IncidentStatus,
  IncidentTargetType,
  SpaceAllocationType
} from '@e-mobile-hub/shared/domain/enum';
import { User } from '../modules/users/user.model';
import { Hub } from '../modules/hubs/hub.model';
import { Vehicle } from '../modules/vehicles/vehicle.model';
import { VehicleReservation } from '../modules/bookings/reservations/reservation.model';
import { ParkingSpace } from '../modules/parking/parking.model';
import { ChargingPoint } from '../modules/charging/charging.model';
import { Incident } from '../modules/incidents/incident.model';

export const demoUsers: User[] = [
  { id: 'user-student-1', fullName: 'Student Demo', role: Role.STUDENT, email: 'student@hcmut.edu.vn', passwordHash: '$2b$10$KkD7n5EfnmTC/1udUn6xwONRuK9OPAfQzJ0tX6/y90xPo0q7E72ku', status: UserStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'user-system-operator-1', fullName: 'System Operator Demo', role: Role.SYSTEM_OPERATOR, email: 'sys@demo.com', passwordHash: '$2b$10$V1IkMSkQDoVfvsvK2QB8beBS7wiz2GGeMA74mfKwCObq1iJXV7Iyu', status: UserStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'user-hub-operator-1', fullName: 'Hub Operator Demo', role: Role.HUB_OPERATOR, email: 'hub@demo.com', passwordHash: '$2b$10$cH0tz7rWpjTcc63vM4Uho.ficaONL/7QleTmhdLFTZnWEaoyKdDaG', managedHubId: 'hub-1', status: UserStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'user-maintenance-1', fullName: 'Maintenance Demo', role: Role.MAINTENANCE_STAFF, email: 'maint@demo.com', passwordHash: '$2b$10$ocj75nqBi1wzpM1m.PTEvOynNjRSH7VGgDdB9aervK2ZqrBlJnKcm', status: UserStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
];

export const demoHubs: Hub[] = [
  { id: 'hub-1', name: 'Central Hub', latitude: 10.772, longitude: 106.658, address: 'District 10', totalParkingCapacity: 24, status: HubStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'hub-2', name: 'Harbor Hub', latitude: 10.775, longitude: 106.660, address: 'District 2', totalParkingCapacity: 18, status: HubStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'hub-3', name: 'Campus Hub', latitude: 10.770, longitude: 106.655, address: 'Dormitory', totalParkingCapacity: 20, status: HubStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
];

export const demoVehicles: Vehicle[] = [
  { id: 'vehicle-1', vehicleTypeId: 'type-1', code: 'QR-001', status: VehicleStatus.AVAILABLE, currentHubId: 'hub-1', currentBatterySoc: 92, totalDistanceKm: 120, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-2', vehicleTypeId: 'type-2', code: 'QR-002', status: VehicleStatus.RESERVED, currentHubId: 'hub-1', currentBatterySoc: 77, totalDistanceKm: 340, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-3', vehicleTypeId: 'type-3', code: 'QR-003', status: VehicleStatus.CHARGING, currentHubId: 'hub-2', currentBatterySoc: 41, totalDistanceKm: 50, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-4', vehicleTypeId: 'type-1', code: 'QR-004', status: VehicleStatus.MAINTENANCE, currentHubId: 'hub-3', currentBatterySoc: 58, totalDistanceKm: 210, createdAt: new Date(), updatedAt: new Date() },
];

export const demoVehicleReservations: VehicleReservation[] = [
  { id: 'reservation-1', userId: 'user-student-1', vehicleId: 'vehicle-2', pickupHubId: 'hub-1', destinationHubId: 'hub-2', status: ReservationStatus.CHECKED_IN, startTime: new Date(), endTime: new Date(), createdAt: new Date(), updatedAt: new Date() },
];

export const demoParking: ParkingSpace[] = [
  { id: 'parking-1', hubId: 'hub-1', slotNumber: 'A-01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.SHARED_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: new Date(), updatedAt: new Date() },
];

export const demoCharging: ChargingPoint[] = [
  { id: 'charging-1', hubId: 'hub-1', code: 'CP-01', maxPowerKw: 50, status: ChargingPointStatus.OPERATIONAL, createdAt: new Date(), updatedAt: new Date() },
];

export const demoIncidents: Incident[] = [
  { id: 'incident-1', code: 'INC-001', title: 'Charging station fault', description: 'Fault', hubId: 'hub-2', reporterId: 'user-student-1', targetType: IncidentTargetType.CHARGING_POINT, status: IncidentStatus.REPORTED, severity: IncidentSeverity.MEDIUM, reportedAt: new Date(), createdAt: new Date(), updatedAt: new Date() },
];

export const mockSeed = {
  users: demoUsers,
  hubs: demoHubs,
  vehicles: demoVehicles,
  vehicleReservations: demoVehicleReservations,
  parkingSpaces: demoParking,
  chargingPoints: demoCharging,
  incidents: demoIncidents,
};

export default mockSeed;
