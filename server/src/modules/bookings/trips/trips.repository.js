import state from '../../../state/memory/state';

export function getTripsRepositoryData() {
  return state.trips ?? [];
}

export default getTripsRepositoryData;
