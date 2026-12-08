import type { FetchRoute } from './osrm.client.ts';
import type { IotEvent, Publish, VehicleLockEvent, VehicleTelemetryEvent } from './events.ts';
import { type LatLng, pointAt, type Route } from './geo.ts';

/** Lệnh "picked up" backend gửi sang: xe nào, đi từ đâu tới đâu, pin đang bao nhiêu. */
export interface StartTripInput {
  tripId: string;
  vehicleId: string;
  startHubId: string;
  endHubId: string;
  from: LatLng;
  to: LatLng;
  batterySoc: number;
  maxRangeKm: number;
}

export interface SimulatedTripDto {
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

interface ActiveTrip {
  input: StartTripInput;
  route: Route;
  startedAt: number;
  /** % pin mất cho mỗi mét. */
  socPerMeter: number;
  traveledM: number;
  simS: number;
  position: LatLng;
  speedKmh: number;
  batterySoc: number;
}

export class DuplicateTripError extends Error {}

export interface SimulatorDeps {
  fetchRoute: FetchRoute;
  publish: Publish;
  speedFactor?: number;
  now?: () => number;
}

/** Mô phỏng thiết bị IoT gắn trên xe: chạy theo tuyến OSRM và định kỳ phát vị trí, tốc độ, pin. */
export class VehicleSimulator {
  private readonly active = new Map<string, ActiveTrip>();
  private readonly pending = new Set<string>();
  private readonly fetchRoute: FetchRoute;
  private readonly publish: Publish;
  private readonly speedFactor: number;
  private readonly now: () => number;
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  constructor(deps: SimulatorDeps) {
    this.fetchRoute = deps.fetchRoute;
    this.publish = deps.publish;
    this.speedFactor = deps.speedFactor ?? 1;
    this.now = deps.now ?? Date.now;
  }

  async start(input: StartTripInput): Promise<SimulatedTripDto> {
    const { tripId } = input;
    if (this.active.has(tripId) || this.pending.has(tripId)) {
      throw new DuplicateTripError(`trip ${tripId} is already simulated`);
    }

    this.pending.add(tripId);
    try {
      const route = await this.fetchRoute(input.from, input.to);
      const startedAt = this.now();
      const trip: ActiveTrip = {
        input,
        route,
        startedAt,
        socPerMeter: input.maxRangeKm > 0 ? 100 / (input.maxRangeKm * 1000) : 0,
        traveledM: 0,
        simS: 0,
        position: pointAt(route, 0),
        speedKmh: 0,
        batterySoc: input.batterySoc,
      };

      const at = new Date(startedAt).toISOString();
      await this.publish([
        {
          type: 'trip.started',
          tripId,
          vehicleId: input.vehicleId,
          at,
          startHubId: input.startHubId,
          endHubId: input.endHubId,
          distanceM: Math.round(route.distanceM),
          durationS: Math.round(route.durationS),
          path: route.points.map((p) => [p.lat, p.lng]),
        },
        this.lockOf(trip, at, false),
        this.telemetryOf(trip, at),
      ]);
      this.active.set(tripId, trip);
      return this.toDto(trip);
    } finally {
      this.pending.delete(tripId);
    }
  }

  /** Cho mọi xe tiến thêm theo thời gian đã trôi rồi phát 1 lô event; xe tới nơi phát thêm `trip.arrived`. */
  async tick(): Promise<{ sent: number; arrived: string[] }> {
    const now = this.now();
    const at = new Date(now).toISOString();
    const events: IotEvent[] = [];
    const arrived: string[] = [];

    for (const trip of this.active.values()) {
      const { route } = trip;
      const simS = ((now - trip.startedAt) / 1000) * this.speedFactor;
      const fraction = route.durationS > 0 ? Math.min(1, simS / route.durationS) : 1;
      const traveledM = fraction * route.distanceM;
      const dt = simS - trip.simS;

      trip.speedKmh =
        fraction >= 1 || dt <= 0 ? 0 : Math.round(((traveledM - trip.traveledM) / dt) * 3.6 * 10) / 10;
      trip.position = pointAt(route, traveledM);
      trip.batterySoc = Math.max(0, Math.round((trip.input.batterySoc - traveledM * trip.socPerMeter) * 100) / 100);
      trip.traveledM = traveledM;
      trip.simS = simS;

      events.push(this.telemetryOf(trip, at));
      if (fraction >= 1) {
        // Khóa xe trước khi báo tới nơi để backend lưu trạng thái khóa trước khi công bố ARRIVED
        events.push(this.lockOf(trip, at, true));
        events.push({ type: 'trip.arrived', tripId: trip.input.tripId, vehicleId: trip.input.vehicleId, at });
        arrived.push(trip.input.tripId);
      }
    }

    if (events.length) await this.publish(events);
    for (const id of arrived) this.active.delete(id);
    return { sent: events.length, arrived };
  }

  list(): SimulatedTripDto[] {
    return [...this.active.values()].map((trip) => this.toDto(trip));
  }

  startTicker(intervalMs: number): void {
    if (this.timer) return;
    this.timer = setInterval(async () => {
      if (this.ticking) return;
      this.ticking = true;
      try {
        const { arrived } = await this.tick();
        for (const id of arrived) console.log(`[iot] trip ${id} arrived`);
      } catch (err) {
        console.error(`[iot] tick failed: ${err instanceof Error ? err.message : err}`);
      } finally {
        this.ticking = false;
      }
    }, intervalMs);
  }

  stopTicker(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private telemetryOf(trip: ActiveTrip, at: string): VehicleTelemetryEvent {
    return {
      type: 'vehicle.telemetry',
      tripId: trip.input.tripId,
      vehicleId: trip.input.vehicleId,
      at,
      lat: trip.position.lat,
      lng: trip.position.lng,
      speedKmh: trip.speedKmh,
      batterySoc: trip.batterySoc,
      progress: this.progressOf(trip),
    };
  }

  private lockOf(trip: ActiveTrip, at: string, isLocked: boolean): VehicleLockEvent {
    return { type: 'vehicle.lock', tripId: trip.input.tripId, vehicleId: trip.input.vehicleId, at, isLocked };
  }

  private progressOf(trip: ActiveTrip): number {
    return trip.route.distanceM === 0 ? 1 : Math.min(1, trip.traveledM / trip.route.distanceM);
  }

  private toDto(trip: ActiveTrip): SimulatedTripDto {
    return {
      tripId: trip.input.tripId,
      vehicleId: trip.input.vehicleId,
      startHubId: trip.input.startHubId,
      endHubId: trip.input.endHubId,
      distanceM: Math.round(trip.route.distanceM),
      durationS: Math.round(trip.route.durationS),
      progress: this.progressOf(trip),
      position: trip.position,
      speedKmh: trip.speedKmh,
      batterySoc: trip.batterySoc,
    };
  }
}
