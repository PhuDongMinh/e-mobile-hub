import { 
  Role, 
  UserStatus, 
  HubStatus, 
  VehicleCategory, 
  VehicleStatus, 
  ReservationStatus,
  ParkingSpaceStatus,
  ChargingPointStatus,
  ConnectorType,
  ConnectorStatus,
  IncidentSeverity,
  IncidentStatus,
  IncidentTargetType,
  SpaceAllocationType
} from '@e-mobile-hub/shared/domain/enum';
import { User } from '../modules/users/user.model';
import { Hub } from '../modules/hubs/hub.model';
import { Vehicle, VehicleType } from '../modules/vehicles/vehicle.model';
import { VehicleReservation, ParkingReservation, ChargingReservation } from '../modules/bookings/reservations/reservation.model';
import { ParkingSpace } from '../modules/parking/parking.model';
import { ChargingPoint, ChargingConnector } from '../modules/charging/charging.model';
import { Incident } from '../modules/incidents/incident.model';

export const demoUsers: User[] = [
  { id: 'user-student-1', fullName: 'Student Demo', role: Role.STUDENT, email: 'student@hcmut.edu.vn', passwordHash: '$2b$10$KkD7n5EfnmTC/1udUn6xwONRuK9OPAfQzJ0tX6/y90xPo0q7E72ku', status: UserStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'user-system-operator-1', fullName: 'System Operator Demo', role: Role.SYSTEM_OPERATOR, email: 'sys@demo.com', passwordHash: '$2b$10$V1IkMSkQDoVfvsvK2QB8beBS7wiz2GGeMA74mfKwCObq1iJXV7Iyu', status: UserStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'user-hub-operator-1', fullName: 'Hub Operator Demo', role: Role.HUB_OPERATOR, email: 'hub@demo.com', passwordHash: '$2b$10$cH0tz7rWpjTcc63vM4Uho.ficaONL/7QleTmhdLFTZnWEaoyKdDaG', managedHubId: 'hub-1', status: UserStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'user-maintenance-1', fullName: 'Maintenance Demo', role: Role.MAINTENANCE_STAFF, email: 'maint@demo.com', passwordHash: '$2b$10$ocj75nqBi1wzpM1m.PTEvOynNjRSH7VGgDdB9aervK2ZqrBlJnKcm', status: UserStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
];

export const demoHubs: Hub[] = [
  { id: 'hub-1', name: 'Campus Core Hub', latitude: 10.7721, longitude: 106.6578, address: '268 Lý Thường Kiệt, District 10', totalParkingCapacity: 24, status: HubStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'hub-2', name: 'Dorm B Hub', latitude: 10.8821, longitude: 106.7826, address: 'KTX Khu B ĐHQG, Mạc Đĩnh Chi, Thủ Đức', totalParkingCapacity: 18, status: HubStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'hub-3', name: 'Metro Station Hub', latitude: 10.8663, longitude: 106.8012, address: 'Ga Metro ĐHQG, Xa lộ Hà Nội, Thủ Đức', totalParkingCapacity: 20, status: HubStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
];

export const demoVehicleTypes: VehicleType[] = [
  { id: 'type-1', name: 'Trekk E-Bike Gen2', category: VehicleCategory.E_BIKE, batteryCapacityKwh: 0.5, maxRangeKm: 50, compatibleConnectorType: ConnectorType.AC_STANDARD_PLUG, maxChargingPowerKw: 0.5, createdAt: new Date(), updatedAt: new Date() },
  { id: 'type-2', name: 'Dat Bike Weaver++', category: VehicleCategory.E_MOTORCYCLE, batteryCapacityKwh: 3.9, maxRangeKm: 120, compatibleConnectorType: ConnectorType.TYPE_2, maxChargingPowerKw: 3.5, createdAt: new Date(), updatedAt: new Date() },
  { id: 'type-3', name: 'VinFast Evo200 Lite (E-Moped)', category: VehicleCategory.E_CAR, batteryCapacityKwh: 2.0, maxRangeKm: 80, compatibleConnectorType: ConnectorType.AC_STANDARD_PLUG, maxChargingPowerKw: 1.5, createdAt: new Date(), updatedAt: new Date() },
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
  // Hub 1 (3 available, 2 occupied)
  { id: 'parking-1', hubId: 'hub-1', slotNumber: 'P-01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-2', hubId: 'hub-1', slotNumber: 'P-02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-3', hubId: 'hub-1', slotNumber: 'P-03', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.SHARED_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-4', hubId: 'hub-1', slotNumber: 'P-04', status: ParkingSpaceStatus.OCCUPIED, allocationType: SpaceAllocationType.SHARED_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-5', hubId: 'hub-1', slotNumber: 'P-05', status: ParkingSpaceStatus.OCCUPIED, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: new Date(), updatedAt: new Date() },
  // Hub 2 (2 available, 1 occupied)
  { id: 'parking-6', hubId: 'hub-2', slotNumber: 'P-B01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-7', hubId: 'hub-2', slotNumber: 'P-B02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-8', hubId: 'hub-2', slotNumber: 'P-B03', status: ParkingSpaceStatus.OCCUPIED, allocationType: SpaceAllocationType.SHARED_ONLY, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: new Date(), updatedAt: new Date() },
  // Hub 3 (2 available)
  { id: 'parking-9', hubId: 'hub-3', slotNumber: 'P-C01', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.FLEXIBLE, allowedVehicleType: VehicleCategory.E_BIKE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'parking-10', hubId: 'hub-3', slotNumber: 'P-C02', status: ParkingSpaceStatus.AVAILABLE, allocationType: SpaceAllocationType.PRIVATE_ONLY, allowedVehicleType: VehicleCategory.E_MOTORCYCLE, createdAt: new Date(), updatedAt: new Date() },
];

export const demoCharging: ChargingPoint[] = [
  { id: 'charging-1', hubId: 'hub-1', code: 'CP-01', model: 'AC Wallbox 7kW', maxPowerKw: 7, status: ChargingPointStatus.OPERATIONAL, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-2', hubId: 'hub-1', code: 'CP-02', model: 'AC Wallbox 7kW', maxPowerKw: 7, status: ChargingPointStatus.OPERATIONAL, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-3', hubId: 'hub-2', code: 'CP-B01', model: 'DC Fast Charger 22kW', maxPowerKw: 22, status: ChargingPointStatus.OPERATIONAL, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-4', hubId: 'hub-2', code: 'CP-B02', model: 'DC Fast Charger 22kW', maxPowerKw: 22, status: ChargingPointStatus.MAINTENANCE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-5', hubId: 'hub-3', code: 'CP-C01', model: 'AC Standard 11kW', maxPowerKw: 11, status: ChargingPointStatus.OPERATIONAL, createdAt: new Date(), updatedAt: new Date() },
];

export const demoChargingConnectors: ChargingConnector[] = [
  { id: 'conn-1', chargingPointId: 'charging-1', parkingSpaceId: 'parking-1', connectorNumber: 1, connectorType: ConnectorType.AC_STANDARD_PLUG, maxOutputPowerKw: 7, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'conn-2', chargingPointId: 'charging-2', parkingSpaceId: 'parking-2', connectorNumber: 1, connectorType: ConnectorType.TYPE_2, maxOutputPowerKw: 7, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'conn-3', chargingPointId: 'charging-3', parkingSpaceId: 'parking-6', connectorNumber: 1, connectorType: ConnectorType.DC_FAST, maxOutputPowerKw: 22, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'conn-4', chargingPointId: 'charging-4', parkingSpaceId: 'parking-7', connectorNumber: 1, connectorType: ConnectorType.DC_FAST, maxOutputPowerKw: 22, status: ConnectorStatus.FAULTED, createdAt: new Date(), updatedAt: new Date() },
  { id: 'conn-5', chargingPointId: 'charging-5', parkingSpaceId: 'parking-9', connectorNumber: 1, connectorType: ConnectorType.AC_STANDARD_PLUG, maxOutputPowerKw: 11, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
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
  chargingConnectors: demoChargingConnectors,
  incidents: demoIncidents,
};

export default mockSeed;
