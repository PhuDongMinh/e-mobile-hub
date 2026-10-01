import { Hub } from '../../modules/hubs/hub.model';
import { Vehicle, VehicleType } from '../../modules/vehicles/vehicle.model';
import { User } from '../../modules/users/user.model';
import { ParkingSpace } from '../../modules/parking/parking.model';
import { ChargingPoint, ChargingConnector } from '../../modules/charging/charging.model';
import { VehicleReservation, ParkingReservation, ChargingReservation, SmartChargingPolicy } from '../../modules/bookings/reservations/reservation.model';
import { ParkingSession, ChargingSession } from '../../modules/bookings/sessions/session.model';
import { Trip } from '../../modules/bookings/trips/trip.model';
import { Incident } from '../../modules/incidents/incident.model';
import { DispatchOrder, DispatchOrderItem } from '../../modules/dispatch/dispatch.model';
import { SimulationScenario } from '../../modules/simulation/simulation.model';
import { VehicleTelemetryLog, HubStateLog } from '../../realtime/model';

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
  users: [],
  hubs: [],
  parkingSpaces: [],
  chargingPoints: [],
  chargingConnectors: [],
  vehicleTypes: [],
  vehicles: [],
  vehicleReservations: [],
  parkingReservations: [],
  chargingReservations: [],
  smartChargingPolicies: [],
  trips: [],
  parkingSessions: [],
  chargingSessions: [],
  dispatchOrders: [],
  dispatchOrderItems: [],
  incidents: [],
  simulationScenarios: [],
  vehicleTelemetryLogs: [],
  hubStateLogs: [],
  dashboard: {
    totalVehicles: 0,
    activeTrips: 0,
    openIncidents: 0,
    utilizationRate: 0,
  },
};

export default state;
