import state from '../../state/memory/state.js';

export function getDashboardRepositoryData() {
  return state.dashboard ?? {};
}

export default getDashboardRepositoryData;
