import { prisma } from '../../core/database/prisma.js';

export class DashboardRepository {
  getHubsWithResources() {
    return prisma.hub.findMany({
      orderBy: { name: 'asc' },
      include: {
        vehicles: { select: { status: true } },
        parkingSpaces: { select: { status: true } },
        chargingPoints: { select: { status: true } },
        incidents: { select: { status: true } },
        managers: {
          where: { role: 'HUB_OPERATOR' },
          select: { fullName: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  }

  countVehicles() {
    return prisma.vehicle.count();
  }
}

export const dashboardRepository = new DashboardRepository();
export default dashboardRepository;
