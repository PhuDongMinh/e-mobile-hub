import {
  ChargingPointStatus,
  IncidentStatus,
  ParkingSpaceStatus,
  Role,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { DashboardRepository, dashboardRepository as defaultRepo } from './dashboard.repository.js';
import { HubActivitySummaryDto, NetworkOverviewDto } from './dashboard.dto.js';

const PARKING_USED = [ParkingSpaceStatus.OCCUPIED, ParkingSpaceStatus.RESERVED];
const CHARGING_DOWN = [ChargingPointStatus.FAULTED, ChargingPointStatus.OFFLINE, ChargingPointStatus.MAINTENANCE];
const INCIDENT_CLOSED = [IncidentStatus.CLOSED, IncidentStatus.REJECTED];

function groupByHub<T>(items: T[], getHubId: (item: T) => string | null | undefined): Map<string, T[]> {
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
  constructor(private readonly repo: DashboardRepository = defaultRepo) {}

  async getNetworkOverview(): Promise<NetworkOverviewDto> {
    const hubs = this.repo.getHubs();
    const vehicles = this.repo.getVehicles();

    const vehiclesByHub = groupByHub(vehicles, (v) => v.currentHubId);
    const parkingByHub = groupByHub(this.repo.getParkingSpaces(), (p) => p.hubId);
    const chargingByHub = groupByHub(this.repo.getChargingPoints(), (c) => c.hubId);
    const incidentsByHub = groupByHub(this.repo.getIncidents(), (i) => i.hubId);
    const operatorByHub = new Map(
      this.repo
        .getUsers()
        .filter((u) => u.role === Role.HUB_OPERATOR && u.managedHubId)
        .map((u) => [u.managedHubId as string, u.fullName]),
    );

    const summaries: HubActivitySummaryDto[] = hubs.map((hub) => {
      const hubVehicles = vehiclesByHub.get(hub.id) ?? [];
      const hubParking = parkingByHub.get(hub.id) ?? [];
      const hubCharging = chargingByHub.get(hub.id) ?? [];
      const hubIncidents = incidentsByHub.get(hub.id) ?? [];

      return {
        hubId: hub.id,
        name: hub.name,
        status: hub.status,
        vehiclesAvailable: hubVehicles.filter((v) => v.status === VehicleStatus.AVAILABLE).length,
        totalVehiclesLimit: hub.totalParkingCapacity,
        parkingUsed: hubParking.filter((p) => PARKING_USED.includes(p.status)).length,
        parkingTotal: hubParking.length,
        chargingOnline: hubCharging.filter((c) => !CHARGING_DOWN.includes(c.status)).length,
        chargingTotal: hubCharging.length,
        openIncidentsCount: hubIncidents.filter((i) => !INCIDENT_CLOSED.includes(i.status)).length,
        hubOperatorName: operatorByHub.get(hub.id) ?? null,
      };
    });

    return {
      totalHubs: hubs.length,
      totalSharedVehicles: vehicles.length,
      totalParkingSpaces: summaries.reduce((sum, h) => sum + h.parkingTotal, 0),
      totalChargingPoints: summaries.reduce((sum, h) => sum + h.chargingTotal, 0),
      hubs: summaries,
    };
  }
}

export const dashboardService = new DashboardService();
export default dashboardService;
