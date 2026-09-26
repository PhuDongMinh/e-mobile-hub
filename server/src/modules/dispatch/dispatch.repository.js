import state from '../../state/memory/state.js';

export function getDispatchRepositoryData() {
  return state.dispatch ?? [];
}

export default getDispatchRepositoryData;
