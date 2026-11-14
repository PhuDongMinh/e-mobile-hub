import { DashboardRepository, dashboardRepository as defaultRepo } from './dashboard.repository.js';
import { HubActivitySummaryDto, NetworkOverviewDto } from './dashboard.dto.js';

export class DashboardService {
  constructor(private readonly repo: DashboardRepository = defaultRepo) {}

  async getNetworkOverview(): Promise<NetworkOverviewDto> {
    const [hubs, totalSharedVehicles] = await Promise.all([
      this.repo.getHubsWithResources(),
      this.repo.countVehicles(),
    ]);

    const summaries: HubActivitySummaryDto[] = hubs.map((hub) => ({
      hubId: hub.id,
      name: hub.name,
      status: hub.status,
      vehiclesAvailable: hub.vehicles.filter((v) => v.status === 'AVAILABLE').length,
      totalVehiclesLimit: hub.totalParkingCapacity,
      parkingUsed: hub.parkingSpaces.filter((p) => p.status === 'OCCUPIED' || p.status === 'RESERVED').length,
      parkingTotal: hub.parkingSpaces.length,
      chargingOnline: hub.chargingPoints.filter(
        (c) => c.status !== 'FAULTED' && c.status !== 'OFFLINE' && c.status !== 'MAINTENANCE',
      ).length,
      chargingTotal: hub.chargingPoints.length,
      openIncidentsCount: hub.incidents.filter((i) => i.status !== 'CLOSED' && i.status !== 'REJECTED').length,
      hubOperatorName: hub.managers[0]?.fullName ?? null,
    }));

    return {
      totalHubs: hubs.length,
      totalSharedVehicles,
      totalParkingSpaces: summaries.reduce((sum, h) => sum + h.parkingTotal, 0),
      totalChargingPoints: summaries.reduce((sum, h) => sum + h.chargingTotal, 0),
      hubs: summaries,
    };
  }
}

export const dashboardService = new DashboardService();
export default dashboardService;
