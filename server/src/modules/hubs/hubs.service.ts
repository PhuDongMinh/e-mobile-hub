import { isChargerOnline } from '@e-mobile-hub/shared/charging/policy';
import {
  ChargingPointStatus,
  HubServiceMode,
  HubStatus,
  ParkingSpaceStatus,
  Role,
  SpaceAllocationType,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { HubErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { AuthUserPayload } from '../../core/auth/auth.middleware.js';
import { parkingPolicy } from '../../core/configs/config.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../../core/errors/app.error.js';
import { eventBus } from '../../core/events/EventBus.js';
import {
  addHours,
  extractTimezoneOffset,
  formatIsoWithOffset,
  isBefore,
  parseIsoInstantStrict,
} from '../../core/utils/time.util.js';
import { ChargingPoint } from '../charging/charging.model.js';
import { resolveActivePolicyFromList } from '../charging/charging-policy.service.js';
import type { IChargingPolicyRepository } from '../charging/repository/charging-policy.repo.js';
import { ParkingSpace } from '../parking/parking.model.js';
import { Vehicle, VehicleType } from '../vehicles/vehicle.model.js';
import {
  GetHubResourcesQueryDto,
  HubChargerOptionDto,
  HubParkingChargingDetailResponseDto,
  HubParkingChargingSearchItemDto,
  HubParkingSpaceOptionDto,
  HubResourceChargingPointDto,
  HubResourceDetailResponseDto,
  HubResourceParkingSpaceDto,
  HubResourceVehicleDto,
  HubSummaryDto,
  HubVehicleBreakdownDto,
  HubVehicleDetailResponseDto,
  HubVehicleItemDto,
  HubVehicleSearchItemDto,
  SearchParkingChargingHubsQueryDto,
  SearchParkingChargingHubsResponseDto,
  SearchVehicleHubsQueryDto,
  SearchVehicleHubsResponseDto,
} from './hub.dto.js';
import { Hub } from './hub.model.js';
import { normalizeHubId } from './repository/hubs.prisma.repo.js';
import type { IHubRepository } from './repository/hubs.repo.js';
import { systemClock } from '../../core/time/system-clock.js';

export const UNIVERSITY_VILLAGE_BOUNDS = {
  minLat: 10.84,
  maxLat: 10.915,
  minLng: 106.75,
  maxLng: 106.84,
} as const;

const DEFAULT_PARKING_CHARGING_WINDOW_HOURS = 2;

function isWithinUniversityVillage(lat: number, lng: number): boolean {
  return (
    lat >= UNIVERSITY_VILLAGE_BOUNDS.minLat &&
    lat <= UNIVERSITY_VILLAGE_BOUNDS.maxLat &&
    lng >= UNIVERSITY_VILLAGE_BOUNDS.minLng &&
    lng <= UNIVERSITY_VILLAGE_BOUNDS.maxLng
  );
}

function isUsableCharger(charger: ChargingPoint): boolean {
  return isChargerOnline(charger.status);
}

function latestIsoTimestamp(baseDate: Date, ...lists: Array<Array<{ updatedAt: Date }>>): string {
  let maxMs = new Date(baseDate).getTime();
  for (const list of lists) {
    for (const item of list) {
      const ms = new Date(item.updatedAt).getTime();
      if (Number.isFinite(ms) && ms > maxMs) maxMs = ms;
    }
  }
  return new Date(maxMs).toISOString();
}

function toHubSummaryDto(hub: Hub, updatedAtIso?: string): HubSummaryDto {
  return {
    id: hub.id,
    name: hub.name,
    address: hub.address ?? null,
    latitude: hub.latitude,
    longitude: hub.longitude,
    totalParkingCapacity: hub.totalParkingCapacity,
    status: hub.status,
    updatedAt: updatedAtIso ?? new Date(hub.updatedAt).toISOString(),
  };
}

function mapCategory(
  vehicleTypeId: string,
  vehicleTypesById: Map<string, VehicleType>
): 'E_BIKE' | 'E_MOTORCYCLE' | 'E_MOPED' {
  const vt = vehicleTypesById.get(vehicleTypeId);
  if (vt?.category === VehicleCategory.E_MOTORCYCLE) return 'E_MOTORCYCLE';
  if (vt?.category === VehicleCategory.E_MOPED) return 'E_MOPED';
  if (vt?.category === VehicleCategory.E_BIKE) return 'E_BIKE';
  if (vehicleTypeId === 'type-2') return 'E_MOTORCYCLE';
  if (vehicleTypeId === 'type-3') return 'E_MOPED';
  return 'E_BIKE';
}

function computeVehicleBreakdown(
  vehicles: Vehicle[],
  vehicleTypesById: Map<string, VehicleType>,
  minBatteryPercent: number = 0
): HubVehicleBreakdownDto {
  let eBike = 0;
  let eMotorcycle = 0;
  let eMoped = 0;

  for (const v of vehicles) {
    if (v.status !== VehicleStatus.AVAILABLE || v.currentBatterySoc < minBatteryPercent) continue;
    const cat = mapCategory(v.vehicleTypeId, vehicleTypesById);
    if (cat === 'E_BIKE') eBike += 1;
    else if (cat === 'E_MOTORCYCLE') eMotorcycle += 1;
    else eMoped += 1;
  }

  return {
    eBike,
    eMotorcycle,
    eMoped,
    totalAvailable: eBike + eMotorcycle + eMoped,
  };
}

/** Thời gian cache danh sách hub (GET /hubs không có search); đặt HUBS_CACHE_MS=0 để tắt. */
const ACTIVE_HUBS_CACHE_MS = Math.max(0, Number(process.env.HUBS_CACHE_MS ?? 10_000));

export class HubsService {
  private activeHubsCache: { data: Promise<HubSummaryDto[]>; expiresAt: number } | null = null;

  constructor(
    private readonly hubRepo: IHubRepository,
    private readonly policyRepo?: IChargingPolicyRepository
  ) {}

  private async getHubMinBatteryPercent(hubId: string, now: Date = new Date()): Promise<number> {
    if (!this.policyRepo) return 0;
    const allPolicies = await this.policyRepo.findAllPolicies();
    if (allPolicies.length === 0) return 0;
    return resolveActivePolicyFromList(allPolicies, hubId, now).minimumVehicleBatteryPercent;
  }

  private assertHubScopeAccess(targetHubId: string, actor?: AuthUserPayload): void {
    if (!actor) return;
    if (actor.role === Role.HUB_OPERATOR) {
      const managedId = actor.managedHubId ? normalizeHubId(actor.managedHubId) : null;
      const resolvedTargetId = normalizeHubId(targetHubId);
      if (!managedId || managedId !== resolvedTargetId) {
        throw new ForbiddenError(
          'Hub Operator chỉ có quyền truy cập và thao tác trên Hub mình được phân công quản lý.',
          HubErrorCode.HUB_ACCESS_FORBIDDEN
        );
      }
    }
  }

  private resolveTimeWindow(
    startTimeRaw?: string,
    endTimeRaw?: string,
    now: Date = systemClock.now()
  ): { startTime: Date; endTime: Date; timezoneOffset: string } {
    const startStr = startTimeRaw?.trim();
    const endStr = endTimeRaw?.trim();

    if (!startStr && !endStr) {
      return {
        startTime: now,
        endTime: addHours(now, DEFAULT_PARKING_CHARGING_WINDOW_HOURS),
        timezoneOffset: '+07:00',
      };
    }

    let startTime: Date;
    let endTime: Date;

    try {
      startTime = startStr ? parseIsoInstantStrict(startStr, 'startTime') : now;
      endTime = endStr
        ? parseIsoInstantStrict(endStr, 'endTime')
        : addHours(startTime, DEFAULT_PARKING_CHARGING_WINDOW_HOURS);
    } catch (err: any) {
      throw new BadRequestError(
        err?.message || 'Invalid startTime or endTime format. Expected ISO-8601 with timezone offset.',
        HubErrorCode.INVALID_TIME_RANGE
      );
    }

    if (!isBefore(startTime, endTime)) {
      throw new BadRequestError(
        'startTime must be before endTime',
        HubErrorCode.INVALID_TIME_RANGE
      );
    }

    return {
      startTime,
      endTime,
      timezoneOffset: extractTimezoneOffset(startStr || endStr, '+07:00'),
    };
  }

  private evaluateHubParkingCharging(
    hub: Hub,
    spaces: ParkingSpace[],
    chargers: ChargingPoint[],
    busySpaceIds: Set<string>,
    busyChargerIds: Set<string>,
    startTime: Date,
    endTime: Date,
    now: Date
  ): {
    parkingSummary: HubParkingChargingDetailResponseDto['parkingSummary'];
    parkingSpaces: HubParkingSpaceOptionDto[];
    chargingSummary: HubParkingChargingDetailResponseDto['chargingSummary'];
    chargers: HubChargerOptionDto[];
    occupiedSpacesCount: number;
  } {
    const overlapsNow =
      startTime.getTime() <= now.getTime() + parkingPolicy.arriveGraceMinutes * 60_000 &&
      endTime.getTime() >= now.getTime();

    const spaceById = new Map(spaces.map((s) => [s.id, s]));
    const chargerBySpaceId = new Map<string, ChargingPoint>();
    for (const c of chargers) {
      if (c.parkingSpaceId) chargerBySpaceId.set(c.parkingSpaceId, c);
    }

    const chargerAvailabilityMap = new Map<string, boolean>();
    for (const c of chargers) {
      const linkedSpace = c.parkingSpaceId ? spaceById.get(c.parkingSpaceId) : undefined;
      const spaceBlocked = Boolean(
        linkedSpace &&
          (linkedSpace.status === ParkingSpaceStatus.MAINTENANCE ||
            linkedSpace.allocationType === SpaceAllocationType.SHARED_ONLY ||
            busySpaceIds.has(linkedSpace.id) ||
            (overlapsNow &&
              (linkedSpace.status === ParkingSpaceStatus.OCCUPIED ||
                linkedSpace.status === ParkingSpaceStatus.RESERVED)))
      );
      const chargerBlocked =
        !isUsableCharger(c) ||
        busyChargerIds.has(c.id) ||
        (overlapsNow &&
          (c.status === ChargingPointStatus.CHARGING ||
            c.status === ChargingPointStatus.OCCUPIED ||
            c.status === ChargingPointStatus.RESERVED));

      chargerAvailabilityMap.set(c.id, !spaceBlocked && !chargerBlocked);
    }

    const privateSpaces = spaces.filter(
      (s) =>
        s.allocationType === SpaceAllocationType.PRIVATE_ONLY ||
        s.allocationType === SpaceAllocationType.FLEXIBLE
    );

    let availableWithoutCharger = 0;
    let availableWithCharger = 0;

    const mappedParkingSpaces: HubParkingSpaceOptionDto[] = privateSpaces.map((s) => {
      const mountedCharger = chargerBySpaceId.get(s.id) ?? null;
      const hasCharger = Boolean(mountedCharger);
      const chargerUsable = Boolean(mountedCharger && isUsableCharger(mountedCharger));
      const chargerFree = mountedCharger
        ? Boolean(chargerAvailabilityMap.get(mountedCharger.id))
        : false;

      const spaceBlocked =
        s.status === ParkingSpaceStatus.MAINTENANCE ||
        busySpaceIds.has(s.id) ||
        (overlapsNow &&
          (s.status === ParkingSpaceStatus.OCCUPIED ||
            s.status === ParkingSpaceStatus.RESERVED)) ||
        Boolean(mountedCharger && busyChargerIds.has(mountedCharger.id));

      // Usable EV bays count under with-charger when charger & bay are free.
      // Bays with MAINTENANCE/FAULTED/OFFLINE chargers cannot do charging, but remain usable for plain parking when !spaceBlocked.
      const isAvailableInWindow = chargerUsable ? !spaceBlocked && chargerFree : !spaceBlocked;

      if (isAvailableInWindow) {
        if (chargerUsable) availableWithCharger += 1;
        else availableWithoutCharger += 1;
      }

      return {
        id: s.id,
        slotNumber: s.slotNumber,
        allocationType: s.allocationType,
        allowedVehicleType: s.allowedVehicleType,
        status: s.status,
        isAvailableInWindow,
        hasCharger,
        charger: mountedCharger
          ? {
              id: mountedCharger.id,
              code: mountedCharger.code,
              model: mountedCharger.model ?? null,
              maxPowerKw: mountedCharger.maxPowerKw,
              status: mountedCharger.status,
              isAvailableInWindow: chargerFree,
            }
          : null,
        updatedAt: new Date(s.updatedAt).toISOString(),
      };
    });

    const mappedChargers: HubChargerOptionDto[] = chargers
      .filter((c) => {
        const linkedSpace = c.parkingSpaceId ? spaceById.get(c.parkingSpaceId) : undefined;
        return !linkedSpace || linkedSpace.allocationType !== SpaceAllocationType.SHARED_ONLY;
      })
      .map((c) => {
        const linkedSpace = c.parkingSpaceId ? spaceById.get(c.parkingSpaceId) : undefined;
        return {
          id: c.id,
          code: c.code,
          model: c.model ?? null,
          maxPowerKw: c.maxPowerKw,
          status: c.status,
          isAvailableInWindow: Boolean(chargerAvailabilityMap.get(c.id)),
          parkingSpace: linkedSpace
            ? {
                id: linkedSpace.id,
                slotNumber: linkedSpace.slotNumber,
                allocationType: linkedSpace.allocationType,
                allowedVehicleType: linkedSpace.allowedVehicleType,
              }
            : null,
          updatedAt: new Date(c.updatedAt).toISOString(),
        };
      });

    const totalAvailable = availableWithoutCharger + availableWithCharger;
    const occupiedSpacesCount = spaces.filter(
      (s) =>
        s.status === ParkingSpaceStatus.OCCUPIED ||
        s.status === ParkingSpaceStatus.RESERVED ||
        busySpaceIds.has(s.id)
    ).length;

    const availableChargers = mappedChargers.filter((c) => c.isAvailableInWindow).length;
    const maxPowerKw =
      mappedChargers.length > 0 ? Math.max(...mappedChargers.map((c) => c.maxPowerKw || 0)) : 0;

    return {
      parkingSummary: {
        totalSpaces: hub.totalParkingCapacity || privateSpaces.length,
        availableWithoutCharger,
        availableWithCharger,
        totalAvailable,
      },
      parkingSpaces: mappedParkingSpaces,
      chargingSummary: {
        totalChargers: mappedChargers.length,
        availableChargers,
        maxPowerKw,
      },
      chargers: mappedChargers,
      occupiedSpacesCount,
    };
  }

  /**
   * GET /api/v1/hubs — lightweight active hubs directory for dropdowns/selectors
   */
  async listActiveHubs(search?: string): Promise<HubSummaryDto[]> {
    // Danh sách hub gần như không đổi nhưng mỗi hành trình thuê xe đều gọi: cache ngắn cho lượt không tìm kiếm.
    // Worker khác thấy thay đổi sau tối đa ACTIVE_HUBS_CACHE_MS.
    const cacheable = !search?.trim();
    if (cacheable && this.activeHubsCache && this.activeHubsCache.expiresAt > Date.now()) {
      return this.activeHubsCache.data.then((list) => list.map((h) => ({ ...h })));
    }

    const data = this.hubRepo.findActiveHubs(search).then((hubs) =>
      hubs
        .filter((h) => h.status === HubStatus.ACTIVE && isWithinUniversityVillage(h.latitude, h.longitude))
        .map((h) => toHubSummaryDto(h))
    );
    if (!cacheable) return data;

    const entry = { data, expiresAt: Date.now() + ACTIVE_HUBS_CACHE_MS };
    this.activeHubsCache = entry;
    data.catch(() => {
      if (this.activeHubsCache === entry) this.activeHubsCache = null;
    });
    return data.then((list) => list.map((h) => ({ ...h })));
  }

  /**
   * UI-03 Step 1 (Vehicle Mode): GET /api/v1/hubs/search/vehicle
   * Always evaluates real-time availability at `now` and returns coordinates for client Haversine sort.
   */
  async searchVehicleHubs(
    query: SearchVehicleHubsQueryDto = {}
  ): Promise<SearchVehicleHubsResponseDto> {
    if (
      (query.startTime !== undefined && String(query.startTime).trim() !== '') ||
      (query.endTime !== undefined && String(query.endTime).trim() !== '')
    ) {
      throw new BadRequestError(
        'Vehicle hub search only queries real-time availability at current time and does not accept startTime or endTime.',
        HubErrorCode.INVALID_TIME_RANGE
      );
    }

    const activeHubs = (await this.hubRepo.findActiveHubs(query.search)).filter(
      (h) => h.status === HubStatus.ACTIVE && isWithinUniversityVillage(h.latitude, h.longitude)
    );
    const hubIds = activeHubs.map((h) => h.id);

    const [allVehicles, vehicleTypes, allPolicies] = await Promise.all([
      this.hubRepo.getVehiclesForHubs(hubIds),
      this.hubRepo.getVehicleTypes(),
      this.policyRepo ? this.policyRepo.findAllPolicies() : Promise.resolve([]),
    ]);

    const now = new Date();
    const vehicleTypesById = new Map(vehicleTypes.map((t) => [t.id, t]));
    const vehiclesByHub = new Map<string, Vehicle[]>();
    for (const v of allVehicles) {
      if (!v.currentHubId) continue;
      const list = vehiclesByHub.get(v.currentHubId) ?? [];
      list.push(v);
      vehiclesByHub.set(v.currentHubId, list);
    }

    const hubs: HubVehicleSearchItemDto[] = activeHubs.map((hub) => {
      const hubVehicles = vehiclesByHub.get(hub.id) ?? [];
      const minBatteryPercent =
        allPolicies.length > 0
          ? resolveActivePolicyFromList(allPolicies, hub.id, now).minimumVehicleBatteryPercent
          : 0;
      return {
        ...toHubSummaryDto(hub, latestIsoTimestamp(hub.updatedAt, hubVehicles)),
        vehicles: computeVehicleBreakdown(hubVehicles, vehicleTypesById, minBatteryPercent),
      };
    });

    return { hubs };
  }

  /**
   * UI-03 Step 1 (Park / Charge Mode): GET /api/v1/hubs/search/parking-charging
   * Evaluates time-window availability for parking bays (with/without charger) and chargers.
   */
  async searchParkingChargingHubs(
    query: SearchParkingChargingHubsQueryDto = {},
    now: Date = systemClock.now()
  ): Promise<SearchParkingChargingHubsResponseDto> {
    if (query.service !== undefined && String(query.service).trim() !== '') {
      const normalized = String(query.service).trim().toLowerCase();
      if (normalized !== HubServiceMode.PARK && normalized !== HubServiceMode.CHARGE) {
        throw new BadRequestError(
          `Invalid service mode '${query.service}' for parking/charging search. Allowed: 'park', 'charge'.`,
          HubErrorCode.INVALID_SERVICE_TYPE
        );
      }
    }

    const { startTime, endTime, timezoneOffset } = this.resolveTimeWindow(
      query.startTime,
      query.endTime,
      now
    );

    const activeHubs = (await this.hubRepo.findActiveHubs(query.search)).filter(
      (h) => h.status === HubStatus.ACTIVE && isWithinUniversityVillage(h.latitude, h.longitude)
    );
    const hubIds = activeHubs.map((h) => h.id);

    const [allSpaces, allChargers, overlappingParking, overlappingCharging] = await Promise.all([
      this.hubRepo.getParkingSpacesForHubs(hubIds),
      this.hubRepo.getChargingPointsForHubs(hubIds),
      this.hubRepo.getOverlappingParkingReservations(hubIds, startTime, endTime),
      this.hubRepo.getOverlappingChargingReservations(hubIds, startTime, endTime),
    ]);

    const spacesByHub = new Map<string, ParkingSpace[]>();
    for (const s of allSpaces) {
      const list = spacesByHub.get(s.hubId) ?? [];
      list.push(s);
      spacesByHub.set(s.hubId, list);
    }

    const chargersByHub = new Map<string, ChargingPoint[]>();
    for (const c of allChargers) {
      const list = chargersByHub.get(c.hubId) ?? [];
      list.push(c);
      chargersByHub.set(c.hubId, list);
    }

    const busySpacesByHub = new Map<string, Set<string>>();
    for (const r of overlappingParking) {
      const set = busySpacesByHub.get(r.hubId) ?? new Set<string>();
      set.add(r.parkingSpaceId);
      busySpacesByHub.set(r.hubId, set);
    }

    const busyChargersByHub = new Map<string, Set<string>>();
    for (const r of overlappingCharging) {
      const set = busyChargersByHub.get(r.hubId) ?? new Set<string>();
      set.add(r.chargingPointId);
      busyChargersByHub.set(r.hubId, set);
    }

    const hubs: HubParkingChargingSearchItemDto[] = activeHubs.map((hub) => {
      const spaces = spacesByHub.get(hub.id) ?? [];
      const chargers = chargersByHub.get(hub.id) ?? [];
      const busySpaces = busySpacesByHub.get(hub.id) ?? new Set<string>();
      const busyChargers = busyChargersByHub.get(hub.id) ?? new Set<string>();

      const evaluated = this.evaluateHubParkingCharging(
        hub,
        spaces,
        chargers,
        busySpaces,
        busyChargers,
        startTime,
        endTime,
        now
      );

      return {
        ...toHubSummaryDto(hub, latestIsoTimestamp(hub.updatedAt, spaces, chargers)),
        parking: {
          availableWithoutCharger: evaluated.parkingSummary.availableWithoutCharger,
          availableWithCharger: evaluated.parkingSummary.availableWithCharger,
          totalAvailable: evaluated.parkingSummary.totalAvailable,
          occupiedSpaces: evaluated.occupiedSpacesCount,
          totalSpaces: evaluated.parkingSummary.totalSpaces,
        },
        charging: {
          availableChargers: evaluated.chargingSummary.availableChargers,
          totalChargers: evaluated.chargingSummary.totalChargers,
          maxPowerKw: evaluated.chargingSummary.maxPowerKw,
          status:
            evaluated.chargingSummary.availableChargers > 0 ? 'available' : 'unavailable',
        },
      };
    });

    return {
      hubs,
      timeWindow: {
        startTime: formatIsoWithOffset(startTime, timezoneOffset),
        endTime: formatIsoWithOffset(endTime, timezoneOffset),
      },
    };
  }

  /**
   * UI-03 Step 2 (Case 1 — Vehicle Flow): GET /api/v1/hubs/:hubId/vehicles
   */
  async getHubVehiclesDetail(
    hubId: string,
    limit?: number
  ): Promise<HubVehicleDetailResponseDto> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub || hub.status !== HubStatus.ACTIVE) {
      throw new NotFoundError(`Hub '${hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const [vehicles, vehicleTypes, minBatteryPercent] = await Promise.all([
      this.hubRepo.getVehiclesByHubId(hub.id),
      this.hubRepo.getVehicleTypes(),
      this.getHubMinBatteryPercent(hub.id),
    ]);
    const vehicleTypesById = new Map(vehicleTypes.map((t) => [t.id, t]));

    const availableVehicles = vehicles
      .filter((v) => v.status === VehicleStatus.AVAILABLE && v.currentBatterySoc >= minBatteryPercent)
      .sort((a, b) => b.currentBatterySoc - a.currentBatterySoc);

    const sliced =
      limit && Number.isFinite(limit) && limit > 0
        ? availableVehicles.slice(0, limit)
        : availableVehicles;

    const mappedVehicles: HubVehicleItemDto[] = sliced.map((v) => {
      const vt = vehicleTypesById.get(v.vehicleTypeId);
      const maxRangeKm = vt?.maxRangeKm ?? 50;
      const estimatedRange = Math.round((v.currentBatterySoc / 100) * maxRangeKm);
      const category = mapCategory(v.vehicleTypeId, vehicleTypesById);

      return {
        id: v.id,
        code: v.code,
        plateNumber: v.plateNumber ?? null,
        vehicleTypeId: v.vehicleTypeId,
        vehicleTypeName: vt?.name ?? 'E-Vehicle',
        category,
        status: v.status,
        battery: v.currentBatterySoc,
        currentBatterySoc: v.currentBatterySoc,
        range: estimatedRange,
        totalDistanceKm: v.totalDistanceKm,
        currentParkingSpaceId: v.currentParkingSpaceId ?? null,
        updatedAt: new Date(v.updatedAt).toISOString(),
      };
    });

    const hubDto: HubVehicleSearchItemDto = {
      ...toHubSummaryDto(hub, latestIsoTimestamp(hub.updatedAt, vehicles)),
      vehicles: computeVehicleBreakdown(vehicles, vehicleTypesById),
    };

    return {
      hub: hubDto,
      vehicles: mappedVehicles,
    };
  }

  /**
   * UI-03 Step 2 (Case 2 — Parking / Charging Flow): GET /api/v1/hubs/:hubId/parking-charging
   */
  async getHubParkingChargingDetail(
    hubId: string,
    query: { startTime?: string | undefined; endTime?: string | undefined } = {},
    now: Date = systemClock.now()
  ): Promise<HubParkingChargingDetailResponseDto> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub || hub.status !== HubStatus.ACTIVE) {
      throw new NotFoundError(`Hub '${hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const { startTime, endTime, timezoneOffset } = this.resolveTimeWindow(
      query.startTime,
      query.endTime,
      now
    );

    const [spaces, chargers, overlappingParking, overlappingCharging] = await Promise.all([
      this.hubRepo.getParkingSpacesByHubId(hub.id),
      this.hubRepo.getChargingPointsByHubId(hub.id),
      this.hubRepo.getOverlappingParkingReservations([hub.id], startTime, endTime),
      this.hubRepo.getOverlappingChargingReservations([hub.id], startTime, endTime),
    ]);

    const busySpaces = new Set(overlappingParking.map((r) => r.parkingSpaceId));
    const busyChargers = new Set(overlappingCharging.map((r) => r.chargingPointId));

    const evaluated = this.evaluateHubParkingCharging(
      hub,
      spaces,
      chargers,
      busySpaces,
      busyChargers,
      startTime,
      endTime,
      now
    );

    return {
      hub: toHubSummaryDto(hub, latestIsoTimestamp(hub.updatedAt, spaces, chargers)),
      timeWindow: {
        startTime: formatIsoWithOffset(startTime, timezoneOffset),
        endTime: formatIsoWithOffset(endTime, timezoneOffset),
      },
      parkingSummary: evaluated.parkingSummary,
      parkingSpaces: evaluated.parkingSpaces,
      chargingSummary: evaluated.chargingSummary,
      chargers: evaluated.chargers,
    };
  }

  /**
   * UI-12: GET /api/v1/hubs/:hubId/resources
   */
  async getHubResources(
    hubId: string,
    actor?: AuthUserPayload,
    filters: GetHubResourcesQueryDto = {}
  ): Promise<HubResourceDetailResponseDto> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError(
        'Không tìm thấy thông tin Hub có ID tương ứng.',
        HubErrorCode.HUB_NOT_FOUND
      );
    }

    this.assertHubScopeAccess(hub.id, actor);

    const [vehicles, vehicleTypes, parkingSpaces, chargingPoints] = await Promise.all([
      this.hubRepo.getVehiclesByHubId(hub.id),
      this.hubRepo.getVehicleTypes(),
      this.hubRepo.getParkingSpacesByHubId(hub.id),
      this.hubRepo.getChargingPointsByHubId(hub.id),
    ]);
    const vehicleTypesById = new Map(vehicleTypes.map((t) => [t.id, t]));

    const searchKeyword = (filters.search ?? '').trim().toLowerCase();
    const vehicleStatusFilter = (filters.vehicleStatus ?? '').trim().toUpperCase();
    const parkingStatusFilter = (filters.parkingStatus ?? '').trim().toUpperCase();
    const chargingStatusFilter = (filters.chargingStatus ?? '').trim().toUpperCase();

    const mappedParkingSpaces: HubResourceParkingSpaceDto[] = parkingSpaces
      .filter((p) => {
        if (parkingStatusFilter && p.status.toUpperCase() !== parkingStatusFilter) return false;
        if (searchKeyword && !p.slotNumber.toLowerCase().includes(searchKeyword)) return false;
        return true;
      })
      .map((p) => ({
        id: p.id,
        slotNumber: p.slotNumber,
        allocationType: p.allocationType,
        allowedVehicleType: p.allowedVehicleType,
        status: p.status,
        updatedAt: new Date(p.updatedAt).toISOString(),
      }));

    const mappedVehicles: HubResourceVehicleDto[] = vehicles
      .filter((v) => {
        if (vehicleStatusFilter && v.status.toUpperCase() !== vehicleStatusFilter) return false;
        if (
          searchKeyword &&
          !v.code.toLowerCase().includes(searchKeyword) &&
          !(v.plateNumber ?? '').toLowerCase().includes(searchKeyword)
        ) {
          return false;
        }
        return true;
      })
      .map((v) => ({
        id: v.id,
        code: v.code,
        plateNumber: v.plateNumber ?? null,
        vehicleTypeId: v.vehicleTypeId,
        type: mapCategory(v.vehicleTypeId, vehicleTypesById),
        status: v.status,
        currentBatterySoc: v.currentBatterySoc,
        currentParkingSpaceId: v.currentParkingSpaceId ?? null,
        totalDistanceKm: v.totalDistanceKm,
        updatedAt: new Date(v.updatedAt).toISOString(),
      }));

    const mappedChargingPoints: HubResourceChargingPointDto[] = chargingPoints
      .filter((c) => {
        if (chargingStatusFilter && c.status.toUpperCase() !== chargingStatusFilter) return false;
        if (
          searchKeyword &&
          !c.code.toLowerCase().includes(searchKeyword) &&
          !(c.model ?? '').toLowerCase().includes(searchKeyword)
        ) {
          return false;
        }
        return true;
      })
      .map((c) => ({
        id: c.id,
        code: c.code,
        model: c.model ?? null,
        maxPowerKw: c.maxPowerKw,
        parkingSpaceId: c.parkingSpaceId ?? null,
        status: c.status,
        updatedAt: new Date(c.updatedAt).toISOString(),
      }));

    const vehiclesAvailable = vehicles.filter((v) => v.status === VehicleStatus.AVAILABLE).length;
    const parkingAvailable = parkingSpaces.filter(
      (p) => p.status === ParkingSpaceStatus.AVAILABLE
    ).length;
    const parkingUsed = parkingSpaces.filter(
      (p) => p.status === ParkingSpaceStatus.OCCUPIED || p.status === ParkingSpaceStatus.RESERVED
    ).length;
    const chargingOperational = chargingPoints.filter((c) => isChargerOnline(c.status)).length;

    return {
      success: true,
      status: 'success',
      message: 'Lấy chi tiết Hub thành công',
      data: {
        hubId: hub.id,
        name: hub.name,
        address: hub.address ?? null,
        status: hub.status,
        totalParkingCapacity: hub.totalParkingCapacity,
        summary: {
          vehiclesAvailable,
          vehiclesTotal: vehicles.length,
          parkingAvailable,
          parkingUsed,
          parkingTotal: parkingSpaces.length,
          chargingOperational,
          chargingTotal: chargingPoints.length,
        },
        parkingSpaces: mappedParkingSpaces,
        vehicles: mappedVehicles,
        chargingPoints: mappedChargingPoints,
      },
    };
  }

  /**
   * UI-12: PATCH /api/v1/hubs/:hubId/resources/vehicles/:vehicleId
   */
  async updateHubVehicle(
    hubId: string,
    vehicleId: string,
    payload: { status?: string; currentBatterySoc?: number },
    actor?: AuthUserPayload
  ): Promise<HubResourceVehicleDto> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError(
        'Không tìm thấy thông tin Hub có ID tương ứng.',
        HubErrorCode.HUB_NOT_FOUND
      );
    }

    this.assertHubScopeAccess(hub.id, actor);

    const updates: Record<string, any> = {};
    if (payload.status !== undefined) {
      const normalizedStatus = String(payload.status).toUpperCase() as VehicleStatus;
      if (!Object.values(VehicleStatus).includes(normalizedStatus)) {
        throw new BadRequestError(
          `Trạng thái xe '${payload.status}' không hợp lệ.`,
          HubErrorCode.INVALID_RESOURCE_STATUS
        );
      }
      updates.status = normalizedStatus;
    }

    if (payload.currentBatterySoc !== undefined) {
      const soc = Number(payload.currentBatterySoc);
      if (!Number.isFinite(soc) || soc < 0 || soc > 100) {
        throw new BadRequestError(
          'Mức pin currentBatterySoc phải nằm trong khoảng 0 - 100.',
          HubErrorCode.INVALID_RESOURCE_STATUS
        );
      }
      updates.currentBatterySoc = soc;
    }

    const updated = await this.hubRepo.updateVehicleAtHub(hub.id, vehicleId, updates);
    if (!updated) {
      throw new NotFoundError(
        `Không tìm thấy xe '${vehicleId}' tại Hub '${hub.name}'.`,
        HubErrorCode.RESOURCE_NOT_FOUND
      );
    }

    const vehicleTypes = await this.hubRepo.getVehicleTypes();
    const vehicleTypesById = new Map(vehicleTypes.map((t) => [t.id, t]));

    eventBus?.emit?.('vehicle.statusChanged', {
      hubId: hub.id,
      vehicleId: updated.id,
      status: updated.status,
      currentBatterySoc: updated.currentBatterySoc,
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: hub.id });

    return {
      id: updated.id,
      code: updated.code,
      plateNumber: updated.plateNumber ?? null,
      vehicleTypeId: updated.vehicleTypeId,
      type: mapCategory(updated.vehicleTypeId, vehicleTypesById),
      status: updated.status,
      currentBatterySoc: updated.currentBatterySoc,
      currentParkingSpaceId: updated.currentParkingSpaceId ?? null,
      totalDistanceKm: updated.totalDistanceKm,
      updatedAt: new Date(updated.updatedAt).toISOString(),
    };
  }

  /**
   * UI-12: PATCH /api/v1/hubs/:hubId/resources/parking-spaces/:spaceId
   */
  async updateHubParkingSpace(
    hubId: string,
    spaceId: string,
    payload: { status?: string; allocationType?: string },
    actor?: AuthUserPayload
  ): Promise<HubResourceParkingSpaceDto> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError(
        'Không tìm thấy thông tin Hub có ID tương ứng.',
        HubErrorCode.HUB_NOT_FOUND
      );
    }

    this.assertHubScopeAccess(hub.id, actor);

    const updates: Record<string, any> = {};
    if (payload.status !== undefined) {
      const normalizedStatus = String(payload.status).toUpperCase() as ParkingSpaceStatus;
      if (!Object.values(ParkingSpaceStatus).includes(normalizedStatus)) {
        throw new BadRequestError(
          `Trạng thái ô đỗ xe '${payload.status}' không hợp lệ.`,
          HubErrorCode.INVALID_RESOURCE_STATUS
        );
      }
      updates.status = normalizedStatus;
    }

    if (payload.allocationType !== undefined) {
      const normalizedAlloc = String(payload.allocationType).toUpperCase() as SpaceAllocationType;
      if (!Object.values(SpaceAllocationType).includes(normalizedAlloc)) {
        throw new BadRequestError(
          `Loại phân bổ ô đỗ '${payload.allocationType}' không hợp lệ.`,
          HubErrorCode.INVALID_RESOURCE_STATUS
        );
      }
      updates.allocationType = normalizedAlloc;
    }

    const updated = await this.hubRepo.updateParkingSpaceAtHub(hub.id, spaceId, updates);
    if (!updated) {
      throw new NotFoundError(
        `Không tìm thấy ô đỗ '${spaceId}' tại Hub '${hub.name}'.`,
        HubErrorCode.RESOURCE_NOT_FOUND
      );
    }

    eventBus?.emit?.('hub.resourcesUpdated', { hubId: hub.id });

    return {
      id: updated.id,
      slotNumber: updated.slotNumber,
      allocationType: updated.allocationType,
      allowedVehicleType: updated.allowedVehicleType,
      status: updated.status,
      updatedAt: new Date(updated.updatedAt).toISOString(),
    };
  }

  /**
   * UI-12: PATCH /api/v1/hubs/:hubId/resources/charging-points/:pointId
   */
  async updateHubChargingPoint(
    hubId: string,
    pointId: string,
    payload: { status?: string },
    actor?: AuthUserPayload
  ): Promise<HubResourceChargingPointDto> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError(
        'Không tìm thấy thông tin Hub có ID tương ứng.',
        HubErrorCode.HUB_NOT_FOUND
      );
    }

    this.assertHubScopeAccess(hub.id, actor);

    if (!payload.status) {
      throw new BadRequestError(
        'Vui lòng cung cấp trạng thái mới cho trụ sạc.',
        HubErrorCode.INVALID_RESOURCE_STATUS
      );
    }

    const normalizedStatus = String(payload.status).toUpperCase() as ChargingPointStatus;
    if (!Object.values(ChargingPointStatus).includes(normalizedStatus)) {
      throw new BadRequestError(
        `Trạng thái trụ sạc '${payload.status}' không hợp lệ.`,
        HubErrorCode.INVALID_RESOURCE_STATUS
      );
    }

    const updated = await this.hubRepo.updateChargingPointAtHub(hub.id, pointId, {
      status: normalizedStatus,
    });
    if (!updated) {
      throw new NotFoundError(
        `Không tìm thấy trụ sạc '${pointId}' tại Hub '${hub.name}'.`,
        HubErrorCode.RESOURCE_NOT_FOUND
      );
    }

    eventBus?.emit?.('chargingStation.statusChanged', {
      hubId: hub.id,
      chargingPointId: updated.id,
      status: updated.status,
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: hub.id });

    return {
      id: updated.id,
      code: updated.code,
      model: updated.model ?? null,
      maxPowerKw: updated.maxPowerKw,
      parkingSpaceId: updated.parkingSpaceId ?? null,
      status: updated.status,
      updatedAt: new Date(updated.updatedAt).toISOString(),
    };
  }

  // ADDED: UI-12 Create Hub in PostgreSQL
  async createHub(payload: {
    id?: string;
    name?: string;
    address?: string | null;
    latitude?: number;
    longitude?: number;
    totalParkingCapacity?: number;
    status?: string;
  }) {
    const name = String(payload.name ?? '').trim();
    if (!name) {
      throw new BadRequestError(
        'Tên Hub (name) không được để trống.',
        HubErrorCode.INVALID_RESOURCE_STATUS
      );
    }

    const rawStatus = payload.status
      ? String(payload.status).toUpperCase()
      : HubStatus.ACTIVE;
    const status =
      rawStatus === 'DEACTIVATED'
        ? HubStatus.INACTIVE
        : Object.values(HubStatus).includes(rawStatus as HubStatus)
          ? (rawStatus as HubStatus)
          : HubStatus.ACTIVE;

    const created = await this.hubRepo.create({
      ...(payload.id ? { id: payload.id } : {}),
      name,
      address: payload.address ?? null,
      latitude: Number.isFinite(Number(payload.latitude))
        ? Number(payload.latitude)
        : 10.8805,
      longitude: Number.isFinite(Number(payload.longitude))
        ? Number(payload.longitude)
        : 106.8054,
      totalParkingCapacity: Number.isFinite(Number(payload.totalParkingCapacity))
        ? Number(payload.totalParkingCapacity)
        : 20,
      status,
    });

    this.activeHubsCache = null;
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: created.id });
    return created;
  }

  // ADDED: UI-12 Update Hub metadata / status in PostgreSQL
  async updateHub(
    hubId: string,
    payload: {
      name?: string;
      address?: string | null;
      latitude?: number;
      longitude?: number;
      totalParkingCapacity?: number;
      status?: string;
    }
  ) {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError(
        'Không tìm thấy thông tin Hub có ID tương ứng.',
        HubErrorCode.HUB_NOT_FOUND
      );
    }

    const updates: Partial<typeof hub> = {};
    if (payload.name !== undefined) {
      const name = String(payload.name).trim();
      if (!name) {
        throw new BadRequestError(
          'Tên Hub không được để trống.',
          HubErrorCode.INVALID_RESOURCE_STATUS
        );
      }
      updates.name = name;
    }
    if (payload.address !== undefined) updates.address = payload.address;
    if (
      payload.latitude !== undefined &&
      Number.isFinite(Number(payload.latitude))
    ) {
      updates.latitude = Number(payload.latitude);
    }
    if (
      payload.longitude !== undefined &&
      Number.isFinite(Number(payload.longitude))
    ) {
      updates.longitude = Number(payload.longitude);
    }
    if (
      payload.totalParkingCapacity !== undefined &&
      Number.isFinite(Number(payload.totalParkingCapacity))
    ) {
      updates.totalParkingCapacity = Number(payload.totalParkingCapacity);
    }
    if (payload.status !== undefined) {
      const rawStatus = String(payload.status).toUpperCase();
      const mappedStatus =
        rawStatus === 'DEACTIVATED'
          ? HubStatus.INACTIVE
          : (rawStatus as HubStatus);
      if (!Object.values(HubStatus).includes(mappedStatus)) {
        throw new BadRequestError(
          `Trạng thái Hub '${payload.status}' không hợp lệ.`,
          HubErrorCode.INVALID_RESOURCE_STATUS
        );
      }
      updates.status = mappedStatus;
    }

    const updated = await this.hubRepo.update(hub.id, updates);
    this.activeHubsCache = null;
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: hub.id });
    return updated;
  }

  // ADDED: UI-12 Add new charging point at Hub in PostgreSQL
  async createHubChargingPoint(
    hubId: string,
    payload: {
      code?: string;
      model?: string;
      maxPowerKw?: number;
      power?: number;
      connector?: string;
      parkingSpaceId?: string | null;
      status?: string;
    },
    actor?: AuthUserPayload
  ): Promise<HubResourceChargingPointDto> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError(
        'Không tìm thấy thông tin Hub có ID tương ứng.',
        HubErrorCode.HUB_NOT_FOUND
      );
    }

    this.assertHubScopeAccess(hub.id, actor);

    const existingPoints = await this.hubRepo.getChargingPointsByHubId(hub.id);
    const code =
      (payload.code ?? '').trim() ||
      `CP-${String(existingPoints.length + 1).padStart(2, '0')}`;
    const maxPowerKw = Number(payload.maxPowerKw ?? payload.power ?? 22);
    const model =
      (payload.model ?? payload.connector ?? 'AC Wallbox 22kW').trim();
    const rawStatus = String(
      payload.status ?? ChargingPointStatus.AVAILABLE
    ).toUpperCase() as ChargingPointStatus;
    const status =
      rawStatus === ChargingPointStatus.OPERATIONAL
        ? ChargingPointStatus.AVAILABLE
        : Object.values(ChargingPointStatus).includes(rawStatus)
          ? rawStatus
          : ChargingPointStatus.AVAILABLE;

    if (!this.hubRepo.createChargingPointAtHub) {
      throw new BadRequestError(
        'Repository chưa hỗ trợ tạo trụ sạc.',
        HubErrorCode.INVALID_RESOURCE_STATUS
      );
    }

    const created = await this.hubRepo.createChargingPointAtHub(hub.id, {
      code,
      model,
      maxPowerKw: Number.isFinite(maxPowerKw) && maxPowerKw > 0 ? maxPowerKw : 22,
      parkingSpaceId: payload.parkingSpaceId ?? null,
      status,
    });

    eventBus?.emit?.('hub.resourcesUpdated', { hubId: hub.id });

    return {
      id: created.id,
      code: created.code,
      model: created.model ?? null,
      maxPowerKw: created.maxPowerKw,
      parkingSpaceId: created.parkingSpaceId ?? null,
      status: created.status,
      updatedAt: new Date(created.updatedAt).toISOString(),
    };
  }
}
