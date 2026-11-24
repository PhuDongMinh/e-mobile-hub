import {
  ChargingPointStatus,
  IncidentStatus,
  ParkingSpaceStatus,
  Role,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import {
  IDashboardRepository,
  dashboardPrismaRepository as defaultRepo,
} from './dashboard.repository.js';
import { HubActivitySummaryDto, NetworkOverviewDto } from './dashboard.dto.js';

const PARKING_USED = [ParkingSpaceStatus.OCCUPIED, ParkingSpaceStatus.RESERVED];
const CHARGING_DOWN = [
  ChargingPointStatus.FAULTED,
  ChargingPointStatus.OFFLINE,
  ChargingPointStatus.MAINTENANCE,
];
const INCIDENT_CLOSED = [
  IncidentStatus.RESOLVED,
  IncidentStatus.CLOSED,
  IncidentStatus.REJECTED,
];

function formatHubCode(hubId: string, index: number): string {
  const match = /^hub-(\d+)$/i.exec(hubId);
  if (match) return `HUB-${String(Number(match[1])).padStart(2, '0')}`;
  if (/^HUB-\d+$/i.test(hubId)) return hubId.toUpperCase();
  return `HUB-${String(index + 1).padStart(2, '0')}`;
}

function groupByHub<T>(
  items: T[],
  getHubId: (item: T) => string | null | undefined
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const hubId = getHubId(item);
    if (!hubId) continue;
    const list = map.get(hubId) ?? [];
    list.push(item);
    map.set(hubId, list);
  }
  return map;
}

export class DashboardService {
  constructor(private readonly repo: IDashboardRepository = defaultRepo) {}

  async getNetworkOverview(): Promise<NetworkOverviewDto> {
    // CHANGED: Load live dashboard counts asynchronously from PostgreSQL via IDashboardRepository
    const [hubs, vehicles, parkingSpaces, chargingPoints, incidents, users] =
      await Promise.all([
        this.repo.getHubs(),
        this.repo.getVehicles(),
        this.repo.getParkingSpaces(),
        this.repo.getChargingPoints(),
        this.repo.getIncidents(),
        this.repo.getUsers(),
      ]);

    const vehiclesByHub = groupByHub(vehicles, (v) => v.currentHubId);
    const parkingByHub = groupByHub(parkingSpaces, (p) => p.hubId);
    const chargingByHub = groupByHub(chargingPoints, (c) => c.hubId);
    const incidentsByHub = groupByHub(incidents, (i) => i.hubId);
    const operatorByHub = new Map(
      users
        .filter((u) => u.role === Role.HUB_OPERATOR && u.managedHubId)
        .map((u) => [u.managedHubId as string, u.fullName])
    );

    const summaries: HubActivitySummaryDto[] = hubs.map((hub, idx) => {
      const hubVehicles = vehiclesByHub.get(hub.id) ?? [];
      const hubParking = parkingByHub.get(hub.id) ?? [];
      const hubCharging = chargingByHub.get(hub.id) ?? [];
      const hubIncidents = incidentsByHub.get(hub.id) ?? [];

      return {
        hubId: hub.id,
        hubCode: formatHubCode(hub.id, idx),
        name: hub.name,
        status: hub.status,
        vehiclesAvailable: hubVehicles.filter(
          (v) => v.status === VehicleStatus.AVAILABLE
        ).length,
        totalVehiclesAtHub: hubVehicles.length,
        totalVehiclesLimit: hub.totalParkingCapacity,
        parkingUsed: hubParking.filter((p) => PARKING_USED.includes(p.status))
          .length,
        parkingTotal: hubParking.length,
        chargingOnline: hubCharging.filter(
          (c) => !CHARGING_DOWN.includes(c.status)
        ).length,
        chargingTotal: hubCharging.length,
        openIncidentsCount: hubIncidents.filter(
          (i) => !INCIDENT_CLOSED.includes(i.status)
        ).length,
        hubOperatorName: operatorByHub.get(hub.id) ?? null,
      };
    });

    return {
      totalHubs: hubs.length,
      totalSharedVehicles: vehicles.length,
      totalAvailableVehicles: summaries.reduce(
        (sum, h) => sum + h.vehiclesAvailable,
        0
      ),
      totalParkingSpaces: summaries.reduce((sum, h) => sum + h.parkingTotal, 0),
      totalChargingPoints: summaries.reduce(
        (sum, h) => sum + h.chargingTotal,
        0
      ),
      hubs: summaries,
    };
  }
}

export const dashboardService = new DashboardService();
export default dashboardService;
