import { ROLES } from '@e-mobile-hub/shared/constants';

export const demoUsers = [
  { id: 'user-student-1', name: 'Student Demo', role: ROLES.STUDENT, hubId: null },
  { id: 'user-system-operator-1', name: 'System Operator Demo', role: ROLES.SYSTEM_OPERATOR, hubId: null },
  { id: 'user-hub-operator-1', name: 'Hub Operator Demo', role: ROLES.HUB_OPERATOR, hubId: 'hub-1' },
  { id: 'user-maintenance-1', name: 'Maintenance Demo', role: ROLES.MAINTENANCE, hubId: null },
];

export const demoHubs = [
  { id: 'hub-1', name: 'Central Hub', region: 'North', totalSlots: 24, occupiedSlots: 10 },
  { id: 'hub-2', name: 'Harbor Hub', region: 'East', totalSlots: 18, occupiedSlots: 6 },
  { id: 'hub-3', name: 'Campus Hub', region: 'West', totalSlots: 20, occupiedSlots: 8 },
];

export const demoVehicles = [
  { id: 'vehicle-1', type: 'e-scooter', status: 'available', hubId: 'hub-1', battery: 92 },
  { id: 'vehicle-2', type: 'e-bike', status: 'reserved', hubId: 'hub-1', battery: 77 },
  { id: 'vehicle-3', type: 'ev-car', status: 'charging', hubId: 'hub-2', battery: 41 },
  { id: 'vehicle-4', type: 'e-scooter', status: 'maintenance', hubId: 'hub-3', battery: 58 },
];

export const demoReservations = [
  { id: 'reservation-1', userId: 'user-student-1', vehicleId: 'vehicle-2', hubId: 'hub-1', status: 'active' },
  { id: 'reservation-2', userId: 'user-student-1', vehicleId: null, hubId: 'hub-3', status: 'pending' },
];

export const demoParking = [
  { id: 'parking-1', hubId: 'hub-1', slotNumber: 'A-01', status: 'available' },
  { id: 'parking-2', hubId: 'hub-2', slotNumber: 'B-04', status: 'occupied' },
  { id: 'parking-3', hubId: 'hub-3', slotNumber: 'C-08', status: 'reserved' },
];

export const demoCharging = [
  { id: 'charging-1', stationId: 'station-1', hubId: 'hub-1', status: 'available' },
  { id: 'charging-2', stationId: 'station-2', hubId: 'hub-2', status: 'in-use' },
];

export const demoIncidents = [
  { id: 'incident-1', title: 'Charging station fault', hubId: 'hub-2', status: 'open', severity: 'medium' },
  { id: 'incident-2', title: 'Docking issue', hubId: 'hub-1', status: 'investigating', severity: 'low' },
];

export const demoMaintenance = [
  { id: 'task-1', vehicleId: 'vehicle-4', assigneeId: 'user-maintenance-1', status: 'assigned', priority: 'medium' },
  { id: 'task-2', vehicleId: 'vehicle-1', assigneeId: 'user-maintenance-1', status: 'in-progress', priority: 'high' },
];

export const mockSeed = {
  users: demoUsers,
  hubs: demoHubs,
  vehicles: demoVehicles,
  reservations: demoReservations,
  parking: demoParking,
  charging: demoCharging,
  incidents: demoIncidents,
  maintenance: demoMaintenance,
};

export default mockSeed;
