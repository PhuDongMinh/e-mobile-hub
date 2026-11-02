import { ChargingPoint, ChargingSession } from '../charging.model.js';
import { ChargingPointStatus, ChargingSessionStatus } from '@e-mobile-hub/shared/domain/enum';
import { Hub } from '../../hubs/hub.model.js';

export interface IChargingRepository {
  listChargersByHub(hubId: string): Promise<ChargingPoint[]>;
  findChargerById(chargerId: string): Promise<ChargingPoint | null>;
  updateChargerStatus(chargerId: string, status: ChargingPointStatus): Promise<ChargingPoint | null>;
  findHubById(hubId: string): Promise<Hub | null>;
  listHubs(): Promise<Hub[]>;
  findActiveSessionByVehicle(vehicleLabel: string, bookingCode?: string | null): Promise<ChargingSession | null>;
  findActiveSessionsByHub(hubId: string): Promise<ChargingSession[]>;
  findActiveSessions(): Promise<ChargingSession[]>;
  findSessionById(sessionId: string): Promise<ChargingSession | null>;
  createSession(session: ChargingSession): Promise<ChargingSession>;
  updateSession(session: ChargingSession): Promise<ChargingSession>;
  listSessionsByUser(userId: string): Promise<ChargingSession[]>;
  listSessions(filter?: {
    userId?: string | undefined;
    hubId?: string | undefined;
    status?: ChargingSessionStatus | undefined;
  }): Promise<ChargingSession[]>;
  listAllChargers(): Promise<ChargingPoint[]>;
}
