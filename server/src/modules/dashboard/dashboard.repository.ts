import prisma from '../../core/database/prisma.js';
import {
  toChargingPointModel,
  toHubModel,
  toParkingSpaceModel,
  toUserModel,
  toVehicleModel,
} from '../../core/database/prisma-mappers.js';
import state from '../../state/memory/state.js';
import { ChargingPoint } from '../charging/charging.model.js';
import { Hub } from '../hubs/hub.model.js';
import { Incident } from '../incidents/incident.model.js';
import { ParkingSpace } from '../parking/parking.model.js';
import { User } from '../users/user.model.js';
import { Vehicle } from '../vehicles/vehicle.model.js';
import {
  IncidentSeverity,
  IncidentStatus,
  IncidentTargetType,
} from '@e-mobile-hub/shared/domain/enum';

export interface IDashboardRepository {
  getHubs(): Promise<Hub[]>;
  getVehicles(): Promise<Vehicle[]>;
  getParkingSpaces(): Promise<ParkingSpace[]>;
  getChargingPoints(): Promise<ChargingPoint[]>;
  getIncidents(): Promise<Incident[]>;
  getUsers(): Promise<User[]>;
}

export class DashboardPrismaRepository implements IDashboardRepository {
  async getHubs(): Promise<Hub[]> {
    const rows = await prisma.hub.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toHubModel);
  }

  async getVehicles(): Promise<Vehicle[]> {
    const rows = await prisma.vehicle.findMany({ orderBy: { code: 'asc' } });
    return rows.map(toVehicleModel);
  }

  async getParkingSpaces(): Promise<ParkingSpace[]> {
    const rows = await prisma.parkingSpace.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toParkingSpaceModel);
  }

  async getChargingPoints(): Promise<ChargingPoint[]> {
    const rows = await prisma.chargingPoint.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toChargingPointModel);
  }

  async getIncidents(): Promise<Incident[]> {
    const rows = await prisma.incident.findMany({
      orderBy: { reportedAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      reporterId: row.reporterId,
      hubId: row.hubId,
      targetType: row.targetType as IncidentTargetType,
      vehicleId: row.vehicleId ?? null,
      chargingPointId: row.chargingPointId ?? null,
      parkingSpaceId: row.parkingSpaceId ?? null,
      title: row.title,
      description: row.description,
      severity: row.severity as IncidentSeverity,
      status: row.status as IncidentStatus,
      reportedAt: row.reportedAt,
      resolvedAt: row.resolvedAt ?? null,
      resolutionResult: row.resolutionResult ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  async getUsers(): Promise<User[]> {
    const rows = await prisma.user.findMany({ orderBy: { id: 'asc' } });
    return rows.map(toUserModel);
  }
}

export class DashboardMockRepository implements IDashboardRepository {
  async getHubs(): Promise<Hub[]> {
    return state.hubs;
  }

  async getVehicles(): Promise<Vehicle[]> {
    return state.vehicles;
  }

  async getParkingSpaces(): Promise<ParkingSpace[]> {
    return state.parkingSpaces;
  }

  async getChargingPoints(): Promise<ChargingPoint[]> {
    return state.chargingPoints;
  }

  async getIncidents(): Promise<Incident[]> {
    return state.incidents;
  }

  async getUsers(): Promise<User[]> {
    return state.users;
  }
}

export const dashboardPrismaRepository = new DashboardPrismaRepository();
export const dashboardRepository = dashboardPrismaRepository;
export default dashboardPrismaRepository;
