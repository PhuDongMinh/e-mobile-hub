import state from '../../state/memory/state.js';

export function getIncidentsRepositoryData() {
  return state.incidents ?? [];
}

export default getIncidentsRepositoryData;
