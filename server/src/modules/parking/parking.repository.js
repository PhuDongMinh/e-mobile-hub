import state from '../../state/memory/state.js';

export function getParkingRepositoryData() {
  return state.parking ?? [];
}

export default getParkingRepositoryData;
