import state from '../../state/memory/state.js';

export function getMaintenanceRepositoryData() {
  return state.maintenance ?? [];
}

export default getMaintenanceRepositoryData;
