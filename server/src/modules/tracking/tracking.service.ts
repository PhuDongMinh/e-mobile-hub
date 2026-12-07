import { config } from '../../core/configs/config.js';
import { publishToPeers } from '../../core/redis/peer-bus.js';
import { createIotSimulatorClient, IotSimulatorClient, LatLng } from './iot.client.js';
import { TelemetryRow, TrackingRepository, trackingRepository } from './tracking.repository.js';

export interface StartTrackingInput {
  tripId: string;
  vehicleId: string;
  startHubId: string;
  endHubId: string;
}

export interface TrackedTripDto {
  tripId: string;
  vehicleId: string;
  startHubId: string;
  endHubId: string;
  distanceM: number;
  durationS: number;
  progress: number;
  position: LatLng;
  speedKmh: number;
  batterySoc: number;
}

interface TrackedTrip extends TrackedTripDto {
  path: [number, number][];
}

/**
 * - `PENDING`: iot-simulator chưa báo `trip.started` (hoặc chuyến không được theo dõi).
 * - `MOVING`: xe đang chạy trên tuyến.
 * - `ARRIVED`: iot-simulator đã báo `trip.arrived`, sinh viên được phép trả xe.
 */
export type TripTrackingState = 'PENDING' | 'MOVING' | 'ARRIVED';

export interface TripStatusDto {
  tripId: string;
  state: TripTrackingState;
  progress: number;
  arrivedAt: string | null;
}

/** Số chuyến đã tới nơi được nhớ lại; vượt quá thì quên chuyến cũ nhất. */
const MAX_ARRIVED = 10_000;

export interface IngestResult {
  accepted: number;
  rejected: number;
}

interface TrackingDeps {
  repo?: TrackingRepository;
  iot?: IotSimulatorClient;
  /** Gửi lô event đã ingest sang các backend khác; mặc định dùng peer-bus qua Redis Pub/Sub. */
  publish?: (events: unknown[]) => void;
}

/** Kênh peer-bus đồng bộ event tracking giữa các backend. */
export const TRACKING_PEER_CHANNEL = 'tracking.ingest';

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Phía backend của luồng IoT:
 * - `dispatch`: khi xe được lấy, báo cho iot-simulator bắt đầu phát dữ liệu (bước 2 trên sơ đồ).
 * - `ingest`: nhận dữ liệu vị trí do fake-azure chuyển về, lưu DB và giữ trạng thái mới nhất cho dashboard (bước 4–5).
 */
export class TrackingService {
  private readonly active = new Map<string, TrackedTrip>();
  /** tripId → thời điểm iot-simulator báo tới nơi. */
  private readonly arrived = new Map<string, string>();
  private readonly repo: TrackingRepository;
  private readonly iot: IotSimulatorClient;
  private readonly publish: (events: unknown[]) => void;

  constructor(deps: TrackingDeps = {}) {
    this.repo = deps.repo ?? trackingRepository;
    this.iot = deps.iot ?? createIotSimulatorClient(config.tracking.iotSimulatorUrl);
    this.publish = deps.publish ?? ((events) => publishToPeers(TRACKING_PEER_CHANNEL, events));
  }

  async dispatch(input: StartTrackingInput): Promise<void> {
    const [vehicle, from, to] = await Promise.all([
      this.repo.getVehicle(input.vehicleId),
      this.repo.getHubLocation(input.startHubId),
      this.repo.getHubLocation(input.endHubId),
    ]);
    if (!vehicle) throw new Error(`vehicle ${input.vehicleId} not found`);
    if (!from) throw new Error(`hub ${input.startHubId} not found`);
    if (!to) throw new Error(`hub ${input.endHubId} not found`);

    await this.iot.pickedUp({ ...input, from, to, batterySoc: vehicle.batterySoc, maxRangeKm: vehicle.maxRangeKm });
  }

  /**
   * Xử lý một lô event theo đúng thứ tự; event sai định dạng bị bỏ qua và được đếm vào `rejected`.
   * Lô event được gửi sang các backend khác (qua Redis) để trạng thái trong RAM giống nhau;
   * chỉ backend nhận request mới ghi DB.
   */
  async ingest(events: unknown[]): Promise<IngestResult> {
    const { rows, rejected } = this.applyEvents(events);
    if (events.length > rejected) this.publish(events);
    await this.repo.insertTelemetry(rows);
    return { accepted: events.length - rejected, rejected };
  }

  /** Nhận lô event do backend khác đã ingest: chỉ cập nhật trạng thái trong RAM, không ghi DB. */
  applyPeerEvents(events: unknown): void {
    if (Array.isArray(events)) this.applyEvents(events);
  }

  private applyEvents(events: unknown[]): { rows: TelemetryRow[]; rejected: number } {
    const rows: TelemetryRow[] = [];
    let rejected = 0;

    for (const raw of events) {
      const e = (raw ?? {}) as Record<string, unknown>;
      const at = isText(e.at) ? new Date(e.at) : null;
      if (!isText(e.tripId) || !isText(e.vehicleId) || !at || Number.isNaN(at.getTime())) {
        rejected++;
        continue;
      }

      if (e.type === 'trip.started' && isText(e.startHubId) && isText(e.endHubId) && Array.isArray(e.path)) {
        this.active.set(e.tripId, {
          tripId: e.tripId,
          vehicleId: e.vehicleId,
          startHubId: e.startHubId,
          endHubId: e.endHubId,
          distanceM: isNum(e.distanceM) ? e.distanceM : 0,
          durationS: isNum(e.durationS) ? e.durationS : 0,
          path: e.path as [number, number][],
          progress: 0,
          position: { lat: Number(e.path[0]?.[0] ?? 0), lng: Number(e.path[0]?.[1] ?? 0) },
          speedKmh: 0,
          batterySoc: 0,
        });
      } else if (
        e.type === 'vehicle.telemetry' &&
        isNum(e.lat) &&
        isNum(e.lng) &&
        isNum(e.speedKmh) &&
        isNum(e.batterySoc)
      ) {
        const trip = this.active.get(e.tripId);
        if (trip) {
          trip.position = { lat: e.lat, lng: e.lng };
          trip.speedKmh = e.speedKmh;
          trip.batterySoc = e.batterySoc;
          if (isNum(e.progress)) trip.progress = e.progress;
        }
        rows.push({
          vehicleId: e.vehicleId,
          tripId: e.tripId,
          timestamp: at,
          latitude: e.lat,
          longitude: e.lng,
          speedKmh: e.speedKmh,
          currentBatterySoc: e.batterySoc,
        });
      } else if (e.type === 'trip.arrived') {
        this.active.delete(e.tripId);
        this.arrived.set(e.tripId, at.toISOString());
        if (this.arrived.size > MAX_ARRIVED) this.arrived.delete(this.arrived.keys().next().value!);
      } else {
        rejected++;
      }
    }

    return { rows, rejected };
  }

  list(): TrackedTripDto[] {
    return [...this.active.values()].map(({ path: _path, ...dto }) => ({ ...dto, position: { ...dto.position } }));
  }

  /** Trạng thái theo dõi của một chuyến; student agent hỏi API này để biết khi nào được trả xe. */
  getStatus(tripId: string): TripStatusDto {
    const arrivedAt = this.arrived.get(tripId);
    if (arrivedAt) return { tripId, state: 'ARRIVED', progress: 1, arrivedAt };
    const trip = this.active.get(tripId);
    if (trip) return { tripId, state: 'MOVING', progress: trip.progress, arrivedAt: null };
    return { tripId, state: 'PENDING', progress: 0, arrivedAt: null };
  }

  /** Toàn bộ tuyến của một chuyến đang chạy, dạng [[lat, lng], ...] để vẽ lên bản đồ. */
  getPath(tripId: string): [number, number][] | null {
    return this.active.get(tripId)?.path ?? null;
  }
}

export const trackingService = new TrackingService();
export default trackingService;
