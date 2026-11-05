import state from '../../state/memory/state.js';

export class DashboardRepository {
  getHubs() {
    return state.hubs;
  }

  getVehicles() {
    return state.vehicles;
  }

  getParkingSpaces() {
    return state.parkingSpaces;
  }

  getChargingPoints() {
    return state.chargingPoints;
  }

  getIncidents() {
    return state.incidents;
  }

  getUsers() {
    return state.users;
  }
}

export const dashboardRepository = new DashboardRepository();
export default dashboardRepository;

