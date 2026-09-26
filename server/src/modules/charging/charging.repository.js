import state from '../../state/memory/state.js';

export function getChargingRepositoryData() {
  return state.charging ?? [];
}

export default getChargingRepositoryData;
