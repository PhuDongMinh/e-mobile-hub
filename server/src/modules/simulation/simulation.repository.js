import state from '../../state/memory/state.js';

export function getSimulationRepositoryData() {
  return state.simulation ?? [];
}

export default getSimulationRepositoryData;
