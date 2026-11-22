import type { Prisma } from '../../src/generated/prisma/index.js';

// Explicit seed records. Edit this file, then run the database seed to apply changes.
export const MAINTENANCE_TEAMS: Array<Prisma.MaintenanceTeamUncheckedCreateInput> = [
  {
    id: 'TEAM-B',
    name: 'Field Maintenance B',
    hubIds: ['hub-1', 'hub-2', 'hub-3', 'hub-4', 'hub-5', 'hub-6', 'hub-7', 'hub-8'],
    memberIds: ['user-maintenance-1'],
  },
];
