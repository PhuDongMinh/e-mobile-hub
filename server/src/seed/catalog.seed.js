// Resource catalog following the team DBML (snake_case columns, UPPERCASE enums).
// Fake data until PostgreSQL is connected. Codes must match realtime/data/scenarios/*.json.

// Fixed UUIDs: the first block identifies the table, the last block is the row number.
const uuid = (tablePrefix, n) => `${tablePrefix}-0000-4000-8000-${String(n).padStart(12, '0')}`;

const HUB = '00000001';
const VEHICLE_TYPE = '00000002';
const VEHICLE = '00000003';
const PARKING_SPACE = '00000004';
const CHARGING_POINT = '00000005';
const CONNECTOR = '00000006';

export const hubs = [
  { id: uuid(HUB, 1), name: 'HUB_HCMUT', latitude: 10.7721, longitude: 106.6592, address: '268 Lý Thường Kiệt, Q.10', total_parking_capacity: 4, status: 'ACTIVE' },
  { id: uuid(HUB, 2), name: 'HUB_KTX_A', latitude: 10.879, longitude: 106.806, address: 'KTX Khu A, ĐHQG-HCM', total_parking_capacity: 4, status: 'ACTIVE' },
  { id: uuid(HUB, 3), name: 'HUB_METRO_DHQG', latitude: 10.8661, longitude: 106.8018, address: 'Ga Metro ĐHQG', total_parking_capacity: 4, status: 'ACTIVE' },
];

export const vehicle_types = [
  { id: uuid(VEHICLE_TYPE, 1), name: 'Trekk E-Bike Gen2', category: 'E_BIKE', battery_capacity_kwh: 0.5, max_range_km: 60, compatible_connector_type: 'AC_STANDARD_PLUG', max_charging_power_kw: 0.25 },
  { id: uuid(VEHICLE_TYPE, 2), name: 'Dat Bike Weaver++', category: 'E_MOTORCYCLE', battery_capacity_kwh: 3.9, max_range_km: 200, compatible_connector_type: 'AC_STANDARD_PLUG', max_charging_power_kw: 1.5 },
];

// Per hub: slots 01-02 SHARED_ONLY, 03 PRIVATE_ONLY, 04 FLEXIBLE.
const ALLOCATION_BY_SLOT = ['SHARED_ONLY', 'SHARED_ONLY', 'PRIVATE_ONLY', 'FLEXIBLE'];
const OCCUPIED_SLOTS = new Set(['P-A01', 'P-A02', 'P-B01', 'P-B02', 'P-B03', 'P-C01', 'P-C02']);

export const parking_spaces = [
  ['A', 1],
  ['B', 2],
  ['C', 3],
].flatMap(([row, hubNumber]) =>
  ALLOCATION_BY_SLOT.map((allocation_type, index) => {
    const slot_number = `P-${row}0${index + 1}`;
    return {
      id: uuid(PARKING_SPACE, (hubNumber - 1) * 4 + index + 1),
      hub_id: uuid(HUB, hubNumber),
      slot_number,
      allocation_type,
      allowed_vehicle_type: 'E_MOTORCYCLE',
      status: OCCUPIED_SLOTS.has(slot_number) ? 'OCCUPIED' : 'AVAILABLE',
    };
  }),
);

// One charging point per hub, each with two connectors.
export const charging_points = hubs.map((hub, index) => ({
  id: uuid(CHARGING_POINT, index + 1),
  hub_id: hub.id,
  code: 'CP-01',
  model: 'AC Wallbox 7.4',
  max_power_kw: 7.4,
  status: 'OPERATIONAL',
}));

export const charging_connectors = charging_points.flatMap((point, index) =>
  [1, 2].map((connector_number) => ({
    id: uuid(CONNECTOR, index * 2 + connector_number),
    charging_point_id: point.id,
    parking_space_id: null,
    connector_number,
    connector_type: 'AC_STANDARD_PLUG',
    max_output_power_kw: 3.7,
    status: 'AVAILABLE',
  })),
);

const parkingSpaceId = (slotNumber) => parking_spaces.find((space) => space.slot_number === slotNumber).id;

export const vehicles = [
  { code: 'V101', type: 2, hub: 1, slot: 'P-A01', status: 'AVAILABLE', soc: 90 },
  { code: 'V102', type: 1, hub: 1, slot: 'P-A02', status: 'AVAILABLE', soc: 80 },
  { code: 'V103', type: 1, hub: 2, slot: 'P-B01', status: 'AVAILABLE', soc: 55 },
  { code: 'V104', type: 2, hub: 2, slot: 'P-B02', status: 'AVAILABLE', soc: 18 },
  { code: 'V105', type: 1, hub: 3, slot: 'P-C01', status: 'AVAILABLE', soc: 70 },
  { code: 'V106', type: 2, hub: 3, slot: 'P-C02', status: 'MAINTENANCE', soc: 40 },
].map((vehicle, index) => ({
  id: uuid(VEHICLE, index + 1),
  vehicle_type_id: uuid(VEHICLE_TYPE, vehicle.type),
  code: vehicle.code,
  plate_number: null,
  current_hub_id: uuid(HUB, vehicle.hub),
  current_parking_space_id: parkingSpaceId(vehicle.slot),
  status: vehicle.status,
  current_battery_soc: vehicle.soc,
  total_distance_km: 0,
}));

export const catalogSeed = {
  hubs,
  vehicle_types,
  vehicles,
  parking_spaces,
  charging_points,
  charging_connectors,
};

export default catalogSeed;
