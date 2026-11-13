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
  SpaceAllocationType,
  DispatchOrderStatus,
  TripStatus
} from '@e-mobile-hub/shared/domain/enum';
import { User } from '../modules/users/user.model';
import { Hub } from '../modules/hubs/hub.model';
import { Vehicle, VehicleType } from '../modules/vehicles/vehicle.model';
import { VehicleReservation, ParkingReservation, ChargingReservation, SmartChargingPolicy } from '../modules/bookings/reservations/reservation.model';
import { ParkingSpace } from '../modules/parking/parking.model';
import { ChargingPoint, ChargingConnector } from '../modules/charging/charging.model';
import { Incident } from '../modules/incidents/incident.model';
import { DispatchOrder, DispatchOrderItem } from '../modules/dispatch/dispatch.model';
import { Trip } from '../modules/bookings/trips/trip.model';

export const demoUsers: User[] = [
  { id: 'user-student-1', fullName: 'Student Demo', role: Role.STUDENT, email: 'student@hcmut.edu.vn', studentId: '2011001', managedHubId: null, passwordHash: '$2b$10$KkD7n5EfnmTC/1udUn6xwONRuK9OPAfQzJ0tX6/y90xPo0q7E72ku', status: UserStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'user-system-operator-1', fullName: 'System Operator Demo', role: Role.SYSTEM_OPERATOR, email: 'sys@demo.com', managedHubId: null, passwordHash: '$2b$10$V1IkMSkQDoVfvsvK2QB8beBS7wiz2GGeMA74mfKwCObq1iJXV7Iyu', status: UserStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'user-hub-operator-1', fullName: 'Hub Operator Demo', role: Role.HUB_OPERATOR, email: 'hub@demo.com', managedHubId: 'hub-1', passwordHash: '$2b$10$cH0tz7rWpjTcc63vM4Uho.ficaONL/7QleTmhdLFTZnWEaoyKdDaG', status: UserStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'user-maintenance-1', fullName: 'Maintenance Demo', role: Role.MAINTENANCE_STAFF, email: 'maint@demo.com', managedHubId: null, passwordHash: '$2b$10$ocj75nqBi1wzpM1m.PTEvOynNjRSH7VGgDdB9aervK2ZqrBlJnKcm', status: UserStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
];

export const demoHubs: Hub[] = [
  { id: 'hub-1', name: 'Campus Core Hub', latitude: 10.8805, longitude: 106.8054, address: 'ĐH Bách Khoa Cơ sở Dĩ An, Khu đô thị ĐHQG-HCM', totalParkingCapacity: 24, status: HubStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'hub-2', name: 'Dorm B Hub', latitude: 10.8821, longitude: 106.7826, address: 'KTX Khu B ĐHQG, Mạc Đĩnh Chi, Thủ Đức', totalParkingCapacity: 18, status: HubStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'hub-3', name: 'Metro Station Hub', latitude: 10.8663, longitude: 106.8012, address: 'Ga Metro ĐHQG, Xa lộ Hà Nội, Thủ Đức', totalParkingCapacity: 20, status: HubStatus.ACTIVE, createdAt: new Date(), updatedAt: new Date() },
];

export const demoVehicleTypes: VehicleType[] = [
  { id: 'type-1', name: 'Trekk E-Bike Gen2', category: VehicleCategory.E_BIKE, batteryCapacityKwh: 0.5, maxRangeKm: 50, compatibleConnectorType: ConnectorType.AC_STANDARD_PLUG, maxChargingPowerKw: 0.5, createdAt: new Date(), updatedAt: new Date() },
  { id: 'type-2', name: 'Dat Bike Weaver++', category: VehicleCategory.E_MOTORCYCLE, batteryCapacityKwh: 3.9, maxRangeKm: 120, compatibleConnectorType: ConnectorType.TYPE_2, maxChargingPowerKw: 3.5, createdAt: new Date(), updatedAt: new Date() },
  { id: 'type-3', name: 'VinFast Evo200 Lite (E-Moped)', category: VehicleCategory.E_MOPED, batteryCapacityKwh: 2.0, maxRangeKm: 80, compatibleConnectorType: ConnectorType.AC_STANDARD_PLUG, maxChargingPowerKw: 1.5, createdAt: new Date(), updatedAt: new Date() },
];

export const demoVehicles: Vehicle[] = [
  { id: 'vehicle-1', vehicleTypeId: 'type-1', code: 'EB-2041', plateNumber: null, status: VehicleStatus.AVAILABLE, currentHubId: 'hub-1', currentParkingSpaceId: 'parking-1', currentBatterySoc: 92, totalDistanceKm: 120, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-2', vehicleTypeId: 'type-2', code: 'EM-1022', plateNumber: '59-S3 1022', status: VehicleStatus.IN_USE, currentHubId: 'hub-1', currentParkingSpaceId: 'parking-2', currentBatterySoc: 77, totalDistanceKm: 340, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-3', vehicleTypeId: 'type-3', code: 'ES-1138', plateNumber: '59-M1 1138', status: VehicleStatus.CHARGING, currentHubId: 'hub-2', currentParkingSpaceId: 'parking-6', currentBatterySoc: 41, totalDistanceKm: 50, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-4', vehicleTypeId: 'type-1', code: 'EB-3019', plateNumber: null, status: VehicleStatus.MAINTENANCE, currentHubId: 'hub-3', currentParkingSpaceId: 'parking-9', currentBatterySoc: 58, totalDistanceKm: 210, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-5', vehicleTypeId: 'type-1', code: 'EB-2045', plateNumber: null, status: VehicleStatus.AVAILABLE, currentHubId: 'hub-1', currentParkingSpaceId: null, currentBatterySoc: 68, totalDistanceKm: 85, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-6', vehicleTypeId: 'type-2', code: 'EM-1088', plateNumber: '59-S3 1088', status: VehicleStatus.AVAILABLE, currentHubId: 'hub-1', currentParkingSpaceId: null, currentBatterySoc: 84, totalDistanceKm: 190, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-7', vehicleTypeId: 'type-3', code: 'ES-1142', plateNumber: '59-M1 1142', status: VehicleStatus.AVAILABLE, currentHubId: 'hub-1', currentParkingSpaceId: null, currentBatterySoc: 60, totalDistanceKm: 64, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-8', vehicleTypeId: 'type-1', code: 'EB-2099', plateNumber: null, status: VehicleStatus.AVAILABLE, currentHubId: 'hub-2', currentParkingSpaceId: null, currentBatterySoc: 88, totalDistanceKm: 42, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-9', vehicleTypeId: 'type-2', code: 'EM-1095', plateNumber: '59-S3 1095', status: VehicleStatus.AVAILABLE, currentHubId: 'hub-2', currentParkingSpaceId: null, currentBatterySoc: 73, totalDistanceKm: 150, createdAt: new Date(), updatedAt: new Date() },
  { id: 'vehicle-10', vehicleTypeId: 'type-1', code: 'EB-3050', plateNumber: null, status: VehicleStatus.AVAILABLE, currentHubId: 'hub-3', currentParkingSpaceId: null, currentBatterySoc: 95, totalDistanceKm: 30, createdAt: new Date(), updatedAt: new Date() },
];

export const demoVehicleReservations: VehicleReservation[] = [
  {
    id: 'reservation-1',
    userId: 'user-student-1',
    vehicleId: 'vehicle-2',
    pickupHubId: 'hub-1',
    destinationHubId: 'hub-2',
    status: ReservationStatus.CHECKED_IN,
    startTime: new Date(Date.now() - 20 * 60000),
    endTime: new Date(Date.now() + 60 * 60000),
    createdAt: new Date(Date.now() - 25 * 60000),
    updatedAt: new Date(Date.now() - 20 * 60000)
  },
  {
    id: 'reservation-hold-1',
    userId: 'user-student-1',
    vehicleId: 'vehicle-1',
    pickupHubId: 'hub-1',
    destinationHubId: 'hub-2',
    status: ReservationStatus.CONFIRMED,
    startTime: new Date(),
    endTime: new Date(Date.now() + 15 * 60000), // Active hold
    createdAt: new Date(),
    updatedAt: new Date()
  },
  {
    id: 'reservation-comp-1',
    userId: 'user-student-1',
    vehicleId: 'vehicle-5',
    pickupHubId: 'hub-1',
    destinationHubId: 'hub-2',
    status: ReservationStatus.COMPLETED,
    startTime: new Date(Date.now() - 180 * 60000),
    endTime: new Date(Date.now() - 150 * 60000),
    createdAt: new Date(Date.now() - 190 * 60000),
    updatedAt: new Date(Date.now() - 150 * 60000)
  }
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
  { id: 'charging-1', chargingPointId: 'charging-1', parkingSpaceId: null, connectorNumber: 1, connectorType: ConnectorType.AC_STANDARD_PLUG, maxOutputPowerKw: 7.0, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-1-conn-2', chargingPointId: 'charging-1', parkingSpaceId: null, connectorNumber: 2, connectorType: ConnectorType.AC_STANDARD_PLUG, maxOutputPowerKw: 7.0, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-2', chargingPointId: 'charging-2', parkingSpaceId: null, connectorNumber: 1, connectorType: ConnectorType.AC_STANDARD_PLUG, maxOutputPowerKw: 7.0, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-2-conn-2', chargingPointId: 'charging-2', parkingSpaceId: null, connectorNumber: 2, connectorType: ConnectorType.AC_STANDARD_PLUG, maxOutputPowerKw: 7.0, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-3', chargingPointId: 'charging-3', parkingSpaceId: null, connectorNumber: 1, connectorType: ConnectorType.DC_FAST, maxOutputPowerKw: 22.0, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-3-conn-2', chargingPointId: 'charging-3', parkingSpaceId: null, connectorNumber: 2, connectorType: ConnectorType.DC_FAST, maxOutputPowerKw: 22.0, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-4', chargingPointId: 'charging-4', parkingSpaceId: null, connectorNumber: 1, connectorType: ConnectorType.DC_FAST, maxOutputPowerKw: 22.0, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-4-conn-2', chargingPointId: 'charging-4', parkingSpaceId: null, connectorNumber: 2, connectorType: ConnectorType.DC_FAST, maxOutputPowerKw: 22.0, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-5', chargingPointId: 'charging-5', parkingSpaceId: null, connectorNumber: 1, connectorType: ConnectorType.AC_STANDARD_PLUG, maxOutputPowerKw: 11.0, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
  { id: 'charging-5-conn-2', chargingPointId: 'charging-5', parkingSpaceId: null, connectorNumber: 2, connectorType: ConnectorType.AC_STANDARD_PLUG, maxOutputPowerKw: 11.0, status: ConnectorStatus.AVAILABLE, createdAt: new Date(), updatedAt: new Date() },
];

export const demoParkingReservations: ParkingReservation[] = [
  {
    id: 'RES-P001',
    userId: 'user-student-1',
    hubId: 'hub-1',
    parkingSpaceId: 'parking-1',
    vehicleCategory: VehicleCategory.E_BIKE,
    status: ReservationStatus.CONFIRMED,
    startTime: new Date(Date.now() + 30 * 60000),
    endTime: new Date(Date.now() + 150 * 60000),
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: 'RES-P002',
    userId: 'user-student-1',
    hubId: 'hub-2',
    parkingSpaceId: 'parking-7',
    vehicleCategory: VehicleCategory.E_MOTORCYCLE,
    status: ReservationStatus.CONFIRMED,
    startTime: new Date(Date.now() + 24 * 3600000),
    endTime: new Date(Date.now() + 26 * 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
  }
];

export const demoChargingReservations: ChargingReservation[] = [
  {
    id: 'CR-001',
    userId: 'user-student-1',
    hubId: 'hub-1',
    connectorId: 'charging-1',
    allocatedPowerKw: 7,
    status: ReservationStatus.PENDING,
    startTime: new Date(Date.now() + 60 * 60000),
    endTime: new Date(Date.now() + 120 * 60000),
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: 'CR-002',
    userId: 'user-student-1',
    hubId: 'hub-2',
    connectorId: 'charging-3',
    allocatedPowerKw: 22,
    status: ReservationStatus.CONFIRMED,
    startTime: new Date(Date.now() + 180 * 60000),
    endTime: new Date(Date.now() + 240 * 60000),
    createdAt: new Date(),
    updatedAt: new Date(),
  }
];

export const demoTrips: Trip[] = [
  {
    id: 'TRIP-998877',
    userId: 'user-student-1',
    vehicleId: 'vehicle-2',
    reservationId: 'reservation-1',
    startHubId: 'hub-1',
    startParkingSpaceId: 'parking-2',
    startTime: new Date(Date.now() - 18 * 60000),
    startBatterySoc: 77,
    distanceKm: 2.1,
    status: TripStatus.ONGOING,
    createdAt: new Date(Date.now() - 18 * 60000),
    updatedAt: new Date(Date.now() - 18 * 60000),
  },
  {
    id: 'TRIP-887766',
    userId: 'user-student-1',
    vehicleId: 'vehicle-5',
    reservationId: 'reservation-comp-1',
    startHubId: 'hub-1',
    endHubId: 'hub-2',
    startParkingSpaceId: 'parking-1',
    endParkingSpaceId: 'parking-6',
    startTime: new Date(Date.now() - 3 * 3600000),
    endTime: new Date(Date.now() - 2.5 * 3600000),
    startBatterySoc: 90,
    endBatterySoc: 73,
    distanceKm: 3.8,
    status: TripStatus.COMPLETED,
    createdAt: new Date(Date.now() - 3 * 3600000),
    updatedAt: new Date(Date.now() - 2.5 * 3600000),
  }
];

export const demoDispatchOrders: DispatchOrder[] = [
  {
    id: 'dispatch-1',
    code: 'DO-20261028-001',
    fromHubId: 'hub-1',
    toHubId: 'hub-3',
    createdBy: 'user-system-operator-1',
    assignedTo: 'user-maintenance-1',
    status: DispatchOrderStatus.COMPLETED,
    scheduledDeparture: new Date(Date.now() - 2 * 60 * 60 * 1000),
    actualDeparture: new Date(Date.now() - 110 * 60 * 1000),
    completedAt: new Date(Date.now() - 80 * 60 * 1000),
    notes: 'Điều phối bổ sung xe giờ cao điểm sáng sang Ga Metro ĐHQG',
    createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    updatedAt: new Date(Date.now() - 80 * 60 * 1000),
  },
];

export const demoDispatchOrderItems: DispatchOrderItem[] = [
  {
    id: 'dispatch-item-1',
    dispatchOrderId: 'dispatch-1',
    vehicleId: 'vehicle-10',
    createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
  },
];

export const demoIncidents: Incident[] = [
  { id: 'incident-1', code: 'INC-001', title: 'Charging station fault', description: 'Fault', hubId: 'hub-2', reporterId: 'user-student-1', targetType: IncidentTargetType.CHARGING_POINT, status: IncidentStatus.REPORTED, severity: IncidentSeverity.MEDIUM, reportedAt: new Date(), createdAt: new Date(), updatedAt: new Date() },
];

export const demoChargingPolicies: SmartChargingPolicy[] = [
  { id: 'POL-001', hubId: null, name: 'Default policy', parameters: { startTime: '00:00', endTime: '23:59', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], priority: 'fifo', minimumVehicleBatteryPercent: 20, maximumConcurrentSessions: 10 }, isActive: true, createdAt: new Date(), updatedAt: new Date() },
  { id: 'POL-004', hubId: null, name: 'Evening peak priority', parameters: { startTime: '16:00', endTime: '20:00', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], priority: 'battery_first', minimumVehicleBatteryPercent: 30, maximumConcurrentSessions: 12 }, isActive: false, createdAt: new Date(), updatedAt: new Date() },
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
  trips: demoTrips,
  dispatchOrders: demoDispatchOrders,
  dispatchOrderItems: demoDispatchOrderItems,
  incidents: demoIncidents,
  smartChargingPolicies: demoChargingPolicies,
};

export default mockSeed;
