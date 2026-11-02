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
import { Vehicle, VehicleType } from '../modules/vehicles/vehicle.model';
import { VehicleReservation } from '../modules/bookings/reservations/reservation.model';
import { ParkingReservation } from '../modules/parking/parking.model';
import { ChargingReservation } from '../modules/charging/charging.model';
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
  { id: 'hub-1', name: 'Campus Core Hub', latitude: 10.8805, longitude: 106.8054, address: 'ĐH Bách Khoa Cơ sở Dĩ An, Khu đô thị ĐHQG-HCM', totalParkingCapacity: 24, status: HubStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'hub-2', name: 'Dorm B Hub', latitude: 10.8821, longitude: 106.7826, address: 'KTX Khu B ĐHQG, Mạc Đĩnh Chi, Thủ Đức', totalParkingCapacity: 18, status: HubStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'hub-3', name: 'Metro Station Hub', latitude: 10.8663, longitude: 106.8012, address: 'Ga Metro ĐHQG, Xa lộ Hà Nội, Thủ Đức', totalParkingCapacity: 20, status: HubStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
];

export const demoVehicleTypes: VehicleType[] = [
  { id: 'type-1', name: 'Trekk E-Bike Gen2', category: VehicleCategory.E_BIKE, batteryCapacityKwh: 0.5, maxRangeKm: 50, compatibleConnectorType: 'AC_STANDARD_PLUG' as any, maxChargingPowerKw: 0.5, createdAt: new Date(), updatedAt: new Date() },
  { id: 'type-2', name: 'Dat Bike Weaver++', category: VehicleCategory.E_MOTORCYCLE, batteryCapacityKwh: 3.9, maxRangeKm: 120, compatibleConnectorType: 'TYPE_2' as any, maxChargingPowerKw: 3.5, createdAt: new Date(), updatedAt: new Date() },
  { id: 'type-3', name: 'VinFast Evo200 Lite (E-Moped)', category: VehicleCategory.E_MOPED, batteryCapacityKwh: 2.0, maxRangeKm: 80, compatibleConnectorType: 'AC_STANDARD_PLUG' as any, maxChargingPowerKw: 1.5, createdAt: new Date(), updatedAt: new Date() },
];

export const demoVehicles: Vehicle[] = [
  { id: 'vehicle-1', vehicleTypeId: 'type-1', code: 'EB-2041', status: VehicleStatus.AVAILABLE, currentHubId: 'hub-1', currentParkingSpaceId: 'parking-1', currentBatterySoc: 92, totalDistanceKm: 120, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-2', vehicleTypeId: 'type-2', code: 'EM-1022', status: VehicleStatus.RESERVED, currentHubId: 'hub-1', currentParkingSpaceId: 'parking-2', currentBatterySoc: 77, totalDistanceKm: 340, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-3', vehicleTypeId: 'type-3', code: 'ES-1138', status: VehicleStatus.CHARGING, currentHubId: 'hub-2', currentParkingSpaceId: 'parking-6', currentBatterySoc: 41, totalDistanceKm: 50, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-4', vehicleTypeId: 'type-1', code: 'EB-3019', status: VehicleStatus.MAINTENANCE, currentHubId: 'hub-3', currentParkingSpaceId: 'parking-9', currentBatterySoc: 58, totalDistanceKm: 210, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-5', vehicleTypeId: 'type-1', code: 'EB-2045', status: VehicleStatus.AVAILABLE, currentHubId: 'hub-1', currentParkingSpaceId: null, currentBatterySoc: 68, totalDistanceKm: 85, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-6', vehicleTypeId: 'type-2', code: 'EM-1088', status: VehicleStatus.AVAILABLE, currentHubId: 'hub-1', currentParkingSpaceId: null, currentBatterySoc: 84, totalDistanceKm: 190, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-7', vehicleTypeId: 'type-3', code: 'ES-1142', status: VehicleStatus.AVAILABLE, currentHubId: 'hub-1', currentParkingSpaceId: null, currentBatterySoc: 60, totalDistanceKm: 64, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-8', vehicleTypeId: 'type-1', code: 'EB-2099', status: VehicleStatus.AVAILABLE, currentHubId: 'hub-2', currentParkingSpaceId: null, currentBatterySoc: 88, totalDistanceKm: 42, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-9', vehicleTypeId: 'type-2', code: 'EM-1095', status: VehicleStatus.AVAILABLE, currentHubId: 'hub-2', currentParkingSpaceId: null, currentBatterySoc: 73, totalDistanceKm: 150, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-10', vehicleTypeId: 'type-1', code: 'EB-3050', status: VehicleStatus.AVAILABLE, currentHubId: 'hub-3', currentParkingSpaceId: null, currentBatterySoc: 95, totalDistanceKm: 30, createdAt: new Date(), updatedAt: new Date() },
];

export const demoVehicleReservations: VehicleReservation[] = [
  { id: 'reservation-1', userId: 'user-student-1', vehicleId: 'vehicle-2', pickupHubId: 'hub-1', destinationHubId: 'hub-2', status: ReservationStatus.CHECKED_IN, startTime: new Date(), endTime: new Date(), createdAt: new Date(), updatedAt: new Date() },
];

export const demoParking: ParkingSpace[] = [
  // Hub 1 (Standard bays)
  { id: 'parking-1', hubId: 'hub-1', slotNumber: 'P-01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, hasCharging: false, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-2', hubId: 'hub-1', slotNumber: 'P-02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, hasCharging: false, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-3', hubId: 'hub-1', slotNumber: 'P-03', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.SHARED_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, hasCharging: false, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-4', hubId: 'hub-1', slotNumber: 'P-04', status: ParkingSpaceStatus.OCCUPIED, allocationType: SpaceAllocationType.SHARED_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, hasCharging: false, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-5', hubId: 'hub-1', slotNumber: 'P-05', status: ParkingSpaceStatus.OCCUPIED, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, hasCharging: false, createdAt: new Date(), updatedAt: new Date() },
  // Hub 1 (EV bays with chargers CP-01, CP-02)
  { id: 'parking-cp-1', hubId: 'hub-1', slotNumber: 'P-E01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, hasCharging: true, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-cp-2', hubId: 'hub-1', slotNumber: 'P-E02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, hasCharging: true, createdAt: new Date(), updatedAt: new Date() },
  // Hub 2 (Standard bays)
  { id: 'parking-6', hubId: 'hub-2', slotNumber: 'P-B01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, hasCharging: false, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-7', hubId: 'hub-2', slotNumber: 'P-B02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, hasCharging: false, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-8', hubId: 'hub-2', slotNumber: 'P-B03', status: ParkingSpaceStatus.OCCUPIED, allocationType: SpaceAllocationType.SHARED_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, hasCharging: false, createdAt: new Date(), updatedAt: new Date() },
  // Hub 2 (EV bays with chargers CP-B01, CP-B02)
  { id: 'parking-cp-3', hubId: 'hub-2', slotNumber: 'P-BE01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, hasCharging: true, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-cp-4', hubId: 'hub-2', slotNumber: 'P-BE02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, hasCharging: true, createdAt: new Date(), updatedAt: new Date() },
  // Hub 3 (Standard bays)
  { id: 'parking-9', hubId: 'hub-3', slotNumber: 'P-C01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_BIKE, hasCharging: false, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-10', hubId: 'hub-3', slotNumber: 'P-C02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, hasCharging: false, createdAt: new Date(), updatedAt: new Date() },
  // Hub 3 (EV bay with charger CP-C01)
  { id: 'parking-cp-5', hubId: 'hub-3', slotNumber: 'P-CE01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, hasCharging: true, createdAt: new Date(), updatedAt: new Date() },
];

export const demoCharging: ChargingPoint[] = [
  { id: 'charging-1', hubId: 'hub-1', code: 'CP-01', model: 'AC Wallbox 7kW', maxPowerKw: 7, status: ChargingPointStatus.OPERATIONAL, parkingSpaceId: 'parking-cp-1', createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-2', hubId: 'hub-1', code: 'CP-02', model: 'AC Wallbox 7kW', maxPowerKw: 7, status: ChargingPointStatus.OPERATIONAL, parkingSpaceId: 'parking-cp-2', createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-3', hubId: 'hub-2', code: 'CP-B01', model: 'DC Fast Charger 22kW', maxPowerKw: 22, status: ChargingPointStatus.OPERATIONAL, parkingSpaceId: 'parking-cp-3', createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-4', hubId: 'hub-2', code: 'CP-B02', model: 'DC Fast Charger 22kW', maxPowerKw: 22, status: ChargingPointStatus.MAINTENANCE, parkingSpaceId: 'parking-cp-4', createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-5', hubId: 'hub-3', code: 'CP-C01', model: 'AC Standard 11kW', maxPowerKw: 11, status: ChargingPointStatus.OPERATIONAL, parkingSpaceId: 'parking-cp-5', createdAt: new Date(), updatedAt: new Date() },
];

export const demoParkingReservations: ParkingReservation[] = [];
export const demoChargingReservations: ChargingReservation[] = [];

export const demoIncidents: Incident[] = [
  { id: 'incident-1', code: 'INC-001', title: 'Charging station fault', description: 'Fault', hubId: 'hub-2', reporterId: 'user-student-1', targetType: IncidentTargetType.CHARGING_POINT, status: IncidentStatus.REPORTED, severity: IncidentSeverity.MEDIUM, reportedAt: new Date(), createdAt: new Date(), updatedAt: new Date() },
];

export const mockSeed = {
  users: demoUsers,
  hubs: demoHubs,
  vehicleTypes: demoVehicleTypes,
  vehicles: demoVehicles,
  vehicleReservations: demoVehicleReservations,
  parkingReservations: demoParkingReservations,
  chargingReservations: demoChargingReservations,
  parkingSpaces: demoParking,
  chargingPoints: demoCharging,
  incidents: demoIncidents,
};

export default mockSeed;
