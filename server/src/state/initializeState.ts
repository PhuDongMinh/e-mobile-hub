import state from './memory/state.js';
import { ReservationStatus, IncidentStatus } from '@e-mobile-hub/shared/domain/enum';

export function initializeState() {
  state.dashboard = {
    totalVehicles: state.vehicles.length,
    activeTrips: state.vehicleReservations.filter((r) => r.status === ReservationStatus.CHECKED_IN).length,
    openIncidents: state.incidents.filter((i) => i.status !== IncidentStatus.RESOLVED && i.status !== IncidentStatus.CLOSED).length,
    utilizationRate: 68,
  };

  return state;
}

export default initializeState;
