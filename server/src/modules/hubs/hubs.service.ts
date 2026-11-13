import {
  HubStatus,
  VehicleStatus,
  VehicleCategory,
  ParkingSpaceStatus,
  ChargingPointStatus,
  ReservationStatus,
  SpaceAllocationType,
  Role,
} from '@e-mobile-hub/shared/domain/enum';
import { HubErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../../core/errors/app.error.js';
import { AuthUserPayload } from '../../core/auth/auth.middleware.js';
import { eventBus } from '../../core/events/EventBus.js';
import { IHubRepository, hubRepository } from './repository/index.js';
import {
  HubServiceMode,
  SearchHubsRequestDto,
  HubSearchResultItemDto,
  SearchHubsResponseDto,
  HubVehicleItemDto,
  HubSlotItemDto,
  GetHubResourcesQueryDto,
  HubResourceDetailResponseDto,
  HubResourceParkingSpaceDto,
  HubResourceVehicleDto,
  HubResourceChargingPointDto,
  HubResourceConnectorDto,
} from './hub.dto.js';
import { Vehicle, VehicleType } from '../vehicles/vehicle.model.js';
import { ParkingSpace } from '../parking/parking.model.js';
import { ChargingPoint, ChargingConnector } from '../charging/charging.model.js';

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
  const found = vehicleTypes.find((t) => t.id === vehicleTypeId);
  if (!found) {
    return 'E-BIKE';
  }
  if (found.category === VehicleCategory.E_MOTORCYCLE) return 'E-MOTORCYCLE';
  if (found.category === VehicleCategory.E_MOPED || (found.category as string) === 'E_CAR') return 'E_MOPED';
  return 'E-BIKE';
}

function toHubResourceParkingSpaceDto(space: ParkingSpace): HubResourceParkingSpaceDto {
  return {
    id: space.id,
    slotNumber: space.slotNumber,
    allocationType: space.allocationType,
    allowedVehicleType: space.allowedVehicleType,
    status: space.status,
    updatedAt: new Date(space.updatedAt).toISOString(),
  };
}

function toHubResourceVehicleDto(
  vehicle: Vehicle,
  vehicleTypes: VehicleType[]
): HubResourceVehicleDto {
  const vType = vehicleTypes.find((t) => t.id === vehicle.vehicleTypeId);
  return {
    id: vehicle.id,
    code: vehicle.code,
    plateNumber: vehicle.plateNumber ?? null,
    vehicleTypeId: vehicle.vehicleTypeId,
    type: vType?.category ?? mapVehicleCategoryLabel(vehicle.vehicleTypeId, vehicleTypes),
    status: vehicle.status,
    currentBatterySoc: vehicle.currentBatterySoc,
    currentParkingSpaceId: vehicle.currentParkingSpaceId ?? null,
    totalDistanceKm: vehicle.totalDistanceKm,
    updatedAt: new Date(vehicle.updatedAt).toISOString(),
  };
}

function toHubResourceConnectorDto(connector: ChargingConnector): HubResourceConnectorDto {
  return {
    id: connector.id,
    connectorNumber: connector.connectorNumber,
    type: connector.connectorType,
    status: connector.status,
    maxOutputPowerKw: connector.maxOutputPowerKw,
    parkingSpaceId: connector.parkingSpaceId ?? null,
    updatedAt: new Date(connector.updatedAt).toISOString(),
  };
}

function toHubResourceChargingPointDto(
  point: ChargingPoint,
  connectors: ChargingConnector[]
): HubResourceChargingPointDto {
  const sortedConnectors = [...connectors].sort(
    (a, b) => a.connectorNumber - b.connectorNumber
  );

  return {
    id: point.id,
    code: point.code,
    model: point.model ?? null,
    maxPowerKw: point.maxPowerKw,
    status: point.status,
    connectors: sortedConnectors.map(toHubResourceConnectorDto),
    updatedAt: new Date(point.updatedAt).toISOString(),
  };
}

export class HubsService {
  constructor(private readonly hubRepo: IHubRepository = hubRepository) {}

  private async assertHubScopeAccess(
    targetHubId: string,
    actor?: AuthUserPayload
  ): Promise<void> {
    if (!actor) return;
    if (actor.role === Role.HUB_OPERATOR) {
      if (!actor.managedHubId) {
        throw new ForbiddenError(
          'Hub Operator chỉ có quyền truy cập và thao tác trên Hub mình được phân công quản lý.',
          HubErrorCode.HUB_ACCESS_FORBIDDEN
        );
      }

      let managedId = actor.managedHubId;
      if (managedId !== targetHubId) {
        const managedHub = await this.hubRepo.findById(managedId);
        managedId = managedHub?.id ?? managedId;
      }

      if (managedId !== targetHubId) {
        throw new ForbiddenError(
          'Hub Operator chỉ có quyền truy cập và thao tác trên Hub mình được phân công quản lý.',
          HubErrorCode.HUB_ACCESS_FORBIDDEN
        );
      }
    }
  }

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
        (c) =>
          c.status === ChargingPointStatus.OPERATIONAL ||
          c.status === ChargingPointStatus.AVAILABLE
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
      ...(lat !== undefined ? { lat } : {}),
      ...(lng !== undefined ? { lng } : {}),
      radius: Number.MAX_SAFE_INTEGER,
    });

    const matched = searchResult.data.hubs.find((h) => h.id === hub.id);
    if (!matched) {
      throw new NotFoundError(`Hub '${hubId}' is not active or unavailable`, HubErrorCode.HUB_NOT_FOUND);
    }

    return matched;
  }

  /**
   * UI-12: GET /api/v1/hubs/:hubId/resources
   * Full resource inventory (parkingSpaces, vehicles, chargingPoints + real connectors)
   * for System Operator (any hub) or Hub Operator (only assigned managedHubId).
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

    await this.assertHubScopeAccess(hub.id, actor);

    const [vehicles, vehicleTypes, parkingSpaces, chargingPoints, chargingConnectors] =
      await Promise.all([
        this.hubRepo.getVehiclesByHubId(hub.id),
        this.hubRepo.getVehicleTypes(),
        this.hubRepo.getParkingSpacesByHubId(hub.id),
        this.hubRepo.getChargingPointsByHubId(hub.id),
        this.hubRepo.getChargingConnectorsByHubId(hub.id),
      ]);

    const searchKeyword = (filters.search ?? '').trim().toLowerCase();
    const vehicleStatusFilter = (filters.vehicleStatus ?? '').trim().toUpperCase();
    const parkingStatusFilter = (filters.parkingStatus ?? '').trim().toUpperCase();
    const chargingStatusFilter = (filters.chargingStatus ?? '').trim().toUpperCase();

    const connectorsByPointId = new Map<string, ChargingConnector[]>();
    for (const conn of chargingConnectors) {
      const existingList = connectorsByPointId.get(conn.chargingPointId);
      if (existingList) {
        existingList.push(conn);
      } else {
        connectorsByPointId.set(conn.chargingPointId, [conn]);
      }
    }

    const mappedParkingSpaces: HubResourceParkingSpaceDto[] = parkingSpaces
      .filter((p) => {
        if (parkingStatusFilter && p.status.toUpperCase() !== parkingStatusFilter) return false;
        if (searchKeyword && !p.slotNumber.toLowerCase().includes(searchKeyword)) return false;
        return true;
      })
      .map(toHubResourceParkingSpaceDto);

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
      .map((v) => toHubResourceVehicleDto(v, vehicleTypes));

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
      .map((c) =>
        toHubResourceChargingPointDto(c, connectorsByPointId.get(c.id) ?? [])
      );

    const vehiclesAvailable = vehicles.filter((v) => v.status === VehicleStatus.AVAILABLE).length;
    const parkingAvailable = parkingSpaces.filter(
      (p) => p.status === ParkingSpaceStatus.AVAILABLE
    ).length;
    const parkingUsed = parkingSpaces.filter(
      (p) => p.status === ParkingSpaceStatus.OCCUPIED || p.status === ParkingSpaceStatus.RESERVED
    ).length;
    const chargingOperational = chargingPoints.filter(
      (c) =>
        c.status === ChargingPointStatus.OPERATIONAL ||
        c.status === ChargingPointStatus.AVAILABLE ||
        c.status === ChargingPointStatus.CHARGING
    ).length;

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
   * Operator updates vehicle status or battery level at a hub.
   */
  async updateHubVehicle(
    hubId: string,
    vehicleId: string,
    payload: { status?: string; currentBatterySoc?: number },
    actor?: AuthUserPayload
  ): Promise<HubResourceVehicleDto> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError('Không tìm thấy thông tin Hub có ID tương ứng.', HubErrorCode.HUB_NOT_FOUND);
    }

    await this.assertHubScopeAccess(hub.id, actor);

    const updates: Partial<Vehicle> = {};
    if (payload.status !== undefined) {
      const normalizedStatus = String(payload.status).trim().toUpperCase() as VehicleStatus;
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

    if (Object.keys(updates).length === 0) {
      throw new BadRequestError(
        'Vui lòng cung cấp ít nhất status hoặc currentBatterySoc để cập nhật xe.',
        HubErrorCode.INVALID_RESOURCE_STATUS
      );
    }

    const updated = await this.hubRepo.updateVehicleAtHub(hub.id, vehicleId, updates);
    if (!updated) {
      throw new NotFoundError(
        `Không tìm thấy xe '${vehicleId}' tại Hub '${hub.name}'.`,
        HubErrorCode.RESOURCE_NOT_FOUND
      );
    }

    const vehicleTypes = await this.hubRepo.getVehicleTypes();

    eventBus?.emit?.('vehicle.statusChanged', {
      hubId: hub.id,
      vehicleId: updated.id,
      status: updated.status,
      currentBatterySoc: updated.currentBatterySoc,
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: hub.id });

    return toHubResourceVehicleDto(updated, vehicleTypes);
  }

  /**
   * UI-12: PATCH /api/v1/hubs/:hubId/resources/parking-spaces/:spaceId
   * Operator updates parking space status or allocationType at a hub.
   */
  async updateHubParkingSpace(
    hubId: string,
    spaceId: string,
    payload: { status?: string; allocationType?: string },
    actor?: AuthUserPayload
  ): Promise<HubResourceParkingSpaceDto> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError('Không tìm thấy thông tin Hub có ID tương ứng.', HubErrorCode.HUB_NOT_FOUND);
    }

    await this.assertHubScopeAccess(hub.id, actor);

    const updates: Partial<ParkingSpace> = {};
    if (payload.status !== undefined) {
      const normalizedStatus = String(payload.status).trim().toUpperCase() as ParkingSpaceStatus;
      if (!Object.values(ParkingSpaceStatus).includes(normalizedStatus)) {
        throw new BadRequestError(
          `Trạng thái ô đỗ xe '${payload.status}' không hợp lệ.`,
          HubErrorCode.INVALID_RESOURCE_STATUS
        );
      }
      updates.status = normalizedStatus;
    }

    if (payload.allocationType !== undefined) {
      const normalizedAlloc = String(payload.allocationType).trim().toUpperCase() as SpaceAllocationType;
      if (!Object.values(SpaceAllocationType).includes(normalizedAlloc)) {
        throw new BadRequestError(
          `Loại phân bổ ô đỗ '${payload.allocationType}' không hợp lệ.`,
          HubErrorCode.INVALID_RESOURCE_STATUS
        );
      }
      updates.allocationType = normalizedAlloc;
    }

    if (Object.keys(updates).length === 0) {
      throw new BadRequestError(
        'Vui lòng cung cấp ít nhất status hoặc allocationType để cập nhật ô đỗ.',
        HubErrorCode.INVALID_RESOURCE_STATUS
      );
    }

    const updated = await this.hubRepo.updateParkingSpaceAtHub(hub.id, spaceId, updates);
    if (!updated) {
      throw new NotFoundError(
        `Không tìm thấy ô đỗ '${spaceId}' tại Hub '${hub.name}'.`,
        HubErrorCode.RESOURCE_NOT_FOUND
      );
    }

    eventBus?.emit?.('hub.resourcesUpdated', { hubId: hub.id });

    return toHubResourceParkingSpaceDto(updated);
  }

  /**
   * UI-12: PATCH /api/v1/hubs/:hubId/resources/charging-points/:pointId
   * Operator updates charging point status at a hub.
   */
  async updateHubChargingPoint(
    hubId: string,
    pointId: string,
    payload: { status?: string },
    actor?: AuthUserPayload
  ): Promise<HubResourceChargingPointDto> {
    const hub = await this.hubRepo.findById(hubId);
    if (!hub) {
      throw new NotFoundError('Không tìm thấy thông tin Hub có ID tương ứng.', HubErrorCode.HUB_NOT_FOUND);
    }

    await this.assertHubScopeAccess(hub.id, actor);

    if (!payload.status) {
      throw new BadRequestError(
        'Vui lòng cung cấp trạng thái mới cho trụ sạc.',
        HubErrorCode.INVALID_RESOURCE_STATUS
      );
    }

    const normalizedStatus = String(payload.status).trim().toUpperCase() as ChargingPointStatus;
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

    const connectors = await this.hubRepo.getChargingConnectorsByPointId(updated.id);

    eventBus?.emit?.('chargingStation.statusChanged', {
      hubId: hub.id,
      chargingPointId: updated.id,
      status: updated.status,
    });
    eventBus?.emit?.('hub.resourcesUpdated', { hubId: hub.id });

    return toHubResourceChargingPointDto(updated, connectors);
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
      status:
        c.status === ChargingPointStatus.OPERATIONAL || c.status === ChargingPointStatus.AVAILABLE
          ? 'available'
          : c.status.toLowerCase(),
    }));

    return { updatedAt, slots };
  }
}

export const hubsService = new HubsService();
export default hubsService;
