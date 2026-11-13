import { Hub } from '../../modules/hubs/hub.model.js';
import { Vehicle, VehicleType } from '../../modules/vehicles/vehicle.model.js';
import { User } from '../../modules/users/user.model.js';
import { ParkingSpace } from '../../modules/parking/parking.model.js';
import { ChargingPoint, ChargingConnector } from '../../modules/charging/charging.model.js';
import { VehicleReservation, ParkingReservation, ChargingReservation, SmartChargingPolicy } from '../../modules/bookings/reservations/reservation.model.js';
import { ParkingSession, ChargingSession } from '../../modules/bookings/sessions/session.model.js';
import { Trip } from '../../modules/bookings/trips/trip.model.js';
import { Incident } from '../../modules/incidents/incident.model.js';
import { DispatchOrder, DispatchOrderItem } from '../../modules/dispatch/dispatch.model.js';
import { SimulationScenario } from '../../modules/simulation/simulation.model.js';
import { MaintenanceTask, MaintenanceTeam } from '../../modules/maintenance/maintenance.model.js';
import { VehicleTelemetryLog, HubStateLog } from '../../realtime/model.js';
import { mockSeed } from '../../seed/demoData.js';
import { maintenanceTasks, maintenanceTeams } from '../../seed/maintenance.seed.js';

export interface AppState {
  users: User[];
  hubs: Hub[];
  parkingSpaces: ParkingSpace[];
  chargingPoints: ChargingPoint[];
  chargingConnectors: ChargingConnector[];
  vehicleTypes: VehicleType[];
  vehicles: Vehicle[];
  vehicleReservations: VehicleReservation[];
  parkingReservations: ParkingReservation[];
  chargingReservations: ChargingReservation[];
  smartChargingPolicies: SmartChargingPolicy[];
  trips: Trip[];
  parkingSessions: ParkingSession[];
  chargingSessions: ChargingSession[];
  dispatchOrders: DispatchOrder[];
  dispatchOrderItems: DispatchOrderItem[];
  incidents: Incident[];
  maintenanceTasks: MaintenanceTask[];
  maintenanceTeams: MaintenanceTeam[];
  simulationScenarios: SimulationScenario[];
  vehicleTelemetryLogs: VehicleTelemetryLog[];
  hubStateLogs: HubStateLog[];
  dashboard: {
    totalVehicles: number;
    activeTrips: number;
    openIncidents: number;
    utilizationRate: number;
  };
}

export const state: AppState = {
  users: [...mockSeed.users],
  hubs: [...mockSeed.hubs],
  parkingSpaces: [...(mockSeed.parkingSpaces || [])],
  chargingPoints: [...(mockSeed.chargingPoints || [])],
  chargingConnectors: [...(mockSeed.chargingConnectors || [])],
  vehicleTypes: [...(mockSeed.vehicleTypes || [])],
  vehicles: [...mockSeed.vehicles],
  vehicleReservations: [...mockSeed.vehicleReservations],
  parkingReservations: [...(mockSeed.parkingReservations || [])],
  chargingReservations: [...(mockSeed.chargingReservations || [])],
  smartChargingPolicies: [...mockSeed.smartChargingPolicies],

  trips: [...(mockSeed.trips || [])],
  parkingSessions: [],
  chargingSessions: [],
  dispatchOrders: [...(mockSeed.dispatchOrders || [])],
  dispatchOrderItems: [...(mockSeed.dispatchOrderItems || [])],
  incidents: [...mockSeed.incidents],

  maintenanceTasks: [...maintenanceTasks],
  maintenanceTeams: [...maintenanceTeams],
  simulationScenarios: [],
  vehicleTelemetryLogs: [],
  hubStateLogs: [],
  dashboard: {
    totalVehicles: mockSeed.vehicles.length,
    activeTrips: mockSeed.vehicleReservations.length,
    openIncidents: mockSeed.incidents.length,
    utilizationRate: 68,
  },
};

export default state;
