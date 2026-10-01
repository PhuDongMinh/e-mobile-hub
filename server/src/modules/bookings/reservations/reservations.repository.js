import state from '../../state/memory/state.js';

export function getReservationsRepositoryData() {
  return state.reservations ?? [];
}

export default getReservationsRepositoryData;
