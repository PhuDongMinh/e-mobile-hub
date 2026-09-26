import state from '../../state/memory/state.js';

export function getVehiclesRepositoryData() {
  return state.vehicles ?? [];
}

export default getVehiclesRepositoryData;
