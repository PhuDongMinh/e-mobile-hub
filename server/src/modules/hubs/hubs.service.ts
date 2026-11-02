import {
  HubStatus,
  VehicleStatus,
  VehicleCategory,
  ParkingSpaceStatus,
  ChargingPointStatus,
  ReservationStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { HubErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { BadRequestError, NotFoundError } from '../../core/errors/app.error.js';
import { IHubRepository } from './repository/hubs.repo.js';
import { hubMockRepository } from './repository/hubs.mock.repo.js';
import {
  HubServiceMode,
  SearchHubsRequestDto,
  HubSearchResultItemDto,
  SearchHubsResponseDto,
  HubVehicleItemDto,
  HubSlotItemDto,
} from './hub.dto.js';
import { VehicleType } from '../vehicles/vehicle.model.js';

// Geographic bounds for VNU-HCM University Village (Làng Đại học Quốc gia - Thủ Đức, Dĩ An)
export const UNIVERSITY_VILLAGE_BOUNDS = {
  minLat: 10.84,
  maxLat: 10.915,
  minLng: 106.75,
  maxLng: 106.84,
} as const;

export const DEFAULT_SEARCH_RADIUS_METERS = 5000;

function isWithinUniversityVillage(lat: number, lng: number): boolean {
  return (
    lat >= UNIVERSITY_VILLAGE_BOUNDS.minLat &&
    lat <= UNIVERSITY_VILLAGE_BOUNDS.maxLat &&
    lng >= UNIVERSITY_VILLAGE_BOUNDS.minLng &&
    lng <= UNIVERSITY_VILLAGE_BOUNDS.maxLng
  );
}

function parseCoordinate(
  rawValue: unknown,
  fieldName: string
): number | undefined {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return undefined;
  }
  const num = Number(rawValue);
  if (!Number.isFinite(num)) {
    throw new BadRequestError(`Invalid ${fieldName} parameter`, HubErrorCode.INVALID_COORDINATES);
  }
  return num;
}

function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000; // Earth radius in meters
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function normalizeServiceMode(service?: string): HubServiceMode {
  if (!service) return 'ride';
  const normalized = service.toLowerCase().trim();
  if (normalized === 'ride') return 'ride';
  if (normalized === 'park' || normalized === 'parking') return 'parking';
  if (normalized === 'charge' || normalized === 'charging') return 'charging';
  throw new BadRequestError(
    `Invalid service type '${service}'. Allowed values: ride, parking, charging`,
    HubErrorCode.INVALID_SERVICE_TYPE
  );
}

function isTimeOverlapping(
  startA: Date,
  endA: Date,
  startB: Date,
  endB: Date
): boolean {
  return startA < endB && endA > startB;
}

function mapVehicleCategoryLabel(
  vehicleTypeId: string,
  vehicleTypes: VehicleType[]
): 'E-BIKE' | 'E-MOTORCYCLE' | 'E_MOPED' {
  if (vehicleTypeId === 'type-3') return 'E_MOPED';
  const found = vehicleTypes.find((t) => t.id === vehicleTypeId);
  if (!found) {
    return vehicleTypeId === 'type-2' ? 'E-MOTORCYCLE' : 'E-BIKE';
  }
  if (found.category === VehicleCategory.E_MOTORCYCLE) return 'E-MOTORCYCLE';
  if (found.category === VehicleCategory.E_MOPED || (found.category as string) === 'E_CAR') return 'E_MOPED';
  return 'E-BIKE';
}

export class HubsService {
  constructor(private readonly hubRepo: IHubRepository = hubMockRepository) {}

  async searchHubs(dto: SearchHubsRequestDto): Promise<SearchHubsResponseDto> {
    const mode = normalizeServiceMode(dto.service);
    const userLat = parseCoordinate(dto.lat ?? dto.latitude ?? dto.startLat, 'latitude');
    const userLng = parseCoordinate(dto.lng ?? dto.longitude ?? dto.startLng, 'longitude');

    const destLat = parseCoordinate(
      dto.destLat ?? dto.destinationLat ?? dto.dropoffLat,
      'destination latitude'
    );
    const destLng = parseCoordinate(
      dto.destLng ?? dto.destinationLng ?? dto.dropoffLng,
      'destination longitude'
    );

    const rawRadius = dto.radius ?? dto.maxDistance;
    let radiusM = DEFAULT_SEARCH_RADIUS_METERS;
    if (rawRadius !== undefined && rawRadius !== null && String(rawRadius).trim() !== '') {
      radiusM = Number(rawRadius);
      if (!Number.isFinite(radiusM) || radiusM <= 0) {
        throw new BadRequestError('Invalid radius parameter', HubErrorCode.INVALID_COORDINATES);
      }
    }

    let queryStart: Date | undefined;
    let queryEnd: Date | undefined;

    if (dto.startTime) {
      queryStart = new Date(dto.startTime);
      if (isNaN(queryStart.getTime())) {
        throw new BadRequestError('Invalid startTime format', HubErrorCode.INVALID_TIME_RANGE);
      }
    }
    if (dto.endTime) {
      queryEnd = new Date(dto.endTime);
      if (isNaN(queryEnd.getTime())) {
        throw new BadRequestError('Invalid endTime format', HubErrorCode.INVALID_TIME_RANGE);
      }
    }
    if (queryStart && queryEnd && queryStart > queryEnd) {
      throw new BadRequestError('startTime must be before endTime', HubErrorCode.INVALID_TIME_RANGE);
    }

    const searchKeyword = (dto.search ?? dto.locationName ?? '').trim();
    const matchedHubs = searchKeyword
      ? await this.hubRepo.findByNameSearch(searchKeyword)
      : await this.hubRepo.findAll();

    // Filter hubs with status = ACTIVE (open) and within University Village (Thủ Đức, Dĩ An)
    const activeHubs = matchedHubs.filter(
      (h) => h.status === HubStatus.ACTIVE && isWithinUniversityVillage(h.latitude, h.longitude)
    );
    const vehicleTypes = await this.hubRepo.getVehicleTypes();

    const baseHubs: HubSearchResultItemDto[] = [];

    for (const hub of activeHubs) {
      const [
        vehicles,
        parkingSpaces,
        parkingReservations,
        chargingPoints,
        chargingReservations,
      ] = await Promise.all([
        this.hubRepo.getVehiclesByHubId(hub.id),
        this.hubRepo.getParkingSpacesByHubId(hub.id),
        this.hubRepo.getParkingReservationsByHubId(hub.id),
        this.hubRepo.getChargingPointsByHubId(hub.id),
        this.hubRepo.getChargingReservationsByHubId(hub.id),
      ]);

      const availableVehicles = vehicles.filter((v) => v.status === VehicleStatus.AVAILABLE);
      let eBikeCount = 0;
      let eMotorcycleCount = 0;
      let eMopedCount = 0;

      for (const v of availableVehicles) {
        const label = mapVehicleCategoryLabel(v.vehicleTypeId, vehicleTypes);
        if (label === 'E-BIKE') eBikeCount++;
        else if (label === 'E-MOTORCYCLE') eMotorcycleCount++;
        else eMopedCount++;
      }

      // Calculate parking availability (taking into account time window if provided)
      const activeReservedSpaceIds = new Set<string>();
      if (queryStart && queryEnd) {
        for (const res of parkingReservations) {
          if (
            (res.status === ReservationStatus.PENDING ||
              res.status === ReservationStatus.CONFIRMED ||
              res.status === ReservationStatus.CHECKED_IN) &&
            isTimeOverlapping(queryStart, queryEnd, new Date(res.startTime), new Date(res.endTime))
          ) {
            activeReservedSpaceIds.add(res.parkingSpaceId);
          }
        }
      }

      const availParkingSpaces = parkingSpaces.filter(
        (p) => p.status === ParkingSpaceStatus.AVAILABLE && !activeReservedSpaceIds.has(p.id)
      ).length;
      const occupiedParkingSpaces = parkingSpaces.filter(
        (p) =>
          p.status === ParkingSpaceStatus.OCCUPIED ||
          p.status === ParkingSpaceStatus.RESERVED ||
          activeReservedSpaceIds.has(p.id)
      ).length;

      // Calculate charging availability
      const operationalPoints = chargingPoints.filter(
        (c) => c.status === ChargingPointStatus.OPERATIONAL
      );
      let overlappingChargingCount = 0;
      if (queryStart && queryEnd) {
        overlappingChargingCount = chargingReservations.filter(
          (r) =>
            (r.status === ReservationStatus.PENDING ||
              r.status === ReservationStatus.CONFIRMED ||
              r.status === ReservationStatus.CHECKED_IN) &&
            isTimeOverlapping(queryStart, queryEnd, new Date(r.startTime), new Date(r.endTime))
        ).length;
      }

      const availablePorts = Math.max(0, operationalPoints.length - overlappingChargingCount);
      const maxPowerKw =
        chargingPoints.length > 0
          ? Math.max(...chargingPoints.map((c) => c.maxPowerKw || 0))
          : 0;

      // Compute latest updatedAt timestamp across hub & its resources
      const timestamps: number[] = [new Date(hub.updatedAt).getTime()];
      for (const v of vehicles) timestamps.push(new Date(v.updatedAt).getTime());
      for (const p of parkingSpaces) timestamps.push(new Date(p.updatedAt).getTime());
      for (const c of chargingPoints) timestamps.push(new Date(c.updatedAt).getTime());
      const latestTimestamp = new Date(Math.max(...timestamps.filter(Number.isFinite))).toISOString();

      const hubItem: HubSearchResultItemDto = {
        id: hub.id,
        hubId: hub.id,
        name: hub.name,
        address: hub.address ?? null,
        latitude: hub.latitude,
        longitude: hub.longitude,
        location: {
          latitude: hub.latitude,
          longitude: hub.longitude,
        },
        totalParkingCapacity: hub.totalParkingCapacity,
        resources: {
          vehicles: {
            'e-bike': eBikeCount,
            'e-motocycle': eMotorcycleCount,
            'e-motorcycle': eMotorcycleCount,
            'e-moped': eMopedCount,
          },
          parkingSpace: availParkingSpaces,
          charginPoint: availablePorts,
          chargingPoint: availablePorts,
        },
        parking: {
          availSpace: availParkingSpaces,
          occupiedSpace: occupiedParkingSpaces,
          totalSpace: hub.totalParkingCapacity || parkingSpaces.length,
        },
        charging: {
          availablePorts,
          totalPorts: chargingPoints.length,
          queueLength: overlappingChargingCount,
          powerKw: maxPowerKw,
          status: availablePorts > 0 ? 'available' : 'unavailable',
        },
        status: mode === 'parking' ? 'open' : 'OPEN',
        updatedAt: latestTimestamp,
      };

      baseHubs.push(hubItem);
    }

    let results: HubSearchResultItemDto[];
    if (userLat !== undefined && userLng !== undefined) {
      results = baseHubs
        .map((hub) => {
          const distance = calculateDistanceMeters(userLat, userLng, hub.latitude, hub.longitude);
          return {
            ...hub,
            distance,
            distanceM: distance,
          };
        })
        .filter((hub) => (hub.distance ?? 0) <= radiusM)
        .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    } else {
      results = baseHubs;
    }

    let dropoffHubs: HubSearchResultItemDto[] | undefined;
    if (destLat !== undefined && destLng !== undefined) {
      dropoffHubs = baseHubs
        .map((hub) => {
          const distance = calculateDistanceMeters(destLat, destLng, hub.latitude, hub.longitude);
          return {
            ...hub,
            distance,
            distanceM: distance,
          };
        })
        .filter((hub) => (hub.distance ?? 0) <= radiusM)
        .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    }

    return {
      success: true,
      data: {
        hubs: results,
        ...(dropoffHubs !== undefined ? { dropoffHubs } : {}),
      },
      hubs: results,
      ...(dropoffHubs !== undefined ? { dropoffHubs } : {}),
      meta: {
        service: mode,
        ...(userLat !== undefined || destLat !== undefined ? { radiusM } : {}),
        ...(dto.startTime ? { startTime: dto.startTime } : {}),
        ...(dto.endTime ? { endTime: dto.endTime } : {}),
        total: results.length,
        ...(dropoffHubs !== undefined ? { dropoffTotal: dropoffHubs.length } : {}),
      },
    };
  }

  async getHubById(
    hubId: string,
    lat?: number,
    lng?: number
  ): Promise<HubSearchResultItemDto> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError(`Hub '${hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const searchResult = await this.searchHubs({
      service: 'ride',
      lat,
      lng,
      radius: Number.MAX_SAFE_INTEGER,
    });

    const matched = searchResult.data.hubs.find((h) => h.id === hub.id);
    if (!matched) {
      throw new NotFoundError(`Hub '${hubId}' is not active or unavailable`, HubErrorCode.HUB_NOT_FOUND);
    }

    return matched;
  }

  async getHubVehicles(hubId: string, limit?: number): Promise<{ vehicles: HubVehicleItemDto[] }> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError(`Hub '${hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const [vehicles, vehicleTypes] = await Promise.all([
      this.hubRepo.getVehiclesByHubId(hub.id),
      this.hubRepo.getVehicleTypes(),
    ]);

    const availableVehicles = vehicles
      .filter((v) => v.status === VehicleStatus.AVAILABLE)
      .sort((a, b) => b.currentBatterySoc - a.currentBatterySoc);

    const sliced =
      limit && Number.isFinite(limit) && limit > 0
        ? availableVehicles.slice(0, limit)
        : availableVehicles;

    const mapped: HubVehicleItemDto[] = sliced.map((v) => {
      const vType = vehicleTypes.find((t) => t.id === v.vehicleTypeId);
      const maxRangeKm = vType?.maxRangeKm ?? 50;
      const estimatedRange = Math.round((v.currentBatterySoc / 100) * maxRangeKm);

      return {
        id: v.id,
        code: v.code,
        vehicleTypeId: v.vehicleTypeId,
        type: mapVehicleCategoryLabel(v.vehicleTypeId, vehicleTypes),
        status: 'available',
        battery: v.currentBatterySoc,
        currentBatterySoc: v.currentBatterySoc,
        range: estimatedRange,
        totalDistanceKm: v.totalDistanceKm,
        updatedAt: new Date(v.updatedAt).toISOString(),
      };
    });

    return { vehicles: mapped };
  }

  async getHubParkingSlots(hubId: string): Promise<{ updatedAt: string; slots: HubSlotItemDto[] }> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError(`Hub '${hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const parkingSpaces = await this.hubRepo.getParkingSpacesByHubId(hub.id);
    const availableSpaces = parkingSpaces.filter(
      (p) => p.status === ParkingSpaceStatus.AVAILABLE
    );

    const timestamps = parkingSpaces.map((p) => new Date(p.updatedAt).getTime());
    const updatedAt =
      timestamps.length > 0
        ? new Date(Math.max(...timestamps)).toISOString()
        : new Date(hub.updatedAt).toISOString();

    const slots: HubSlotItemDto[] = availableSpaces.map((p, index) => ({
      id: p.id,
      slotNumber: p.slotNumber,
      description: `Slot ${p.slotNumber} near gate ${String.fromCharCode(65 + (index % 3))} (${p.allocationType})`,
      allocationType: p.allocationType,
      allowedVehicleType: p.allowedVehicleType,
      status: 'available',
    }));

    return { updatedAt, slots };
  }

  async getHubChargingSlots(hubId: string): Promise<{ updatedAt: string; slots: HubSlotItemDto[] }> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError(`Hub '${hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const chargingPoints = await this.hubRepo.getChargingPointsByHubId(hub.id);
    const timestamps = chargingPoints.map((c) => new Date(c.updatedAt).getTime());
    const updatedAt =
      timestamps.length > 0
        ? new Date(Math.max(...timestamps)).toISOString()
        : new Date(hub.updatedAt).toISOString();

    const slots: HubSlotItemDto[] = chargingPoints.map((c) => ({
      id: c.id,
      code: c.code,
      description: `${c.model || 'Charger'} (${c.maxPowerKw} kW)`,
      powerKw: c.maxPowerKw,
      status: c.status === ChargingPointStatus.OPERATIONAL ? 'available' : c.status.toLowerCase(),
    }));

    return { updatedAt, slots };
  }
}

export const hubsService = new HubsService();
export default hubsService;
