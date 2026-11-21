import {
  Prisma,
  ChargingPointStatus,
  ParkingSpaceStatus,
  SpaceAllocationType,
  VehicleCategory,
  VehicleStatus,
} from '../../src/generated/prisma/index.js';
import type { HubSite } from './hub-network.js';

type Parking = Prisma.ParkingSpaceUncheckedCreateInput;
type Charging = Prisma.ChargingPointUncheckedCreateInput;
type Vehicle = Prisma.VehicleUncheckedCreateInput;

const CATEGORY_BY_TYPE: Record<string, VehicleCategory> = {
  'type-1': VehicleCategory.E_BIKE,
  'type-2': VehicleCategory.E_MOTORCYCLE,
  'type-3': VehicleCategory.E_MOPED,
};
const CODE_BY_TYPE: Record<string, string> = { 'type-1': 'EB', 'type-2': 'EM', 'type-3': 'ES' };

/** Fill each hub to its declared scale while retaining referenced demo records. */
export function expandHubResources(
  sites: readonly HubSite[],
  baseline: { parking: Parking[]; charging: Charging[]; vehicles: Vehicle[] },
  timestamp: Date,
): { parkingSpaces: Parking[]; chargingPoints: Charging[]; vehicles: Vehicle[] } {
  const parkingSpaces = baseline.parking.map((row) => ({ ...row }));
  const chargingPoints = baseline.charging.map((row) => ({ ...row }));
  const vehicles = baseline.vehicles.map((row) => ({ ...row }));
  const occupied = new Set(vehicles.flatMap((row) => row.currentParkingSpaceId ? [row.currentParkingSpaceId] : []));
  for (const slot of parkingSpaces) {
    if (slot.allocationType === SpaceAllocationType.SHARED_ONLY &&
      slot.status === ParkingSpaceStatus.OCCUPIED && slot.id && !occupied.has(slot.id)) {
      slot.status = ParkingSpaceStatus.AVAILABLE;
    }
  }

  for (const [index, site] of sites.entries()) {
    const prefix = `H${String(index + 1).padStart(2, '0')}`;
    const hubParking = parkingSpaces.filter((row) => row.hubId === site.id);
    const hubCharging = chargingPoints.filter((row) => row.hubId === site.id);
    const hubVehicles = vehicles.filter((row) => row.currentHubId === site.id);
    let fleetSlotSequence = 0;

    const addFleetSlot = (vehicle: Vehicle): Parking => {
      const existing = hubParking.find((slot) =>
        slot.allocationType === SpaceAllocationType.SHARED_ONLY &&
        slot.status === ParkingSpaceStatus.AVAILABLE && slot.id && !occupied.has(slot.id),
      );
      if (existing) return existing;
      fleetSlotSequence += 1;
      const slot: Parking = {
        id: `parking-${prefix}-fleet-${String(fleetSlotSequence).padStart(3, '0')}`,
        hubId: site.id,
        slotNumber: `F-${String(fleetSlotSequence).padStart(3, '0')}`,
        allocationType: SpaceAllocationType.SHARED_ONLY,
        allowedVehicleType: CATEGORY_BY_TYPE[vehicle.vehicleTypeId] ?? VehicleCategory.E_BIKE,
        status: ParkingSpaceStatus.AVAILABLE,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      hubParking.push(slot);
      parkingSpaces.push(slot);
      return slot;
    };

    if (hubVehicles.length > site.fleetSize || hubParking.length > site.parkingCapacity) {
      throw new Error(`Baseline resources exceed the capacity of ${site.id}.`);
    }

    const additionalVehicles = site.fleetSize - hubVehicles.length;
    for (let ordinal = 1; ordinal <= additionalVehicles; ordinal += 1) {
      // A repeatable 65% e-bike / 25% e-moped / 10% e-motorcycle mix.
      const mix = (ordinal - 1) % 20;
      const vehicleTypeId = mix < 13 ? 'type-1' : mix < 18 ? 'type-3' : 'type-2';
      const number = 100000 + (index + 1) * 1000 + ordinal;
      const vehicle: Vehicle = {
        id: `vehicle-${prefix}-${String(ordinal).padStart(3, '0')}`,
        vehicleTypeId,
        code: `${CODE_BY_TYPE[vehicleTypeId]}-${number}`,
        plateNumber: vehicleTypeId === 'type-1' ? null : `59-${prefix} ${number}`,
        currentHubId: site.id,
        currentParkingSpaceId: null,
        status: ordinal % 40 === 0 ? VehicleStatus.MAINTENANCE : VehicleStatus.AVAILABLE,
        currentBatterySoc: 45 + ((ordinal * 13 + index * 7) % 56),
        totalDistanceKm: (ordinal * 17 + index * 29) % 1500,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      hubVehicles.push(vehicle);
      vehicles.push(vehicle);
    }

    for (const vehicle of hubVehicles) {
      // An active trip has no parked vehicle occupying a bay at the origin.
      if (vehicle.status === VehicleStatus.IN_USE) continue;
      const slot = vehicle.currentParkingSpaceId
        ? hubParking.find((row) => row.id === vehicle.currentParkingSpaceId)
        : addFleetSlot(vehicle);
      if (!slot?.id) throw new Error(`Missing parking for ${vehicle.id}.`);
      slot.allowedVehicleType = CATEGORY_BY_TYPE[vehicle.vehicleTypeId] ?? VehicleCategory.E_BIKE;
      slot.status = ParkingSpaceStatus.OCCUPIED;
      vehicle.currentParkingSpaceId = slot.id;
      occupied.add(slot.id);
    }

    // Remaining bays serve private EVs and allow returns without a full station.
    const remaining = site.parkingCapacity - hubParking.length;
    if (remaining < 0) throw new Error(`Not enough bays for the fleet at ${site.id}.`);
    const privateCategories = [VehicleCategory.E_BIKE, VehicleCategory.E_MOPED, VehicleCategory.E_MOTORCYCLE];
    for (let ordinal = 1; ordinal <= remaining; ordinal += 1) {
      const slot: Parking = {
        id: `parking-${prefix}-private-${String(ordinal).padStart(3, '0')}`,
        hubId: site.id,
        slotNumber: `P-${prefix}-${String(ordinal).padStart(3, '0')}`,
        allocationType: ordinal % 2 === 0 ? SpaceAllocationType.FLEXIBLE : SpaceAllocationType.PRIVATE_ONLY,
        allowedVehicleType: privateCategories[(ordinal - 1) % privateCategories.length] ?? VehicleCategory.E_BIKE,
        status: ParkingSpaceStatus.AVAILABLE,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      hubParking.push(slot);
      parkingSpaces.push(slot);
    }

    const linkedBays = new Set(hubCharging.map((row) => row.parkingSpaceId));
    const fleetBays = hubParking.filter((row) => row.allocationType === SpaceAllocationType.SHARED_ONLY && !linkedBays.has(row.id));
    const privateBays = hubParking.filter((row) => row.allocationType !== SpaceAllocationType.SHARED_ONLY && !linkedBays.has(row.id));
    let fleetIndex = 0;
    let privateIndex = 0;
    const additionalCharging = site.chargingPoints - hubCharging.length;
    for (let ordinal = 1; ordinal <= additionalCharging; ordinal += 1) {
      const bay = ordinal % 2 === 0 ? fleetBays[fleetIndex++] : privateBays[privateIndex++];
      if (!bay?.id) throw new Error(`Not enough charging bays at ${site.id}.`);
      const point: Charging = {
        id: `charging-${prefix}-${String(ordinal).padStart(3, '0')}`,
        hubId: site.id,
        parkingSpaceId: bay.id,
        code: `CP-${prefix}-${String(ordinal).padStart(3, '0')}`,
        model: ordinal % 5 === 0 ? 'AC 11kW' : 'AC 7kW',
        maxPowerKw: ordinal % 5 === 0 ? 11 : 7,
        status: ChargingPointStatus.OPERATIONAL,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      hubCharging.push(point);
      chargingPoints.push(point);
    }
  }

  return { parkingSpaces, chargingPoints, vehicles };
}
