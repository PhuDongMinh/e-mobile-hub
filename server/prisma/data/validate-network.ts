import { Prisma, ChargingPointStatus, ParkingSpaceStatus, SpaceAllocationType, VehicleCategory, VehicleStatus } from '../../src/generated/prisma/index.js';
import { HUB_NETWORK } from './hub-network.js';

interface Network {
  hubs: Prisma.HubCreateInput[];
  parkingSpaces: Prisma.ParkingSpaceUncheckedCreateInput[];
  chargingPoints: Prisma.ChargingPointUncheckedCreateInput[];
  vehicles: Prisma.VehicleUncheckedCreateInput[];
}

function unique(values: Array<string | undefined>, label: string): void {
  if (values.some((value) => !value) || new Set(values).size !== values.length) {
    throw new Error(`Missing or duplicate ${label}.`);
  }
}

/** Reject inconsistent inventory before making any database writes. */
export function validateSeedNetwork(network: Network): void {
  const { hubs, parkingSpaces, chargingPoints, vehicles } = network;
  if (hubs.length !== HUB_NETWORK.length) throw new Error('Unexpected number of seeded hubs.');
  unique(hubs.map((row) => row.id), 'hub IDs');
  unique(parkingSpaces.map((row) => row.id), 'parking IDs');
  unique(parkingSpaces.map((row) => `${row.hubId}:${row.slotNumber}`), 'parking slot numbers');
  unique(chargingPoints.map((row) => row.id), 'charging IDs');
  unique(chargingPoints.map((row) => `${row.hubId}:${row.code}`), 'charging codes');
  unique(vehicles.map((row) => row.id), 'vehicle IDs');
  unique(vehicles.map((row) => row.code), 'vehicle codes');

  const hubIds = new Set(hubs.map((row) => row.id));
  const bays = new Map(parkingSpaces.map((row) => [row.id, row]));
  const occupiedBays = new Set<string>();
  const chargedBays = new Set<string>();
  const categories: Record<string, VehicleCategory> = {
    'type-1': VehicleCategory.E_BIKE, 'type-2': VehicleCategory.E_MOTORCYCLE, 'type-3': VehicleCategory.E_MOPED,
  };

  for (const site of HUB_NETWORK) {
    const hub = hubs.find((row) => row.id === site.id);
    if (!hub) throw new Error(`Missing configured hub ${site.id}.`);
    const capacity = parkingSpaces.filter((row) => row.hubId === site.id).length;
    if (hub.totalParkingCapacity !== capacity) {
      throw new Error(`Parking capacity mismatch at ${site.id}.`);
    }
    if (vehicles.filter((row) => row.currentHubId === site.id).length !== site.fleetSize) {
      throw new Error(`Fleet size mismatch at ${site.id}.`);
    }
    if (chargingPoints.filter((row) => row.hubId === site.id).length !== site.chargingPoints) {
      throw new Error(`Charging inventory mismatch at ${site.id}.`);
    }
    if (!parkingSpaces.some((row) => row.hubId === site.id && row.status === ParkingSpaceStatus.AVAILABLE &&
      row.allocationType !== SpaceAllocationType.SHARED_ONLY)) {
      throw new Error(`No free return/private bays at ${site.id}.`);
    }
  }

  for (const bay of parkingSpaces) {
    if (!hubIds.has(bay.hubId)) throw new Error(`Unknown parking hub ${bay.hubId}.`);
  }
  for (const vehicle of vehicles) {
    if (!vehicle.currentHubId || !hubIds.has(vehicle.currentHubId)) throw new Error(`Unknown vehicle hub for ${vehicle.id}.`);
    if (!Number.isFinite(vehicle.currentBatterySoc) || Number(vehicle.currentBatterySoc) < 0 || Number(vehicle.currentBatterySoc) > 100) {
      throw new Error(`Invalid battery for ${vehicle.id}.`);
    }
    if (!vehicle.currentParkingSpaceId) {
      if (vehicle.status !== VehicleStatus.IN_USE) throw new Error(`Unparked stationary vehicle ${vehicle.id}.`);
      continue;
    }
    const bay = bays.get(vehicle.currentParkingSpaceId);
    if (!bay || bay.hubId !== vehicle.currentHubId || bay.status !== ParkingSpaceStatus.OCCUPIED ||
      bay.allowedVehicleType !== categories[vehicle.vehicleTypeId]) {
      throw new Error(`Invalid parking assignment for ${vehicle.id}.`);
    }
    if (occupiedBays.has(vehicle.currentParkingSpaceId)) throw new Error(`Two vehicles share bay ${bay.id}.`);
    occupiedBays.add(vehicle.currentParkingSpaceId);
  }
  for (const point of chargingPoints) {
    const bay = point.parkingSpaceId ? bays.get(point.parkingSpaceId) : undefined;
    if (!hubIds.has(point.hubId) || !bay?.id || bay.hubId !== point.hubId || chargedBays.has(bay.id)) {
      throw new Error(`Invalid charging bay for ${point.id}.`);
    }
    if (point.status === ChargingPointStatus.OPERATIONAL) {
      throw new Error(`Deprecated OPERATIONAL charger status found on ${point.id}.`);
    }
    if (point.status === ChargingPointStatus.AVAILABLE && bay.status !== ParkingSpaceStatus.AVAILABLE) {
      throw new Error(`Charger ${point.id} is AVAILABLE while bay ${bay.id} is ${bay.status}.`);
    }
    if (point.status === ChargingPointStatus.OCCUPIED && bay.status !== ParkingSpaceStatus.OCCUPIED) {
      throw new Error(`Clear Bay / OCCUPIED charger ${point.id} requires bay ${bay.id} to be OCCUPIED.`);
    }
    chargedBays.add(bay.id);
  }
}
