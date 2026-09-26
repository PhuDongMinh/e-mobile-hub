import state from './memory/state.js';
import { mockSeed } from '../seed/demoData.js';

export function initializeState() {
  state.users = [...mockSeed.users];
  state.hubs = [...mockSeed.hubs];
  state.vehicles = [...mockSeed.vehicles];
  state.reservations = [...mockSeed.reservations];
  state.parking = [...mockSeed.parking];
  state.charging = [...mockSeed.charging];
  state.incidents = [...mockSeed.incidents];
  state.maintenance = [...mockSeed.maintenance];

  state.dashboard = {
    totalVehicles: state.vehicles.length,
    activeTrips: state.reservations.filter((reservation) => reservation.status === 'active').length,
    openIncidents: state.incidents.filter((incident) => incident.status !== 'resolved').length,
    utilizationRate: 68,
  };

  return state;
}

export default initializeState;
