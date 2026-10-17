import { fetchHubs, fetchVehicles } from '../../../services/hubService.js';
import { getActiveHold, startTrip } from '../../../services/reservationService.js';

export const CODE_FORMAT = /^[A-Z]{2}-\d{3,}$/;
export const MIN_BATTERY = 20;

export const isSuccessKind = (kind) => kind === 'reservedPickup' || kind === 'directPickup';

export async function verifyCode(code) {
  const [vehicles, hubs] = await Promise.all([fetchVehicles(), fetchHubs()]);
  const vehicle = vehicles.find((v) => v.code.toUpperCase() === code);
  if (!vehicle) return { kind: 'notFound' };

  const pickupHub = hubs.find((h) => h.id === vehicle.currentHubId) ?? { id: vehicle.currentHubId, name: 'Hub' };
  const hold = getActiveHold();
  const myHold = hold?.vehicle.id === vehicle.id ? hold : null;

  if (myHold && myHold.expiresAt <= Date.now()) return { kind: 'expired', vehicle, pickupHub };
  if (vehicle.status === 'RESERVED' && !myHold) return { kind: 'conflict', vehicle, pickupHub };
  if (vehicle.status === 'IN_USE') return { kind: 'inUse', vehicle, pickupHub };
  if (vehicle.status === 'MAINTENANCE') return { kind: 'incident', vehicle, pickupHub };
  if (vehicle.currentBatterySoc < MIN_BATTERY) return { kind: 'lowBattery', vehicle, pickupHub };
  if (!myHold && vehicle.status !== 'AVAILABLE') return { kind: 'incident', vehicle, pickupHub };

  startTrip({ vehicle, pickupHub });
  return { kind: myHold ? 'reservedPickup' : 'directPickup', vehicle, pickupHub };
}
