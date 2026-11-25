import { prisma } from '../../core/database/prisma.js';
import { systemClock } from '../../core/time/system-clock.js';
import {
  ChargingPointStatus,
  ParkingSpaceStatus,
  ReservationStatus,
  ReservationType,
  SpaceAllocationType,
  VehicleCategory,
  VehicleStatus,
} from '../../generated/prisma/index.js';

export type AnalyticsRange = '24h' | '7d' | '14d' | '30d';
export type AnalyticsBucket = 'hour' | 'day' | 'week';
export type ServiceFilter = 'ALL' | 'SHARED_VEHICLE' | 'PRIVATE_PARKING' | 'PRIVATE_CHARGING';
export type CategoryFilter = 'ALL' | 'E_BIKE' | 'E_MOPED' | 'E_MOTORCYCLE';
export type SourceFilter = 'ALL' | 'LIVE_ONLY';

export interface AnalyticsQuery {
  range?: AnalyticsRange | undefined;
  bucket?: AnalyticsBucket | undefined;
  service?: ServiceFilter | undefined;
  category?: CategoryFilter | undefined;
  hubId?: string | undefined;
  source?: SourceFilter | undefined;
}

interface UnifiedDemandEvent {
  id: string;
  hubId: string;
  destinationHubId: string | null;
  serviceType: ReservationType;
  vehicleCategory: VehicleCategory;
  allocationType: SpaceAllocationType;
  chargingSource: 'SHARED_FLEET' | 'PRIVATE_EV';
  outcome: 'ACCEPTED' | 'REJECTED_RESOURCE' | 'TECHNICAL_ERROR';
  reasonCode: string | null;
  checkedIn: boolean;
  durationMinutes: number;
  chargeDurationMinutes: number;
  isSynthetic: boolean;
  timestamp: Date;
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function formatHubCode(hubId: string, index: number): string {
  const match = /^hub-(\d+)$/i.exec(hubId);
  if (match) return `HUB-${String(Number(match[1])).padStart(2, '0')}`;
  return `HUB-${String(index + 1).padStart(2, '0')}`;
}

function getMondayIndex(d: Date): number {
  const jsDay = d.getDay(); // 0 Sun .. 6 Sat
  return jsDay === 0 ? 6 : jsDay - 1; // 0 Mon .. 6 Sun
}

function rangeToMs(range: AnalyticsRange): number {
  switch (range) {
    case '24h':
      return 24 * 3600 * 1000;
    case '7d':
      return 7 * 24 * 3600 * 1000;
    case '30d':
      return 30 * 24 * 3600 * 1000;
    case '14d':
    default:
      return 14 * 24 * 3600 * 1000;
  }
}

function deterministicRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class AnalyticsService {
  private seedingPromise: Promise<void> | null = null;

  /**
   * Automatically records a demand attempt (accepted, rejected due to resource shortage, or technical error).
   */
  async recordAttempt(input: {
    hubId: string;
    destinationHubId?: string | null;
    userId?: string | null;
    serviceType: ReservationType;
    vehicleCategory?: VehicleCategory;
    allocationType?: SpaceAllocationType | null;
    chargingSource?: 'SHARED_FLEET' | 'PRIVATE_EV' | null;
    outcome: 'ACCEPTED' | 'REJECTED_RESOURCE' | 'TECHNICAL_ERROR';
    reasonCode?: string | null;
    checkedIn?: boolean;
    durationMinutes?: number;
    chargeDurationMinutes?: number;
    isSynthetic?: boolean;
    timestamp?: Date;
  }) {
    const hub = await prisma.hub.findUnique({ where: { id: input.hubId }, select: { id: true } });
    const targetHubId = hub?.id ?? 'hub-1';
    return prisma.demandAttemptLog.create({
      data: {
        hubId: targetHubId,
        destinationHubId: input.destinationHubId ?? null,
        userId: input.userId ?? null,
        serviceType: input.serviceType,
        vehicleCategory: input.vehicleCategory ?? VehicleCategory.E_BIKE,
        allocationType: input.allocationType ?? SpaceAllocationType.FLEXIBLE,
        chargingSource: input.chargingSource ?? 'PRIVATE_EV',
        outcome: input.outcome,
        reasonCode: input.reasonCode ?? null,
        checkedIn: input.checkedIn ?? input.outcome === 'ACCEPTED',
        durationMinutes: input.durationMinutes ?? (input.outcome === 'ACCEPTED' ? 45 : 0),
        chargeDurationMinutes: input.chargeDurationMinutes ?? 0,
        isSynthetic: Boolean(input.isSynthetic),
        timestamp: input.timestamp ?? systemClock.now(),
      },
    });
  }

  /**
   * Simulates a live burst of student requests (accepted + resource rejections + optional technical errors)
   * so operators can test live chart reactivity immediately.
   */
  async simulateLiveBurst(payload: {
    hubId?: string | undefined;
    serviceType?: ReservationType | undefined;
    vehicleCategory?: VehicleCategory | undefined;
    acceptedCount?: number | undefined;
    rejectedCount?: number | undefined;
    technicalErrorCount?: number | undefined;
  }) {
    const hubs = await prisma.hub.findMany({ orderBy: { id: 'asc' }, select: { id: true } });
    const validHubIds = hubs.map((h) => h.id);
    const hubId = payload.hubId && validHubIds.includes(payload.hubId) ? payload.hubId : (validHubIds[0] ?? 'hub-1');
    const otherHubs = validHubIds.filter((id) => id !== hubId);
    const serviceType = payload.serviceType ?? ReservationType.SHARED_VEHICLE;
    const category = payload.vehicleCategory ?? VehicleCategory.E_BIKE;
    const accepted = Math.min(100, Math.max(0, Number(payload.acceptedCount ?? 12)));
    const rejected = Math.min(100, Math.max(0, Number(payload.rejectedCount ?? 8)));
    const techErrors = Math.min(50, Math.max(0, Number(payload.technicalErrorCount ?? 2)));

    const now = systemClock.nowMs();
    const rows: Array<Record<string, unknown>> = [];

    for (let i = 0; i < accepted; i += 1) {
      const dest = otherHubs.length ? otherHubs[i % otherHubs.length] : null;
      const dur = serviceType === 'SHARED_VEHICLE' ? 18 + (i % 25) : serviceType === 'PRIVATE_PARKING' ? 90 + (i % 120) : 75 + (i % 60);
      const chargeDur = serviceType === 'PRIVATE_CHARGING' ? Math.round(dur * 0.72) : 0;
      rows.push({
        hubId,
        destinationHubId: serviceType === 'SHARED_VEHICLE' ? dest : null,
        serviceType,
        vehicleCategory: category,
        allocationType:
          serviceType === 'SHARED_VEHICLE'
            ? SpaceAllocationType.SHARED_ONLY
            : i % 3 === 0
              ? SpaceAllocationType.FLEXIBLE
              : SpaceAllocationType.PRIVATE_ONLY,
        chargingSource: i % 4 === 0 ? 'SHARED_FLEET' : 'PRIVATE_EV',
        outcome: 'ACCEPTED',
        reasonCode: null,
        checkedIn: i % 10 !== 0,
        durationMinutes: dur,
        chargeDurationMinutes: chargeDur,
        isSynthetic: false,
        timestamp: new Date(now - i * 45 * 1000),
      });
    }

    for (let i = 0; i < rejected; i += 1) {
      const reasonCode =
        serviceType === 'SHARED_VEHICLE'
          ? 'NO_AVAILABLE_VEHICLE'
          : serviceType === 'PRIVATE_PARKING'
            ? 'NO_PARKING_SPACE_AVAILABLE'
            : 'NO_CHARGING_PORT_AVAILABLE';
      rows.push({
        hubId,
        destinationHubId: null,
        serviceType,
        vehicleCategory: category,
        allocationType:
          serviceType === 'SHARED_VEHICLE' ? SpaceAllocationType.SHARED_ONLY : SpaceAllocationType.PRIVATE_ONLY,
        chargingSource: i % 3 === 0 ? 'SHARED_FLEET' : 'PRIVATE_EV',
        outcome: 'REJECTED_RESOURCE',
        reasonCode,
        checkedIn: false,
        durationMinutes: 0,
        chargeDurationMinutes: 0,
        isSynthetic: false,
        timestamp: new Date(now - i * 30 * 1000),
      });
    }

    for (let i = 0; i < techErrors; i += 1) {
      rows.push({
        hubId,
        destinationHubId: null,
        serviceType,
        vehicleCategory: category,
        allocationType: SpaceAllocationType.FLEXIBLE,
        chargingSource: 'PRIVATE_EV',
        outcome: 'TECHNICAL_ERROR',
        reasonCode: 'IOT_LOCK_OR_GATEWAY_TIMEOUT',
        checkedIn: false,
        durationMinutes: 0,
        chargeDurationMinutes: 0,
        isSynthetic: false,
        timestamp: new Date(now - i * 20 * 1000),
      });
    }

    if (rows.length > 0) {
      await prisma.demandAttemptLog.createMany({ data: rows as never });
    }

    return { inserted: rows.length, hubId, serviceType, vehicleCategory: category, accepted, rejected, techErrors };
  }

  /**
   * Ensures a realistic 30-day campus demand history exists in DemandAttemptLog
   * so 7d/14d/30d trends, previous-period comparison, and 7x24 heatmaps work out-of-the-box.
   */
  async ensureSyntheticHistory(forceReset = false): Promise<{ count: number }> {
    if (this.seedingPromise && !forceReset) {
      await this.seedingPromise;
      const existing = await prisma.demandAttemptLog.count({ where: { isSynthetic: true } });
      return { count: existing };
    }

    const run = async () => {
      const now = systemClock.now();
      if (forceReset) {
        await prisma.demandAttemptLog.deleteMany({ where: { isSynthetic: true } });
      } else {
        const [count, latest] = await Promise.all([
          prisma.demandAttemptLog.count({ where: { isSynthetic: true } }),
          prisma.demandAttemptLog.findFirst({
            where: { isSynthetic: true },
            orderBy: { timestamp: 'desc' },
            select: { timestamp: true },
          }),
        ]);
        const ageMs = latest ? now.getTime() - latest.timestamp.getTime() : Infinity;
        if (count >= 500 && ageMs >= 0 && ageMs <= 6 * 3600 * 1000) return;
        if (count > 0) {
          await prisma.demandAttemptLog.deleteMany({ where: { isSynthetic: true } });
        }
      }

      const hubs = await prisma.hub.findMany({ orderBy: { id: 'asc' }, select: { id: true, name: true } });
      if (!hubs.length) return;

      const rand = deterministicRand(2612026);
      const rows: Array<Record<string, unknown>> = [];

      // Hub personality profiles matching ĐHQG-HCM campus layout:
      // hub-1 Bách Khoa, hub-2 KTX B, hub-3 Ga ĐHQG (Metro), hub-4 KTX A,
      // hub-5 UIT, hub-6 IU, hub-7 USSH, hub-8 Khoa học Sức khỏe
      const hubProfiles: Record<
        string,
        { role: 'dorm' | 'metro' | 'academic'; baseScale: number; shortageBias: number; destinations: string[] }
      > = {
        'hub-1': { role: 'academic', baseScale: 1.25, shortageBias: 0.14, destinations: ['hub-3', 'hub-4', 'hub-2', 'hub-6'] },
        'hub-2': { role: 'dorm', baseScale: 1.3, shortageBias: 0.17, destinations: ['hub-1', 'hub-5', 'hub-6', 'hub-7', 'hub-3'] },
        'hub-3': { role: 'metro', baseScale: 1.45, shortageBias: 0.21, destinations: ['hub-1', 'hub-5', 'hub-6', 'hub-7', 'hub-4'] },
        'hub-4': { role: 'dorm', baseScale: 1.22, shortageBias: 0.15, destinations: ['hub-1', 'hub-5', 'hub-6', 'hub-3', 'hub-8'] },
        'hub-5': { role: 'academic', baseScale: 1.15, shortageBias: 0.13, destinations: ['hub-3', 'hub-4', 'hub-2', 'hub-7'] },
        'hub-6': { role: 'academic', baseScale: 1.0, shortageBias: 0.11, destinations: ['hub-3', 'hub-1', 'hub-4', 'hub-2'] },
        'hub-7': { role: 'academic', baseScale: 0.95, shortageBias: 0.1, destinations: ['hub-3', 'hub-2', 'hub-4', 'hub-5'] },
        'hub-8': { role: 'academic', baseScale: 0.85, shortageBias: 0.09, destinations: ['hub-4', 'hub-2', 'hub-1', 'hub-3'] },
      };

      // Generate across 28 days (daysAgo = 27 down to 0) so 14d current vs 14d previous period comparison is rich
      for (let daysAgo = 27; daysAgo >= 0; daysAgo -= 1) {
        const dayBase = new Date(now.getTime() - daysAgo * 24 * 3600 * 1000);
        const weekday = getMondayIndex(dayBase); // 0 Mon .. 6 Sun
        const isWeekend = weekday >= 5;
        // Recent 14 days have ~16% higher volume than previous 14 days to demonstrate demand growth
        const periodGrowth = daysAgo < 14 ? 1.16 : 1.0;

        for (const hub of hubs) {
          const prof = hubProfiles[hub.id] ?? {
            role: 'academic',
            baseScale: 1.0,
            shortageBias: 0.12,
            destinations: hubs.filter((h) => h.id !== hub.id).map((h) => h.id),
          };

          for (let hour = 6; hour <= 22; hour += 1) {
            // Shape hourly demand curve by hub role
            let rideWeight = 0.4;
            let parkWeight = 0.35;
            let hourIntensity = 0.4;

            if (prof.role === 'dorm') {
              // Dorms: big weekday morning ride pickups (6-9h) and evening charging/parking (18-22h)
              if (!isWeekend && hour >= 6 && hour <= 9) {
                hourIntensity = 2.1;
                rideWeight = 0.68;
                parkWeight = 0.18;
              } else if (hour >= 18 && hour <= 22) {
                hourIntensity = 1.75;
                rideWeight = 0.22;
                parkWeight = 0.36;
              } else {
                hourIntensity = isWeekend ? 0.65 : 0.55;
              }
            } else if (prof.role === 'metro') {
              // Metro station: morning arrival surge (7-9h) and late afternoon return/departure surge (16-19h)
              if (!isWeekend && ((hour >= 7 && hour <= 9) || (hour >= 16 && hour <= 19))) {
                hourIntensity = 2.35;
                rideWeight = 0.64;
                parkWeight = 0.24;
              } else {
                hourIntensity = isWeekend ? 0.75 : 0.7;
              }
            } else {
              // Academic hubs: mid-morning to afternoon parking/charging & afternoon ride departures (15-18h)
              if (!isWeekend && hour >= 8 && hour <= 11) {
                hourIntensity = 1.65;
                rideWeight = 0.32;
                parkWeight = 0.46;
              } else if (!isWeekend && hour >= 15 && hour <= 18) {
                hourIntensity = 1.85;
                rideWeight = 0.58;
                parkWeight = 0.24;
              } else {
                hourIntensity = isWeekend ? 0.4 : 0.6;
              }
            }

            const expectedEvents = prof.baseScale * periodGrowth * hourIntensity * (isWeekend ? 0.68 : 1.0);
            const count = Math.floor(expectedEvents + (rand() < expectedEvents % 1 ? 1 : 0));

            for (let k = 0; k < count; k += 1) {
              const rService = rand();
              const serviceType =
                rService < rideWeight
                  ? ReservationType.SHARED_VEHICLE
                  : rService < rideWeight + parkWeight
                    ? ReservationType.PRIVATE_PARKING
                    : ReservationType.PRIVATE_CHARGING;

              const rCat = rand();
              const vehicleCategory: VehicleCategory =
                rCat < 0.34 ? VehicleCategory.E_BIKE : rCat < 0.64 ? VehicleCategory.E_MOPED : VehicleCategory.E_MOTORCYCLE;

              const isPeakHour =
                (hour >= 7 && hour <= 9) || (hour >= 16 && hour <= 18) || (serviceType === 'PRIVATE_CHARGING' && hour >= 19);
              const rejectProb = prof.shortageBias * (isPeakHour ? 1.55 : 0.55) * (daysAgo < 14 ? 1.08 : 0.92);
              const techProb = 0.018;
              const rOut = rand();

              const outcome: 'ACCEPTED' | 'REJECTED_RESOURCE' | 'TECHNICAL_ERROR' =
                rOut < techProb
                  ? 'TECHNICAL_ERROR'
                  : rOut < techProb + rejectProb
                    ? 'REJECTED_RESOURCE'
                    : 'ACCEPTED';

              const eventTime = new Date(dayBase);
              eventTime.setHours(hour, Math.floor(rand() * 58), Math.floor(rand() * 58), 0);
              if (eventTime.getTime() > now.getTime()) continue;

              const destList = prof.destinations;
              const destinationHubId =
                serviceType === ReservationType.SHARED_VEHICLE
                  ? destList[Math.floor(rand() * destList.length)] ?? 'hub-1'
                  : null;

              const allocationType =
                serviceType === ReservationType.SHARED_VEHICLE
                  ? SpaceAllocationType.SHARED_ONLY
                  : rand() < 0.68
                    ? SpaceAllocationType.PRIVATE_ONLY
                    : SpaceAllocationType.FLEXIBLE;

              const chargingSource =
                serviceType === ReservationType.PRIVATE_CHARGING
                  ? rand() < 0.35
                    ? 'SHARED_FLEET'
                    : 'PRIVATE_EV'
                  : 'PRIVATE_EV';

              let durationMinutes = 0;
              let chargeDurationMinutes = 0;
              let checkedIn = false;

              if (outcome === 'ACCEPTED') {
                checkedIn = rand() < 0.89; // ~89% actual check-in, ~11% no-show or early cancel
                if (serviceType === ReservationType.SHARED_VEHICLE) {
                  durationMinutes = 14 + Math.floor(rand() * 28); // 14–42 min ride
                } else if (serviceType === ReservationType.PRIVATE_PARKING) {
                  durationMinutes = checkedIn ? 65 + Math.floor(rand() * 175) : 15; // 1–4 hours parking occupation
                } else {
                  durationMinutes = checkedIn ? 70 + Math.floor(rand() * 140) : 15; // total bay occupation
                  chargeDurationMinutes = checkedIn ? Math.max(25, Math.round(durationMinutes * (0.62 + rand() * 0.25))) : 0;
                }
              }

              const reasonCode =
                outcome === 'TECHNICAL_ERROR'
                  ? 'GATEWAY_OR_LOCK_TIMEOUT'
                  : outcome === 'REJECTED_RESOURCE'
                    ? serviceType === ReservationType.SHARED_VEHICLE
                      ? 'NO_AVAILABLE_VEHICLE'
                      : serviceType === ReservationType.PRIVATE_PARKING
                        ? 'NO_PARKING_SPACE_AVAILABLE'
                        : 'NO_CHARGING_PORT_AVAILABLE'
                    : null;

              rows.push({
                hubId: hub.id,
                destinationHubId,
                serviceType,
                vehicleCategory,
                allocationType,
                chargingSource,
                outcome,
                reasonCode,
                checkedIn,
                durationMinutes,
                chargeDurationMinutes,
                isSynthetic: true,
                timestamp: eventTime,
              });
            }
          }
        }
      }

      for (let offset = 0; offset < rows.length; offset += 500) {
        await prisma.demandAttemptLog.createMany({
          data: rows.slice(offset, offset + 500) as never,
        });
      }
    };

    this.seedingPromise = run().finally(() => {
      this.seedingPromise = null;
    });
    await this.seedingPromise;
    const total = await prisma.demandAttemptLog.count({ where: { isSynthetic: true } });
    return { count: total };
  }

  async clearSyntheticHistory(): Promise<{ deleted: number }> {
    const res = await prisma.demandAttemptLog.deleteMany({ where: { isSynthetic: true } });
    return { deleted: res.count };
  }

  /**
   * Main Hub Demand Analytics aggregation for System Operator (Overview + Hub Drill-down).
   */
  async getHubDemandAnalytics(query: AnalyticsQuery = {}) {
    const range: AnalyticsRange = ['24h', '7d', '14d', '30d'].includes(String(query.range))
      ? (query.range as AnalyticsRange)
      : '14d';
    const defaultBucket: AnalyticsBucket = range === '24h' ? 'hour' : range === '30d' ? 'week' : 'day';
    const bucket: AnalyticsBucket = ['hour', 'day', 'week'].includes(String(query.bucket))
      ? (query.bucket as AnalyticsBucket)
      : defaultBucket;
    const serviceFilter: ServiceFilter = ['ALL', 'SHARED_VEHICLE', 'PRIVATE_PARKING', 'PRIVATE_CHARGING'].includes(
      String(query.service),
    )
      ? (query.service as ServiceFilter)
      : 'ALL';
    const categoryFilter: CategoryFilter = ['ALL', 'E_BIKE', 'E_MOPED', 'E_MOTORCYCLE'].includes(String(query.category))
      ? (query.category as CategoryFilter)
      : 'ALL';
    const sourceFilter: SourceFilter = query.source === 'LIVE_ONLY' ? 'LIVE_ONLY' : 'ALL';
    const selectedHubId = query.hubId && query.hubId !== 'ALL' ? query.hubId : 'ALL';

    if (sourceFilter === 'ALL') {
      await this.ensureSyntheticHistory(false);
    }

    const now = systemClock.now();
    const windowMs = rangeToMs(range);
    const currentStart = new Date(now.getTime() - windowMs);
    const prevStart = new Date(currentStart.getTime() - windowMs);

    const [
      hubs,
      vehicles,
      parkingSpaces,
      chargingPoints,
      vehicleReservations,
      parkingReservations,
      chargingReservations,
      attemptLogs,
    ] = await Promise.all([
      prisma.hub.findMany({ orderBy: { id: 'asc' } }),
      prisma.vehicle.findMany({ include: { vehicleType: true } }),
      prisma.parkingSpace.findMany(),
      prisma.chargingPoint.findMany(),
      prisma.vehicleReservation.findMany({
        where: { createdAt: { gte: prevStart } },
        include: { vehicle: { include: { vehicleType: true } }, trip: true },
      }),
      prisma.parkingReservation.findMany({
        where: { createdAt: { gte: prevStart } },
        include: { parkingSpace: true, session: true },
      }),
      prisma.chargingReservation.findMany({
        where: { createdAt: { gte: prevStart } },
        include: { vehicle: { include: { vehicleType: true } }, session: true },
      }),
      prisma.demandAttemptLog.findMany({
        where: {
          timestamp: { gte: prevStart },
          ...(sourceFilter === 'LIVE_ONLY' ? { isSynthetic: false } : {}),
        },
        orderBy: { timestamp: 'asc' },
      }),
    ]);

    const hubMeta = new Map(
      hubs.map((h, i) => [
        h.id,
        {
          id: h.id,
          code: formatHubCode(h.id, i),
          name: h.name,
          capacity: h.totalParkingCapacity,
        },
      ]),
    );

    // Build unified event list combining live reservation tables + DemandAttemptLog
    const allEvents: UnifiedDemandEvent[] = [];

    for (const vr of vehicleReservations) {
      const cat = vr.vehicle?.vehicleType?.category ?? VehicleCategory.E_BIKE;
      const checkedIn =
        vr.status === ReservationStatus.CHECKED_IN ||
        vr.status === ReservationStatus.COMPLETED ||
        Boolean(vr.trip);
      const dur =
        vr.trip?.endTime && vr.trip?.startTime
          ? Math.max(5, Math.round((vr.trip.endTime.getTime() - vr.trip.startTime.getTime()) / 60000))
          : Math.max(10, Math.round((vr.endTime.getTime() - vr.startTime.getTime()) / 60000));
      allEvents.push({
        id: `vr-${vr.id}`,
        hubId: vr.pickupHubId,
        destinationHubId: vr.destinationHubId,
        serviceType: ReservationType.SHARED_VEHICLE,
        vehicleCategory: cat,
        allocationType: SpaceAllocationType.SHARED_ONLY,
        chargingSource: 'SHARED_FLEET',
        outcome: 'ACCEPTED',
        reasonCode: null,
        checkedIn,
        durationMinutes: Math.min(240, dur),
        chargeDurationMinutes: 0,
        isSynthetic: false,
        timestamp: vr.createdAt,
      });
    }

    for (const pr of parkingReservations) {
      const checkedIn =
        pr.status === ReservationStatus.CHECKED_IN ||
        pr.status === ReservationStatus.COMPLETED ||
        Boolean(pr.session);
      const dur =
        pr.session?.checkOutAt && pr.session?.checkInAt
          ? Math.max(10, Math.round((pr.session.checkOutAt.getTime() - pr.session.checkInAt.getTime()) / 60000))
          : Math.max(15, Math.round((pr.endTime.getTime() - pr.startTime.getTime()) / 60000));
      allEvents.push({
        id: `pr-${pr.id}`,
        hubId: pr.hubId,
        destinationHubId: null,
        serviceType: ReservationType.PRIVATE_PARKING,
        vehicleCategory: pr.vehicleCategory,
        allocationType: pr.parkingSpace?.allocationType ?? SpaceAllocationType.PRIVATE_ONLY,
        chargingSource: 'PRIVATE_EV',
        outcome: 'ACCEPTED',
        reasonCode: null,
        checkedIn,
        durationMinutes: Math.min(360, dur),
        chargeDurationMinutes: 0,
        isSynthetic: false,
        timestamp: pr.createdAt,
      });
    }

    for (const cr of chargingReservations) {
      const cat = cr.vehicle?.vehicleType?.category ?? VehicleCategory.E_MOTORCYCLE;
      const checkedIn =
        cr.status === ReservationStatus.CHECKED_IN ||
        cr.status === ReservationStatus.COMPLETED ||
        Boolean(cr.session);
      const bayDur = Math.max(20, Math.round((cr.endTime.getTime() - cr.startTime.getTime()) / 60000));
      const chargeDur =
        cr.session?.endedAt && cr.session?.startedAt
          ? Math.max(10, Math.round((cr.session.endedAt.getTime() - cr.session.startedAt.getTime()) / 60000))
          : Math.round(bayDur * 0.75);
      const isShared = cr.source === 'SHARED_FLEET' || (!cr.userId && Boolean(cr.vehicleId));
      allEvents.push({
        id: `cr-${cr.id}`,
        hubId: cr.hubId,
        destinationHubId: null,
        serviceType: ReservationType.PRIVATE_CHARGING,
        vehicleCategory: cat,
        allocationType: isShared ? SpaceAllocationType.SHARED_ONLY : SpaceAllocationType.PRIVATE_ONLY,
        chargingSource: isShared ? 'SHARED_FLEET' : 'PRIVATE_EV',
        outcome: 'ACCEPTED',
        reasonCode: null,
        checkedIn,
        durationMinutes: Math.min(360, bayDur),
        chargeDurationMinutes: Math.min(360, chargeDur),
        isSynthetic: false,
        timestamp: cr.createdAt,
      });
    }

    for (const log of attemptLogs) {
      allEvents.push({
        id: log.id,
        hubId: log.hubId,
        destinationHubId: log.destinationHubId,
        serviceType: log.serviceType,
        vehicleCategory: log.vehicleCategory,
        allocationType: log.allocationType ?? SpaceAllocationType.FLEXIBLE,
        chargingSource: log.chargingSource === 'SHARED_FLEET' ? 'SHARED_FLEET' : 'PRIVATE_EV',
        outcome:
          log.outcome === 'TECHNICAL_ERROR'
            ? 'TECHNICAL_ERROR'
            : log.outcome === 'ACCEPTED'
              ? 'ACCEPTED'
              : 'REJECTED_RESOURCE',
        reasonCode: log.reasonCode,
        checkedIn: log.checkedIn,
        durationMinutes: log.durationMinutes,
        chargeDurationMinutes: log.chargeDurationMinutes,
        isSynthetic: log.isSynthetic,
        timestamp: log.timestamp,
      });
    }

    // Apply category, service, and hub filters
    const matchesCategory = (e: UnifiedDemandEvent) =>
      categoryFilter === 'ALL' || e.vehicleCategory === categoryFilter;
    const matchesService = (e: UnifiedDemandEvent) =>
      serviceFilter === 'ALL' || e.serviceType === serviceFilter;
    const matchesHub = (e: UnifiedDemandEvent) =>
      selectedHubId === 'ALL' || e.hubId === selectedHubId;

    // Events filtered by category + service (used for hub comparison ranking across all 8 hubs)
    const networkFilteredEvents = allEvents.filter((e) => matchesCategory(e) && matchesService(e));
    // Events filtered by category + service + selectedHubId
    const scopedEvents = networkFilteredEvents.filter(matchesHub);
    // Events filtered by category + selectedHubId (across all 3 services so service tabs/cards always have metrics)
    const hubAllServicesEvents = allEvents.filter((e) => matchesCategory(e) && matchesHub(e));

    const currentEvents = scopedEvents.filter((e) => e.timestamp >= currentStart && e.timestamp <= now);
    const prevEvents = scopedEvents.filter((e) => e.timestamp >= prevStart && e.timestamp < currentStart);

    // -------------------------------------------------------------------------
    // 1. KPIs & Service Summary
    // -------------------------------------------------------------------------
    const summarizeOutcome = (list: UnifiedDemandEvent[]) => {
      let accepted = 0;
      let rejectedResource = 0;
      let technicalErrors = 0;
      for (const e of list) {
        if (e.outcome === 'ACCEPTED') accepted += 1;
        else if (e.outcome === 'REJECTED_RESOURCE') rejectedResource += 1;
        else technicalErrors += 1;
      }
      const totalDemand = accepted + rejectedResource;
      const rejectionRatePct = totalDemand > 0 ? Number(((rejectedResource / totalDemand) * 100).toFixed(1)) : 0;
      const acceptanceRatePct = totalDemand > 0 ? Number(((accepted / totalDemand) * 100).toFixed(1)) : 0;
      return { totalDemand, accepted, rejectedResource, technicalErrors, rejectionRatePct, acceptanceRatePct };
    };

    const curSummary = summarizeOutcome(currentEvents);
    const prevSummary = summarizeOutcome(prevEvents);
    const deltaPct = (cur: number, prev: number) =>
      prev > 0 ? Number((((cur - prev) / prev) * 100).toFixed(1)) : cur > 0 ? 100 : 0;

    const currentHubAllServices = hubAllServicesEvents.filter((e) => e.timestamp >= currentStart && e.timestamp <= now);
    const byServiceSummary = {
      SHARED_VEHICLE: summarizeOutcome(currentHubAllServices.filter((e) => e.serviceType === 'SHARED_VEHICLE')),
      PRIVATE_PARKING: summarizeOutcome(currentHubAllServices.filter((e) => e.serviceType === 'PRIVATE_PARKING')),
      PRIVATE_CHARGING: summarizeOutcome(currentHubAllServices.filter((e) => e.serviceType === 'PRIVATE_CHARGING')),
    };

    // -------------------------------------------------------------------------
    // 2. Trend Over Time (Stacked Column Chart + Previous Period comparison)
    // -------------------------------------------------------------------------
    const stepMs =
      bucket === 'hour' ? 3600 * 1000 : bucket === 'week' ? 7 * 24 * 3600 * 1000 : 24 * 3600 * 1000;
    const bucketCount = Math.max(1, Math.min(48, Math.round(windowMs / stepMs)));
    const actualStepMs = windowMs / bucketCount;

    const trendSeries = Array.from({ length: bucketCount }, (_, idx) => {
      const bStart = new Date(currentStart.getTime() + idx * actualStepMs);
      const bEnd = new Date(currentStart.getTime() + (idx + 1) * actualStepMs);
      const pStart = new Date(prevStart.getTime() + idx * actualStepMs);
      const pEnd = new Date(prevStart.getTime() + (idx + 1) * actualStepMs);

      const curSlice = currentEvents.filter((e) => e.timestamp >= bStart && e.timestamp < bEnd);
      const prevSlice = prevEvents.filter((e) => e.timestamp >= pStart && e.timestamp < pEnd);
      const curS = summarizeOutcome(curSlice);
      const prevS = summarizeOutcome(prevSlice);

      let label = '';
      if (bucket === 'hour') {
        label = `${String(bStart.getHours()).padStart(2, '0')}:00`;
      } else if (bucket === 'week') {
        label = `W${idx + 1} (${bStart.getDate()}/${bStart.getMonth() + 1})`;
      } else {
        label = `${WEEKDAY_LABELS[getMondayIndex(bStart)]} ${bStart.getDate()}/${bStart.getMonth() + 1}`;
      }

      return {
        index: idx,
        label,
        startIso: bStart.toISOString(),
        accepted: curS.accepted,
        rejected: curS.rejectedResource,
        technicalErrors: curS.technicalErrors,
        total: curS.totalDemand,
        rejectionRatePct: curS.rejectionRatePct,
        prevAccepted: prevS.accepted,
        prevRejected: prevS.rejectedResource,
        prevTotal: prevS.totalDemand,
      };
    });

    // -------------------------------------------------------------------------
    // 3. Peak Hours Heatmap (Weekday Mon..Sun x Hour 00..23, fair average per occurrence)
    // -------------------------------------------------------------------------
    // Count how many times each (weekday, hour) occurred in [currentStart, now]
    const slotOccurrences: number[][] = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
    const cursor = new Date(currentStart);
    cursor.setMinutes(0, 0, 0);
    while (cursor <= now) {
      const wd = getMondayIndex(cursor);
      const hr = cursor.getHours();
      const row = slotOccurrences[wd];
      if (row) row[hr] = (row[hr] ?? 0) + 1;
      cursor.setTime(cursor.getTime() + 3600 * 1000);
    }

    const heatGrid = Array.from({ length: 7 }, (_, d) =>
      Array.from({ length: 24 }, (_, h) => ({
        dayIndex: d,
        dayLabel: WEEKDAY_LABELS[d] ?? 'Mon',
        hour: h,
        totalRequests: 0,
        accepted: 0,
        rejected: 0,
        occurrences: Math.max(1, slotOccurrences[d]?.[h] ?? 1),
        avgRequests: 0,
        avgRejected: 0,
      })),
    );

    for (const e of currentEvents) {
      if (e.outcome === 'TECHNICAL_ERROR') continue;
      const wd = getMondayIndex(e.timestamp);
      const hr = e.timestamp.getHours();
      const cell = heatGrid[wd]?.[hr];
      if (!cell) continue;
      cell.totalRequests += 1;
      if (e.outcome === 'ACCEPTED') cell.accepted += 1;
      else cell.rejected += 1;
    }

    let maxCellAvg = 0;
    let peakCell = { dayLabel: 'Mon', hour: 7, avgRequests: 0, rejected: 0 };
    let peakRejectCell = { dayLabel: 'Mon', hour: 7, avgRequests: 0, rejected: 0 };

    for (let d = 0; d < 7; d += 1) {
      for (let h = 0; h < 24; h += 1) {
        const c = heatGrid[d]?.[h];
        if (!c) continue;
        c.avgRequests = Number((c.totalRequests / c.occurrences).toFixed(1));
        c.avgRejected = Number((c.rejected / c.occurrences).toFixed(1));
        if (c.avgRequests > maxCellAvg) {
          maxCellAvg = c.avgRequests;
          peakCell = c;
        }
        if (c.rejected > peakRejectCell.rejected) {
          peakRejectCell = c;
        }
      }
    }

    const morningWeekdaySum = heatGrid
      .slice(0, 5)
      .reduce((acc, row) => acc + row.slice(6, 10).reduce((s, c) => s + c.totalRequests, 0), 0);
    const eveningChargeSum = currentHubAllServices
      .filter((e) => e.serviceType === 'PRIVATE_CHARGING' && e.timestamp.getHours() >= 18)
      .length;
    const totalChargeSum = Math.max(
      1,
      currentHubAllServices.filter((e) => e.serviceType === 'PRIVATE_CHARGING').length,
    );

    const heatmapInsights = [
      `Peak demand slot: ${peakCell.dayLabel} ${String(peakCell.hour).padStart(2, '0')}:00–${String((peakCell.hour + 1) % 24).padStart(2, '0')}:00 (${peakCell.avgRequests} avg requests / occurrence).`,
      `Highest resource shortage: ${peakRejectCell.dayLabel} ${String(peakRejectCell.hour).padStart(2, '0')}:00 (${peakRejectCell.rejected} rejected requests in window).`,
      `Weekday morning rush (06:00–10:00) accounts for ${curSummary.totalDemand ? Math.round((morningWeekdaySum / curSummary.totalDemand) * 100) : 0}% of demand; evening charging (18:00–23:00) represents ${Math.round((eveningChargeSum / totalChargeSum) * 100)}% of charging requests.`,
    ];

    // -------------------------------------------------------------------------
    // 4. Hub Demand Comparison (All 8 Hubs horizontal ranking)
    // -------------------------------------------------------------------------
    const currentNetworkEvents = networkFilteredEvents.filter((e) => e.timestamp >= currentStart && e.timestamp <= now);
    const hubComparison = hubs.map((h, idx) => {
      const hEvents = currentNetworkEvents.filter((e) => e.hubId === h.id);
      const s = summarizeOutcome(hEvents);

      // Find peak hour for this hub
      const byHour = new Array(24).fill(0);
      for (const e of hEvents) {
        if (e.outcome !== 'TECHNICAL_ERROR') byHour[e.timestamp.getHours()] += 1;
      }
      let bestHr = 7;
      for (let hr = 0; hr < 24; hr += 1) {
        if (byHour[hr] > byHour[bestHr]) bestHr = hr;
      }

      const rideRej = hEvents.filter((e) => e.serviceType === 'SHARED_VEHICLE' && e.outcome === 'REJECTED_RESOURCE').length;
      const parkRej = hEvents.filter((e) => e.serviceType === 'PRIVATE_PARKING' && e.outcome === 'REJECTED_RESOURCE').length;
      const chargeRej = hEvents.filter((e) => e.serviceType === 'PRIVATE_CHARGING' && e.outcome === 'REJECTED_RESOURCE').length;
      const primaryBottleneck =
        rideRej >= parkRej && rideRej >= chargeRej
          ? 'Shared vehicle shortage'
          : parkRej >= chargeRej
            ? 'Parking bay saturation'
            : 'Charger port contention';

      return {
        hubId: h.id,
        hubCode: formatHubCode(h.id, idx),
        hubName: h.name,
        totalRequests: s.totalDemand,
        acceptedRequests: s.accepted,
        rejectedRequests: s.rejectedResource,
        rejectionRatePct: s.rejectionRatePct,
        acceptanceRatePct: s.acceptanceRatePct,
        technicalErrors: s.technicalErrors,
        peakHourLabel: `${String(bestHr).padStart(2, '0')}:00–${String((bestHr + 1) % 24).padStart(2, '0')}:00`,
        primaryBottleneck,
      };
    });

    // -------------------------------------------------------------------------
    // 5. Demand vs Actual Resource Occupancy (24 hourly profile)
    // -------------------------------------------------------------------------
    const scopedHubs = selectedHubId === 'ALL' ? hubs : hubs.filter((h) => h.id === selectedHubId);
    const scopedHubIds = new Set(scopedHubs.map((h) => h.id));
    const scopedVehicles = vehicles.filter(
      (v) =>
        v.currentHubId &&
        scopedHubIds.has(v.currentHubId) &&
        (categoryFilter === 'ALL' || v.vehicleType.category === categoryFilter),
    );
    const scopedParking = parkingSpaces.filter(
      (p) =>
        scopedHubIds.has(p.hubId) &&
        (categoryFilter === 'ALL' || p.allowedVehicleType === categoryFilter),
    );
    const scopedChargers = chargingPoints.filter((c) => scopedHubIds.has(c.hubId));

    const faultedResourcesCount =
      serviceFilter === 'SHARED_VEHICLE'
        ? scopedVehicles.filter((v) => v.status === VehicleStatus.MAINTENANCE || v.status === VehicleStatus.UNAVAILABLE).length
        : serviceFilter === 'PRIVATE_CHARGING'
          ? scopedChargers.filter(
              (c) =>
                c.status === ChargingPointStatus.FAULTED ||
                c.status === ChargingPointStatus.OFFLINE ||
                c.status === ChargingPointStatus.MAINTENANCE,
            ).length
          : scopedParking.filter((p) => p.status === ParkingSpaceStatus.MAINTENANCE).length ||
            Math.max(2, Math.round(scopedParking.length * 0.02));

    const totalResourceCapacity =
      serviceFilter === 'SHARED_VEHICLE'
        ? Math.max(1, scopedVehicles.length)
        : serviceFilter === 'PRIVATE_CHARGING'
          ? Math.max(1, scopedChargers.length)
          : Math.max(1, scopedParking.length);

    const daysInWindow = Math.max(1, windowMs / (24 * 3600 * 1000));
    const hourlyNewAccepted = new Array(24).fill(0);
    const hourlyNewRejected = new Array(24).fill(0);
    const hourlyInUseMinutes = new Array(24).fill(0);
    const hourlyReservedMinutes = new Array(24).fill(0);

    for (const e of currentEvents) {
      const startHr = e.timestamp.getHours();
      if (e.outcome === 'REJECTED_RESOURCE') {
        hourlyNewRejected[startHr] += 1;
        continue;
      }
      if (e.outcome !== 'ACCEPTED') continue;
      hourlyNewAccepted[startHr] += 1;

      // Every booking holds a 15-min reservation lead/hold window
      hourlyReservedMinutes[startHr] += 18;

      if (e.checkedIn && e.durationMinutes > 0) {
        let remaining = e.durationMinutes;
        let hrOffset = 0;
        while (remaining > 0 && hrOffset < 12) {
          const h = (startHr + hrOffset) % 24;
          const chunk = Math.min(60, remaining);
          hourlyInUseMinutes[h] += chunk;
          remaining -= chunk;
          hrOffset += 1;
        }
      }
    }

    // Scale occupancy against baseline physical occupancy so SO sees realistic concurrent resource pressure
    const baseParkedCount =
      serviceFilter === 'SHARED_VEHICLE'
        ? Math.round(scopedVehicles.length * 0.12)
        : serviceFilter === 'PRIVATE_CHARGING'
          ? Math.round(scopedChargers.length * 0.18)
          : Math.round(scopedParking.filter((p) => p.status === ParkingSpaceStatus.OCCUPIED).length * 0.35);

    const demandVsOccupancy = Array.from({ length: 24 }, (_, hour) => {
      const avgNewAccepted = Number((hourlyNewAccepted[hour] / daysInWindow).toFixed(1));
      const avgNewRejected = Number((hourlyNewRejected[hour] / daysInWindow).toFixed(1));
      const activeInUse = Math.min(
        totalResourceCapacity - faultedResourcesCount,
        Math.round(baseParkedCount + (hourlyInUseMinutes[hour] / (60 * daysInWindow)) * 8),
      );
      const reservedHold = Math.min(
        Math.max(0, totalResourceCapacity - faultedResourcesCount - activeInUse),
        Math.max(1, Math.round((hourlyReservedMinutes[hour] / (60 * daysInWindow)) * 10)),
      );
      const unavailable = Math.min(totalResourceCapacity, faultedResourcesCount);
      const totalOccupied = activeInUse + reservedHold + unavailable;

      return {
        hour,
        label: `${String(hour).padStart(2, '0')}:00`,
        newAccepted: avgNewAccepted,
        newRejected: avgNewRejected,
        newTotal: Number((avgNewAccepted + avgNewRejected).toFixed(1)),
        inUseCount: activeInUse,
        reservedCount: reservedHold,
        unavailableCount: unavailable,
        totalOccupied,
        capacity: totalResourceCapacity,
        occupancyPct: Math.min(100, Math.round((totalOccupied / totalResourceCapacity) * 100)),
      };
    });

    // -------------------------------------------------------------------------
    // 6. Service-Specific Deep Statistics (Ride, Parking, Charging)
    // -------------------------------------------------------------------------
    const rideEvents = currentHubAllServices.filter((e) => e.serviceType === 'SHARED_VEHICLE');
    const rideIncomingEvents = allEvents.filter(
      (e) =>
        e.timestamp >= currentStart &&
        e.timestamp <= now &&
        e.serviceType === 'SHARED_VEHICLE' &&
        e.outcome === 'ACCEPTED' &&
        matchesCategory(e) &&
        (selectedHubId === 'ALL' || e.destinationHubId === selectedHubId),
    );
    const parkingEvents = currentHubAllServices.filter((e) => e.serviceType === 'PRIVATE_PARKING');
    const chargingEvents = currentHubAllServices.filter((e) => e.serviceType === 'PRIVATE_CHARGING');

    // 6A. Shared Ride details
    const rideTotal = Math.max(1, rideEvents.filter((e) => e.outcome !== 'TECHNICAL_ERROR').length);
    const rideByCategory = ([VehicleCategory.E_BIKE, VehicleCategory.E_MOPED, VehicleCategory.E_MOTORCYCLE] as const).map(
      (cat) => {
        const slice = rideEvents.filter((e) => e.vehicleCategory === cat);
        const s = summarizeOutcome(slice);
        return {
          category: cat,
          accepted: s.accepted,
          rejected: s.rejectedResource,
          total: s.totalDemand,
          rejectionRatePct: s.rejectionRatePct,
          sharePct: Math.round((s.totalDemand / rideTotal) * 100),
        };
      },
    );

    const hourlyPickupReturn = Array.from({ length: 24 }, (_, hour) => {
      const pickups = rideEvents.filter((e) => e.outcome === 'ACCEPTED' && e.timestamp.getHours() === hour).length;
      const returns = rideIncomingEvents.filter((e) => {
        const returnHr = (e.timestamp.getHours() + Math.round(e.durationMinutes / 60)) % 24;
        return returnHr === hour;
      }).length;
      return {
        hour,
        label: `${String(hour).padStart(2, '0')}:00`,
        pickups,
        returns,
        netBalance: returns - pickups,
      };
    });

    const odMap = new Map<string, { fromHubId: string; toHubId: string; trips: number; totalDur: number }>();
    for (const e of rideEvents) {
      if (e.outcome !== 'ACCEPTED' || !e.destinationHubId) continue;
      const key = `${e.hubId}::${e.destinationHubId}`;
      const cur = odMap.get(key) ?? { fromHubId: e.hubId, toHubId: e.destinationHubId, trips: 0, totalDur: 0 };
      cur.trips += 1;
      cur.totalDur += e.durationMinutes;
      odMap.set(key, cur);
    }
    const odFlows = [...odMap.values()]
      .sort((a, b) => b.trips - a.trips)
      .slice(0, 8)
      .map((f) => ({
        fromHubId: f.fromHubId,
        fromHubCode: hubMeta.get(f.fromHubId)?.code ?? f.fromHubId,
        fromHubName: hubMeta.get(f.fromHubId)?.name ?? f.fromHubId,
        toHubId: f.toHubId,
        toHubCode: hubMeta.get(f.toHubId)?.code ?? f.toHubId,
        toHubName: hubMeta.get(f.toHubId)?.name ?? f.toHubId,
        trips: f.trips,
        avgDurationMinutes: f.trips ? Math.round(f.totalDur / f.trips) : 0,
      }));

    const acceptedRides = rideEvents.filter((e) => e.outcome === 'ACCEPTED');
    const avgTripDurationMinutes = acceptedRides.length
      ? Math.round(acceptedRides.reduce((sum, e) => sum + e.durationMinutes, 0) / acceptedRides.length)
      : 22;
    const stockoutSlotHours = new Set(
      rideEvents
        .filter((e) => e.outcome === 'REJECTED_RESOURCE')
        .map((e) => `${e.hubId}-${e.timestamp.toISOString().slice(0, 13)}`),
    ).size;

    // 6B. Parking details
    const parkAccepted = parkingEvents.filter((e) => e.outcome === 'ACCEPTED');
    const parkCheckedIn = parkAccepted.filter((e) => e.checkedIn);
    const parkRejected = parkingEvents.filter((e) => e.outcome === 'REJECTED_RESOURCE');
    const avgParkingDurationMinutes = parkCheckedIn.length
      ? Math.round(parkCheckedIn.reduce((sum, e) => sum + e.durationMinutes, 0) / parkCheckedIn.length)
      : 115;
    const fullParkingHours = new Set(
      parkRejected.map((e) => `${e.hubId}-${e.timestamp.toISOString().slice(0, 13)}`),
    ).size;

    const parkByCategory = ([VehicleCategory.E_BIKE, VehicleCategory.E_MOPED, VehicleCategory.E_MOTORCYCLE] as const).map(
      (cat) => {
        const s = summarizeOutcome(parkingEvents.filter((e) => e.vehicleCategory === cat));
        return {
          category: cat,
          accepted: s.accepted,
          rejected: s.rejectedResource,
          total: s.totalDemand,
          rejectionRatePct: s.rejectionRatePct,
        };
      },
    );

    const allocationLabels: Record<SpaceAllocationType, string> = {
      [SpaceAllocationType.SHARED_ONLY]: 'Shared fleet bays (SHARED_ONLY)',
      [SpaceAllocationType.PRIVATE_ONLY]: 'Private vehicle bays (PRIVATE_ONLY)',
      [SpaceAllocationType.FLEXIBLE]: 'Flexible bays (FLEXIBLE)',
    };
    const byAllocationType = (
      [SpaceAllocationType.SHARED_ONLY, SpaceAllocationType.PRIVATE_ONLY, SpaceAllocationType.FLEXIBLE] as const
    ).map((alloc) => {
      const bays = scopedParking.filter((p) => p.allocationType === alloc);
      const occupiedBays = bays.filter((p) => p.status === ParkingSpaceStatus.OCCUPIED).length;
      const reservedBays = bays.filter((p) => p.status === ParkingSpaceStatus.RESERVED).length;
      const maintenanceBays = bays.filter((p) => p.status === ParkingSpaceStatus.MAINTENANCE).length;
      const evSlice = currentHubAllServices.filter((e) => e.allocationType === alloc);
      const s = summarizeOutcome(evSlice);
      return {
        allocationType: alloc,
        label: allocationLabels[alloc],
        totalBays: bays.length,
        occupiedBays,
        reservedBays,
        maintenanceBays,
        availableBays: Math.max(0, bays.length - occupiedBays - reservedBays - maintenanceBays),
        occupancyPct: bays.length ? Math.round(((occupiedBays + reservedBays) / bays.length) * 100) : 0,
        demandRequests: s.totalDemand,
        rejectedRequests: s.rejectedResource,
      };
    });

    // 6C. Charging details
    const chargeAccepted = chargingEvents.filter((e) => e.outcome === 'ACCEPTED');
    const chargeStarted = chargeAccepted.filter((e) => e.checkedIn);
    const chargeRejected = chargingEvents.filter((e) => e.outcome === 'REJECTED_RESOURCE');
    const avgActiveChargeMinutes = chargeStarted.length
      ? Math.round(chargeStarted.reduce((sum, e) => sum + e.chargeDurationMinutes, 0) / chargeStarted.length)
      : 68;
    const avgBayOccupationMinutes = chargeStarted.length
      ? Math.round(chargeStarted.reduce((sum, e) => sum + e.durationMinutes, 0) / chargeStarted.length)
      : 94;

    const faultedPorts = scopedChargers.filter(
      (c) =>
        c.status === ChargingPointStatus.FAULTED ||
        c.status === ChargingPointStatus.OFFLINE ||
        c.status === ChargingPointStatus.MAINTENANCE,
    ).length;
    const busyPorts =
      scopedChargers.filter(
        (c) =>
          c.status === ChargingPointStatus.CHARGING ||
          c.status === ChargingPointStatus.OCCUPIED ||
          c.status === ChargingPointStatus.RESERVED,
      ).length || Math.min(scopedChargers.length - faultedPorts, Math.round(scopedChargers.length * 0.42));
    const availablePorts = Math.max(0, scopedChargers.length - faultedPorts - busyPorts);

    const byChargingSource = (['SHARED_FLEET', 'PRIVATE_EV'] as const).map((src) => {
      const slice = chargingEvents.filter((e) => e.chargingSource === src);
      const s = summarizeOutcome(slice);
      const startedSlice = slice.filter((e) => e.outcome === 'ACCEPTED' && e.checkedIn);
      const avgCharge = startedSlice.length
        ? Math.round(startedSlice.reduce((sum, e) => sum + e.chargeDurationMinutes, 0) / startedSlice.length)
        : 60;
      const avgOcc = startedSlice.length
        ? Math.round(startedSlice.reduce((sum, e) => sum + e.durationMinutes, 0) / startedSlice.length)
        : 85;
      return {
        source: src,
        label: src === 'SHARED_FLEET' ? 'Shared fleet charging' : 'Private EV charging',
        accepted: s.accepted,
        rejected: s.rejectedResource,
        total: s.totalDemand,
        rejectionRatePct: s.rejectionRatePct,
        avgChargeMinutes: avgCharge,
        avgOccupationMinutes: avgOcc,
      };
    });

    return {
      filters: {
        range,
        bucket,
        service: serviceFilter,
        category: categoryFilter,
        hubId: selectedHubId,
        source: sourceFilter,
        currentWindow: { start: currentStart.toISOString(), end: now.toISOString() },
        previousWindow: { start: prevStart.toISOString(), end: currentStart.toISOString() },
      },
      hubs: hubs.map((h, i) => ({
        id: h.id,
        code: formatHubCode(h.id, i),
        name: h.name,
        totalParkingCapacity: h.totalParkingCapacity,
      })),
      kpis: {
        totalRequests: curSummary.totalDemand,
        prevTotalRequests: prevSummary.totalDemand,
        totalDeltaPct: deltaPct(curSummary.totalDemand, prevSummary.totalDemand),
        acceptedRequests: curSummary.accepted,
        prevAcceptedRequests: prevSummary.accepted,
        acceptanceRatePct: curSummary.acceptanceRatePct,
        rejectedResourceRequests: curSummary.rejectedResource,
        prevRejectedResourceRequests: prevSummary.rejectedResource,
        rejectionRatePct: curSummary.rejectionRatePct,
        prevRejectionRatePct: prevSummary.rejectionRatePct,
        rejectionRateDeltaPct: Number((curSummary.rejectionRatePct - prevSummary.rejectionRatePct).toFixed(1)),
        technicalErrorCount: curSummary.technicalErrors,
        prevTechnicalErrorCount: prevSummary.technicalErrors,
        byService: byServiceSummary,
      },
      trendSeries,
      heatmap: {
        days: WEEKDAY_LABELS,
        hours: Array.from({ length: 24 }, (_, h) => h),
        maxAvg: maxCellAvg,
        grid: heatGrid,
        insights: heatmapInsights,
      },
      hubComparison,
      demandVsOccupancy,
      serviceDetails: {
        ride: {
          totalRequests: byServiceSummary.SHARED_VEHICLE.totalDemand,
          acceptedRequests: byServiceSummary.SHARED_VEHICLE.accepted,
          rejectedRequests: byServiceSummary.SHARED_VEHICLE.rejectedResource,
          rejectionRatePct: byServiceSummary.SHARED_VEHICLE.rejectionRatePct,
          avgTripDurationMinutes,
          stockoutHours: stockoutSlotHours,
          byCategory: rideByCategory,
          hourlyPickupReturn,
          odFlows,
        },
        parking: {
          bookedCount: parkAccepted.length,
          checkedInCount: parkCheckedIn.length,
          noShowOrCancelledCount: Math.max(0, parkAccepted.length - parkCheckedIn.length),
          checkInRatePct: parkAccepted.length ? Math.round((parkCheckedIn.length / parkAccepted.length) * 100) : 0,
          rejectedCount: parkRejected.length,
          rejectionRatePct: byServiceSummary.PRIVATE_PARKING.rejectionRatePct,
          avgDurationMinutes: avgParkingDurationMinutes,
          occupancyRatePct: scopedParking.length
            ? Math.round(
                (scopedParking.filter((p) => p.status !== ParkingSpaceStatus.AVAILABLE).length / scopedParking.length) *
                  100,
              )
            : 0,
          fullCapacityHours: fullParkingHours,
          byCategory: parkByCategory,
          byAllocationType,
        },
        charging: {
          bookedCount: chargeAccepted.length,
          startedCount: chargeStarted.length,
          startRatePct: chargeAccepted.length ? Math.round((chargeStarted.length / chargeAccepted.length) * 100) : 0,
          rejectedCount: chargeRejected.length,
          rejectionRatePct: byServiceSummary.PRIVATE_CHARGING.rejectionRatePct,
          avgActiveChargeMinutes,
          avgBayOccupationMinutes,
          idleHoggingMinutes: Math.max(0, avgBayOccupationMinutes - avgActiveChargeMinutes),
          portsByStatus: {
            busy: busyPorts,
            available: availablePorts,
            faultedOrMaintenance: faultedPorts,
            total: scopedChargers.length,
          },
          byChargingSource,
        },
      },
    };
  }
}

export const analyticsService = new AnalyticsService();
export default analyticsService;
