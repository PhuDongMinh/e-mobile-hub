import state from '../../state/memory/state.js';

export function getHubsRepositoryData() {
  return state.hubs ?? [];
}

export default getHubsRepositoryData;
