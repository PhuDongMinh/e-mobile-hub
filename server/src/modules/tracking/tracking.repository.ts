import { prisma } from '../../core/database/prisma.js';
import type { LatLng } from './iot.client.js';

export interface VehicleInfo {
  batterySoc: number;
  maxRangeKm: number;
}

export interface TelemetryRow {
  vehicleId: string;
  tripId: string;
  timestamp: Date;
  latitude: number;
  longitude: number;
  speedKmh: number;
  currentBatterySoc: number;
}

export interface TrackingRepository {
  getVehicle(vehicleId: string): Promise<VehicleInfo | null>;
  getHubLocation(hubId: string): Promise<LatLng | null>;
  insertTelemetry(rows: TelemetryRow[]): Promise<void>;
  /** Cập nhật trạng thái khóa hiện tại của xe theo event vehicle.lock. */
  setVehicleLock(vehicleId: string, isLocked: boolean): Promise<void>;
}

export class PrismaTrackingRepository implements TrackingRepository {
  async getVehicle(vehicleId: string): Promise<VehicleInfo | null> {
    const vehicle = await prisma.vehicle.findUnique({
      where: { id: vehicleId },
      select: { currentBatterySoc: true, vehicleType: { select: { maxRangeKm: true } } },
    });
    if (!vehicle) return null;
    return { batterySoc: vehicle.currentBatterySoc, maxRangeKm: vehicle.vehicleType.maxRangeKm };
  }

  async getHubLocation(hubId: string): Promise<LatLng | null> {
    const hub = await prisma.hub.findUnique({
      where: { id: hubId },
      select: { latitude: true, longitude: true },
    });
    return hub ? { lat: hub.latitude, lng: hub.longitude } : null;
  }

  async insertTelemetry(rows: TelemetryRow[]): Promise<void> {
    if (!rows.length) return;
    // Ghi tất cả xe của một tick trong 1 câu INSERT
    await prisma.vehicleTelemetryLog.createMany({ data: rows });
  }

  async setVehicleLock(vehicleId: string, isLocked: boolean): Promise<void> {
    // updateMany để xe không tồn tại không làm hỏng cả lô event
    await prisma.vehicle.updateMany({ where: { id: vehicleId }, data: { isLocked } });
  }
}

export const trackingRepository = new PrismaTrackingRepository();
export default trackingRepository;
