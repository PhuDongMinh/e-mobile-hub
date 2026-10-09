import state from './memory/state.js';
import { mockSeed } from '../seed/demoData.js';
import { ReservationStatus, IncidentStatus } from '@e-mobile-hub/shared/domain/enum';

export function initializeState() {
  state.users = [...mockSeed.users];
  state.hubs = [...mockSeed.hubs];
  state.vehicles = [...mockSeed.vehicles];
  state.vehicleReservations = [...mockSeed.vehicleReservations];
  state.incidents = [...mockSeed.incidents];

  state.dashboard = {
    totalVehicles: state.vehicles.length,
    activeTrips: state.vehicleReservations.filter((r) => r.status === ReservationStatus.CHECKED_IN).length,
    openIncidents: state.incidents.filter((i) => i.status !== IncidentStatus.RESOLVED && i.status !== IncidentStatus.CLOSED).length,
    utilizationRate: 68,
  };

  return state;
}

export default initializeState;
