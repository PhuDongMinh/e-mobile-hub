import state from '../../state/memory/state.js';

export function getTripsRepositoryData() {
  return state.trips ?? [];
}

export default getTripsRepositoryData;
