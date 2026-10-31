import {
  IncidentSeverity,
  IncidentStatus,
  IncidentTargetType,
  MaintenanceBlockReason,
  MaintenanceTaskStatus as S,
  Role,
} from '@e-mobile-hub/shared/domain/enum';
import { Incident } from '../modules/incidents/incident.model.js';
import { MaintenanceTask, MaintenanceTaskActivity, MaintenanceTeam } from '../modules/maintenance/maintenance.model.js';

// Demo repair tasks for the maintenance technician (UI-17 / UI-18): three waiting, three in progress
// (accepted, working, blocked) and three completed in the last week, plus one older than 7 days
// that the Completed tab must hide. Times are relative to server start so "today" always looks fresh.
const TECH = { id: 'user-maintenance-1', name: 'Maintenance Demo' };
const SYSOP = { id: 'user-system-operator-1', name: 'System Operator Demo' };

const now = Date.now();
const ago = (hours: number, minutes = 0) => new Date(now - (hours * 60 + minutes) * 60 * 1000);
const day = 24;

interface SeedSpec {
  n: number; // TASK-00n / IR-20nn
  title: string;
  description: string;
  hubId: string;
  severity: IncidentSeverity;
  targetType: IncidentTargetType;
  target: { vehicleId?: string; chargingPointId?: string; parkingSpaceId?: string };
  status: S;
  assignedAgo: number; // hours
  acceptedAgo?: number;
  startedAgo?: number;
  blockedAgo?: number;
  completedAgo?: number;
  block?: { reason: MaintenanceBlockReason; note: string };
  result?: string;
  notes?: Partial<Record<'accepted' | 'started', string>>;
}

const SPECS: SeedSpec[] = [
  { n: 1, title: 'Inspect charger CP-01', description: 'Charging cable is damaged — the charger does not detect the e-bike.', hubId: 'hub-1', severity: IncidentSeverity.HIGH, targetType: IncidentTargetType.CHARGING_POINT, target: { chargingPointId: 'charging-1' }, status: S.ASSIGNED, assignedAgo: 1 },
  { n: 6, title: 'Parking sensor P-C01 not reporting', description: 'Sensor at slot P-C01 stopped sending occupancy updates.', hubId: 'hub-3', severity: IncidentSeverity.MEDIUM, targetType: IncidentTargetType.PARKING_SPACE, target: { parkingSpaceId: 'parking-9' }, status: S.ASSIGNED, assignedAgo: 1.5 },
  { n: 7, title: 'Check brake lever on e-bike EB-3050', description: 'Student reports the rear brake lever feels loose.', hubId: 'hub-3', severity: IncidentSeverity.LOW, targetType: IncidentTargetType.VEHICLE, target: { vehicleId: 'vehicle-10' }, status: S.ASSIGNED, assignedAgo: 4 },

  { n: 4, title: 'Charger CP-B01 overheating', description: 'Charger housing is hot to the touch after 10 minutes of use.', hubId: 'hub-2', severity: IncidentSeverity.CRITICAL, targetType: IncidentTargetType.CHARGING_POINT, target: { chargingPointId: 'charging-3' }, status: S.IN_PROGRESS, assignedAgo: 5, acceptedAgo: 4.8, startedAgo: 4.5, notes: { accepted: 'On my way — about 20 min.', started: 'Arrived at hub, checking the cooling fan.' } },
  { n: 5, title: 'Replace tyre on e-moped ES-1138', description: 'Front tyre is flat and the rim is scratched.', hubId: 'hub-2', severity: IncidentSeverity.MEDIUM, targetType: IncidentTargetType.VEHICLE, target: { vehicleId: 'vehicle-3' }, status: S.BLOCKED, assignedAgo: 6, acceptedAgo: 5.8, startedAgo: 5.2, blockedAgo: 4, block: { reason: MaintenanceBlockReason.MISSING_PARTS, note: 'Replacement tyre not in the van — waiting for the warehouse.' } },
  { n: 3, title: 'Reset parking barrier at entrance', description: 'Entrance barrier stays down after a valid scan.', hubId: 'hub-2', severity: IncidentSeverity.LOW, targetType: IncidentTargetType.PARKING_SPACE, target: { parkingSpaceId: 'parking-6' }, status: S.ACCEPTED, assignedAgo: 7, acceptedAgo: 6.5, notes: { accepted: 'Will go right after lunch.' } },

  { n: 2, title: 'Replace charging cable CP-02', description: 'Cable insulation is cracked near the connector.', hubId: 'hub-1', severity: IncidentSeverity.HIGH, targetType: IncidentTargetType.CHARGING_POINT, target: { chargingPointId: 'charging-2' }, status: S.COMPLETED, assignedAgo: day + 6, acceptedAgo: day + 5.5, startedAgo: day + 5, completedAgo: day + 3, result: 'Replaced the cable and tested with 2 e-bikes — both charge normally.' },
  { n: 99, title: 'Realign dock lock P-03', description: 'Dock lock does not engage on slot P-03.', hubId: 'hub-1', severity: IncidentSeverity.MEDIUM, targetType: IncidentTargetType.PARKING_SPACE, target: { parkingSpaceId: 'parking-3' }, status: S.COMPLETED, assignedAgo: day + 9, acceptedAgo: day + 8.5, startedAgo: day + 8, completedAgo: day + 7, result: 'Realigned the lock bracket; locks and releases correctly.' },
  { n: 98, title: 'Replace light at parking row B', description: 'Two ceiling lights are out above row B.', hubId: 'hub-2', severity: IncidentSeverity.LOW, targetType: IncidentTargetType.HUB_FACILITY, target: {}, status: S.COMPLETED, assignedAgo: 4 * day, acceptedAgo: 4 * day - 0.5, startedAgo: 4 * day - 1, completedAgo: 3 * day + 20, result: 'Swapped both lamps; row B is lit again.' },
  { n: 90, title: 'Tighten handlebar on e-bike EB-2099', description: 'Handlebar wobbles at speed.', hubId: 'hub-2', severity: IncidentSeverity.LOW, targetType: IncidentTargetType.VEHICLE, target: { vehicleId: 'vehicle-8' }, status: S.COMPLETED, assignedAgo: 12 * day, acceptedAgo: 12 * day - 1, startedAgo: 12 * day - 2, completedAgo: 11 * day, result: 'Tightened the stem bolt.' },
];

const code = (n: number) => `IR-20${String(n).padStart(2, '0')}`;
const taskId = (n: number) => `TASK-${String(n).padStart(3, '0')}`;

export const maintenanceIncidents: Incident[] = SPECS.map((s) => ({
  id: `incident-ir-${s.n}`,
  code: code(s.n),
  hubId: s.hubId,
  reporterId: 'user-student-1',
  assignedTo: TECH.id,
  targetType: s.targetType,
  vehicleId: s.target.vehicleId ?? null,
  chargingPointId: s.target.chargingPointId ?? null,
  parkingSpaceId: s.target.parkingSpaceId ?? null,
  title: s.title,
  description: s.description,
  images: s.severity === IncidentSeverity.LOW ? [] : [`https://picsum.photos/seed/${code(s.n)}-1/640/480`, `https://picsum.photos/seed/${code(s.n)}-2/640/480`],
  severity: s.severity,
  status:
    s.status === S.COMPLETED ? IncidentStatus.RESOLVED : s.status === S.ASSIGNED || s.status === S.ACCEPTED ? IncidentStatus.ASSIGNED : IncidentStatus.IN_PROGRESS,
  reportedAt: ago(s.assignedAgo + 0.2),
  assignedAt: ago(s.assignedAgo),
  startedAt: s.startedAgo != null ? ago(s.startedAgo) : null,
  resolvedAt: s.completedAgo != null ? ago(s.completedAgo) : null,
  resolutionResult: s.result ?? null,
  createdAt: ago(s.assignedAgo + 0.2),
  updatedAt: ago(s.completedAgo ?? s.blockedAgo ?? s.startedAgo ?? s.acceptedAgo ?? s.assignedAgo),
}));

const entry = (status: S, hoursAgo: number, actor: { id: string; name: string }, role: Role, note?: string | null): MaintenanceTaskActivity => ({
  status,
  actorId: actor.id,
  actorName: actor.name,
  actorRole: role,
  note: note ?? null,
  at: ago(hoursAgo),
});

export const maintenanceTasks: MaintenanceTask[] = SPECS.map((s) => {
  const activity: MaintenanceTaskActivity[] = [
    entry(S.ASSIGNED, s.assignedAgo, SYSOP, Role.SYSTEM_OPERATOR, `From incident ${code(s.n)} (${s.severity}). Equipment locked as Unavailable.`),
  ];
  if (s.acceptedAgo != null) activity.push(entry(S.ACCEPTED, s.acceptedAgo, TECH, Role.MAINTENANCE_STAFF, s.notes?.accepted));
  if (s.startedAgo != null) activity.push(entry(S.IN_PROGRESS, s.startedAgo, TECH, Role.MAINTENANCE_STAFF, s.notes?.started));
  if (s.blockedAgo != null) activity.push(entry(S.BLOCKED, s.blockedAgo, TECH, Role.MAINTENANCE_STAFF, s.block?.note));
  if (s.completedAgo != null) activity.push(entry(S.COMPLETED, s.completedAgo, TECH, Role.MAINTENANCE_STAFF, s.result));

  return {
    id: taskId(s.n),
    incidentId: `incident-ir-${s.n}`,
    hubId: s.hubId,
    title: s.title,
    description: s.description,
    severity: s.severity,
    status: s.status,
    assignedTo: TECH.id,
    assignedBy: SYSOP.id,
    assignedAt: ago(s.assignedAgo),
    acceptedAt: s.acceptedAgo != null ? ago(s.acceptedAgo) : null,
    startedAt: s.startedAgo != null ? ago(s.startedAgo) : null,
    completedAt: s.completedAgo != null ? ago(s.completedAgo) : null,
    block: s.block && s.blockedAgo != null ? { reason: s.block.reason, note: s.block.note, blockedAt: ago(s.blockedAgo) } : null,
    result: s.result && s.completedAgo != null ? { text: s.result, reportedBy: TECH.name, reportedAt: ago(s.completedAgo) } : null,
    activity,
    createdAt: ago(s.assignedAgo),
    updatedAt: ago(s.completedAgo ?? s.blockedAgo ?? s.startedAgo ?? s.acceptedAgo ?? s.assignedAgo),
  };
});

export const maintenanceTeams: MaintenanceTeam[] = [
  { id: 'TEAM-B', name: 'Field Maintenance B', hubIds: ['hub-1', 'hub-2', 'hub-3'], memberIds: [TECH.id] },
];
