/**
 * Event mà thiết bị IoT trên xe gửi lên fake-azure, rồi fake-azure chuyển nguyên vẹn về backend
 * (POST /api/v1/tracking/ingest). Mọi event đều có `type`, `tripId`, `vehicleId` và `at` (ISO time).
 */

export interface TripStartedEvent {
  type: 'trip.started';
  tripId: string;
  vehicleId: string;
  at: string;
  startHubId: string;
  endHubId: string;
  distanceM: number;
  durationS: number;
  /** Toàn bộ tuyến OSRM dạng [[lat, lng], ...]. */
  path: [number, number][];
}

export interface VehicleTelemetryEvent {
  type: 'vehicle.telemetry';
  tripId: string;
  vehicleId: string;
  at: string;
  lat: number;
  lng: number;
  speedKmh: number;
  batterySoc: number;
  /** Tỉ lệ quãng đường đã đi, 0..1. */
  progress: number;
}

export interface TripArrivedEvent {
  type: 'trip.arrived';
  tripId: string;
  vehicleId: string;
  at: string;
}

/** Khóa xe đổi trạng thái: mở khóa khi lấy xe (cùng `trip.started`), khóa lại khi tới nơi (cùng `trip.arrived`). */
export interface VehicleLockEvent {
  type: 'vehicle.lock';
  tripId: string;
  vehicleId: string;
  at: string;
  isLocked: boolean;
}

export type IotEvent = TripStartedEvent | VehicleTelemetryEvent | VehicleLockEvent | TripArrivedEvent;

/** Gửi một lô event đi; reject khi đích không nhận. */
export type Publish = (events: IotEvent[]) => Promise<void>;
