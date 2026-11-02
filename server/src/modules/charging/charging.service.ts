import { ChargingPointStatus, ChargingSessionStatus, ParkingSpaceStatus } from '@e-mobile-hub/shared/domain/enum';
import { ChargingErrorCode, HubErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { chargingPolicy } from '../../core/configs/config.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../core/errors/app.error.js';
import { addMinutes, isAfter, extractTimezoneOffset, formatIsoWithOffset } from '../../core/utils/time.util.js';
import { Hub } from '../hubs/hub.model.js';
import {
  ChargingPreviewQueryDto,
  ChargingPreviewResponseDto,
  NearbyAlternativeDto,
  SubmitChargingRequestDto,
  SubmitChargingResponseDto,
  ChargingSessionDetailDto,
  StopChargingResponseDto,
  CancelChargingResponseDto,
  SweepChargingResponseDto,
} from './charging.dto.js';
import { ChargingPoint, ChargingSession } from './charging.model.js';
import { ChargingMockRepository } from './repository/charging.mock.repo.js';
import { IChargingRepository } from './repository/charging.repo.js';

export const chargingMockRepository = new ChargingMockRepository();

export class ChargingService {
  constructor(
    private readonly chargingRepo: IChargingRepository = chargingMockRepository
  ) {}

  private parseLeaveBy(leaveByStr: string, now: Date): Date {
    if (!leaveByStr || typeof leaveByStr !== 'string') {
      throw new BadRequestError(
        'Enter the time you plan to leave.',
        ChargingErrorCode.INVALID_LEAVE_BY_TIME
      );
    }

    let leaveDate: Date;
    if (leaveByStr.includes('T') || leaveByStr.includes('-')) {
      leaveDate = new Date(leaveByStr);
    } else {
      const match = /^(\d{1,2}):(\d{2})$/.exec(leaveByStr.trim());
      const hoursStr = match?.[1];
      const minutesStr = match?.[2];

      if (!match || hoursStr === undefined || minutesStr === undefined) {
        throw new BadRequestError(
          'Invalid leave-by time format (HH:mm expected).',
          ChargingErrorCode.INVALID_LEAVE_BY_TIME
        );
      }

      const hours = parseInt(hoursStr, 10);
      const minutes = parseInt(minutesStr, 10);
      if (isNaN(hours) || isNaN(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
        throw new BadRequestError(
          'Invalid leave-by time values.',
          ChargingErrorCode.INVALID_LEAVE_BY_TIME
        );
      }
      leaveDate = new Date(now);
      leaveDate.setHours(hours, minutes, 0, 0);
    }

    if (isNaN(leaveDate.getTime()) || !isAfter(leaveDate, now)) {
      throw new BadRequestError(
        'Choose a leave-by time later than now.',
        ChargingErrorCode.INVALID_LEAVE_BY_TIME
      );
    }

    return leaveDate;
  }

  private calculateDistanceMeters(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number {
    const earthRadiusMeters = 6371e3;
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(deltaPhi / 2) ** 2 +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return Math.round(earthRadiusMeters * c);
  }

  private async getNearbyAlternatives(
    sourceHub: Hub,
    allChargers: ChargingPoint[],
    activeSessions: ChargingSession[]
  ): Promise<NearbyAlternativeDto[]> {
    const allHubs = await this.chargingRepo.listHubs();
    const busyChargerIds = new Set(
      activeSessions
        .filter((s) => s.status === ChargingSessionStatus.CONFIRMED || s.status === ChargingSessionStatus.CHARGING)
        .map((s) => s.chargerId)
    );

    const alternatives: NearbyAlternativeDto[] = [];

    for (const h of allHubs) {
      if (h.id === sourceHub.id) continue;

      const chargersAtHub = allChargers.filter((c) => c.hubId === h.id);
      const freeCount = chargersAtHub.filter(
        (c) =>
          c.status !== ChargingPointStatus.FAULTED &&
          c.status !== ChargingPointStatus.MAINTENANCE &&
          c.status !== ChargingPointStatus.OFFLINE &&
          !busyChargerIds.has(c.id) &&
          c.status !== ChargingPointStatus.OCCUPIED &&
          c.status !== ChargingPointStatus.CHARGING &&
          c.status !== ChargingPointStatus.RESERVED
      ).length;

      if (freeCount > 0) {
        let distance: number | null = null;
        if (
          typeof sourceHub.latitude === 'number' &&
          typeof sourceHub.longitude === 'number' &&
          typeof h.latitude === 'number' &&
          typeof h.longitude === 'number'
        ) {
          distance = this.calculateDistanceMeters(
            sourceHub.latitude,
            sourceHub.longitude,
            h.latitude,
            h.longitude
          );
        }

        const distanceText = distance != null ? ` · ${distance} m away` : '';
        alternatives.push({
          hubId: h.id,
          hubName: h.name,
          availablePorts: freeCount,
          distanceMeters: distance,
          details: `${freeCount} port${freeCount === 1 ? '' : 's'}${distanceText}`,
        });
      }
    }

    alternatives.sort((a, b) => (a.distanceMeters ?? 999999) - (b.distanceMeters ?? 999999));
    return alternatives.slice(0, 3);
  }

  async getChargingPreview(
    query: ChargingPreviewQueryDto,
    now: Date = new Date()
  ): Promise<ChargingPreviewResponseDto> {
    const battery = Number(query.battery);
    if (!Number.isInteger(battery) || battery < 0 || battery > 100) {
      throw new BadRequestError(
        'Enter your battery level (0–100%).',
        ChargingErrorCode.INVALID_BATTERY_LEVEL
      );
    }

    if (battery >= chargingPolicy.targetBattery) {
      throw new BadRequestError(
        `Charging is offered below ${chargingPolicy.targetBattery}%.`,
        ChargingErrorCode.BATTERY_ABOVE_THRESHOLD
      );
    }

    const leaveDate = this.parseLeaveBy(query.leaveBy, now);

    const hub = await this.chargingRepo.findHubById(query.hubId);
    if (!hub) {
      throw new NotFoundError(`Hub ${query.hubId} not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const chargersAtHub = await this.chargingRepo.listChargersByHub(hub.id);
    const operationalChargers = chargersAtHub.filter(
      (c) =>
        c.status !== ChargingPointStatus.FAULTED &&
        c.status !== ChargingPointStatus.MAINTENANCE &&
        c.status !== ChargingPointStatus.OFFLINE
    );

    const allChargers = await this.chargingRepo.listAllChargers();
    const activeSessionsAtHub = await this.chargingRepo.findActiveSessionsByHub(hub.id);

    if (operationalChargers.length === 0) {
      const nearbyAlternatives = await this.getNearbyAlternatives(
        hub,
        allChargers,
        activeSessionsAtHub
      );
      return {
        state: 'REJECTED',
        title: 'No compatible port',
        description: `${hub.name} has no working charging port right now. Choose a nearby hub.`,
        nearbyAlternatives,
      };
    }

    const lowBattery = battery < chargingPolicy.priorityBattery;
    const leavingSoonHoursDiff = (leaveDate.getTime() - now.getTime()) / (1000 * 60 * 60);
    const leavingSoon = leavingSoonHoursDiff <= chargingPolicy.leavingSoonThresholdHours;
    const isPriority = lowBattery || leavingSoon;

    const busyChargerIds = new Set(
      activeSessionsAtHub
        .filter((s) => s.status === ChargingSessionStatus.CONFIRMED || s.status === ChargingSessionStatus.CHARGING)
        .map((s) => s.chargerId)
    );

    const freeChargers = operationalChargers.filter(
      (c) =>
        !busyChargerIds.has(c.id) &&
        c.status !== ChargingPointStatus.OCCUPIED &&
        c.status !== ChargingPointStatus.CHARGING &&
        c.status !== ChargingPointStatus.RESERVED
    );

    const firstFree = freeChargers[0];
    if (firstFree) {
      const preferred = (query.preferredChargerId
        ? freeChargers.find((c) => c.id === query.preferredChargerId)
        : null) ?? firstFree;

      const portIndex = chargersAtHub.findIndex((c) => c.id === preferred.id) + 1;
      const portNumber = portIndex > 0 ? portIndex : 1;

      let title: string;
      let description: string;

      if (isPriority) {
        const reasons = [
          lowBattery && `Battery under ${chargingPolicy.priorityBattery}%`,
          leavingSoon && `leaving at ${query.leaveBy}`,
        ].filter(Boolean);

        const reasonText = reasons.join(' and ');
        title = 'Port assigned by priority';
        description = `${reasonText.charAt(0).toUpperCase()}${reasonText.slice(1)} → high priority. Expected start within 5 min at Charger ${preferred.code}.`;
      } else {
        title = 'Port available now';
        description = `Expected start within 5 min at Charger ${preferred.code}.`;
      }

      return {
        state: 'ASSIGNED',
        title,
        description,
        charger: {
          id: preferred.id,
          code: preferred.code,
          powerKw: preferred.maxPowerKw,
          port: portNumber,
        },
      };
    }

    const nearbyAlternatives = await this.getNearbyAlternatives(
      hub,
      allChargers,
      activeSessionsAtHub
    );

    return {
      state: 'UNAVAILABLE',
      title: 'All ports currently occupied',
      description: `All chargers at ${hub.name} are in use. Try a nearby hub with free ports.`,
      nearbyAlternatives,
    };
  }

  async createChargingRequest(
    dto: SubmitChargingRequestDto,
    userId: string = 'user-student-1',
    now: Date = new Date()
  ): Promise<SubmitChargingResponseDto> {
    const battery = Number(dto.battery);
    if (!Number.isInteger(battery) || battery < 0 || battery > 100) {
      throw new BadRequestError(
        'Enter your battery level (0–100%).',
        ChargingErrorCode.INVALID_BATTERY_LEVEL
      );
    }

    if (battery >= chargingPolicy.targetBattery) {
      throw new BadRequestError(
        `Charging is offered below ${chargingPolicy.targetBattery}%.`,
        ChargingErrorCode.BATTERY_ABOVE_THRESHOLD
      );
    }

    this.parseLeaveBy(dto.leaveBy, now);

    const vehicleText =
      dto.vehicleLabel ||
      (dto.bookingCode ? `Your EV · space ${dto.bookingCode}` : 'Your EV');

    const activeSession = await this.chargingRepo.findActiveSessionByVehicle(
      vehicleText,
      dto.bookingCode ?? null
    );

    if (activeSession) {
      throw new BadRequestError(
        'An active charging request or session already exists for this vehicle.',
        ChargingErrorCode.ACTIVE_SESSION_EXISTS
      );
    }

    const hub = await this.chargingRepo.findHubById(dto.hubId);
    if (!hub) {
      throw new NotFoundError(`Hub ${dto.hubId} not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const chargersAtHub = await this.chargingRepo.listChargersByHub(hub.id);
    const operationalChargers = chargersAtHub.filter(
      (c) =>
        c.status !== ChargingPointStatus.FAULTED &&
        c.status !== ChargingPointStatus.MAINTENANCE &&
        c.status !== ChargingPointStatus.OFFLINE
    );

    if (operationalChargers.length === 0) {
      throw new BadRequestError(
        `${hub.name} has no working charging port right now.`,
        ChargingErrorCode.NO_COMPATIBLE_PORT_AT_HUB
      );
    }

    const activeSessionsAtHub = await this.chargingRepo.findActiveSessionsByHub(hub.id);
    const busyChargerIds = new Set(
      activeSessionsAtHub
        .filter((s) => s.status === ChargingSessionStatus.CONFIRMED || s.status === ChargingSessionStatus.CHARGING)
        .map((s) => s.chargerId)
    );

    const freeChargers = operationalChargers.filter(
      (c) =>
        !busyChargerIds.has(c.id) &&
        c.status !== ChargingPointStatus.OCCUPIED &&
        c.status !== ChargingPointStatus.CHARGING &&
        c.status !== ChargingPointStatus.RESERVED
    );

    const firstFree = freeChargers[0];
    if (!firstFree) {
      throw new ConflictError(
        `All charging ports at ${hub.name} are currently occupied. Please choose a nearby hub.`,
        ChargingErrorCode.CHARGING_PORTS_FULL
      );
    }

    const chosenCharger = (dto.preferredChargerId
      ? freeChargers.find((c) => c.id === dto.preferredChargerId)
      : null) ?? firstFree;

    const portIndex = chargersAtHub.findIndex((c) => c.id === chosenCharger.id) + 1;
    const portNumber = portIndex > 0 ? portIndex : 1;

    const holdUntil = addMinutes(now, chargingPolicy.portHoldMinutes);
    const timezoneOffset = dto.timezoneOffset ? extractTimezoneOffset(dto.timezoneOffset, '+07:00') : '+07:00';

    const sessionId = `CHG-${Math.floor(1000 + Math.random() * 9000)}`;

    const session: ChargingSession = {
      id: sessionId,
      hubId: hub.id,
      hubName: hub.name,
      chargerId: chosenCharger.id,
      chargerCode: chosenCharger.code,
      port: portNumber,
      userId,
      source: dto.vehicleSource,
      vehicleLabel: vehicleText,
      bookingCode: dto.bookingCode ?? null,
      batteryStart: battery,
      targetBattery: chargingPolicy.targetBattery,
      currentBattery: battery,
      leaveBy: dto.leaveBy,
      status: ChargingSessionStatus.CONFIRMED,
      assignedAt: now,
      holdUntil,
      startedAt: null,
      endedAt: null,
      stoppedAt: null,
      finalBattery: null,
      totalEnergyKwh: null,
      rejectReason: null,
      cancelledAt: null,
      timezoneOffset,
      createdAt: now,
      updatedAt: now,
    };

    await this.chargingRepo.updateChargerStatus(
      chosenCharger.id,
      ChargingPointStatus.OCCUPIED
    );

    if (chosenCharger.parkingSpaceId) {
      await this.chargingRepo.updateParkingSpaceStatus(
        chosenCharger.parkingSpaceId,
        ParkingSpaceStatus.OCCUPIED
      );
    }

    await this.chargingRepo.createSession(session);

    return {
      sessionId: session.id,
      status: 'CONFIRMED',
      hubId: hub.id,
      hubName: hub.name,
      chargerId: chosenCharger.id,
      chargerCode: chosenCharger.code,
      port: portNumber,
      batteryStart: session.batteryStart,
      targetBattery: session.targetBattery,
      assignedAt: formatIsoWithOffset(now, timezoneOffset),
      holdUntil: formatIsoWithOffset(holdUntil, timezoneOffset),
    };
  }

  async getSessionDetail(
    sessionId: string,
    now: Date = new Date()
  ): Promise<ChargingSessionDetailDto> {
    const session = await this.chargingRepo.findSessionById(sessionId);
    if (!session) {
      throw new NotFoundError(
        `Charging session ${sessionId} not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    let currentStatus = session.status;
    let currentBattery = session.currentBattery ?? session.batteryStart;
    let finalBattery = session.finalBattery ?? null;
    const offset = session.timezoneOffset || '+07:00';
    let endedAtIso = session.endedAt ? formatIsoWithOffset(session.endedAt, offset) : undefined;
    let remainingMinutes: number | undefined = undefined;

    // 1. If CONFIRMED, check if 10-minute hold window has expired
    if (currentStatus === ChargingSessionStatus.CONFIRMED && session.holdUntil) {
      if (isAfter(now, session.holdUntil)) {
        currentStatus = ChargingSessionStatus.CANCELLED;
        session.status = ChargingSessionStatus.CANCELLED;
        session.cancelledAt = now;
        if (session.chargerId) {
          await this.chargingRepo.updateChargerStatus(session.chargerId, ChargingPointStatus.AVAILABLE);
        }
        await this.chargingRepo.updateSession(session);
      }
    }

    // 2. If CHARGING, calculate dynamic battery level based on elapsed time
    if (currentStatus === ChargingSessionStatus.CHARGING && session.startedAt) {
      const elapsedMs = Math.max(0, now.getTime() - session.startedAt.getTime());
      const percentGained = Math.floor(
        elapsedMs / (chargingPolicy.simulatedSecondsPerPercent * 1000)
      );
      currentBattery = Math.min(session.targetBattery, session.batteryStart + percentGained);

      // Physical charge stops at target SOC (80%), but session stays active until user stops
      if (currentBattery >= session.targetBattery) {
        remainingMinutes = 0;
      } else {
        remainingMinutes = Math.max(
          1,
          Math.ceil(
            ((session.targetBattery - currentBattery) * chargingPolicy.simulatedSecondsPerPercent) / 60
          )
        );
      }
    }

    // Build UI notes and schedule
    let noteTone: 'success' | 'neutral' | 'danger' = 'neutral';
    let noteTitle = '';
    let noteDesc = '';
    let statusText = '';

    const holdUntilStr = session.holdUntil
      ? `${String(session.holdUntil.getHours()).padStart(2, '0')}:${String(session.holdUntil.getMinutes()).padStart(2, '0')}`
      : '';

    switch (currentStatus) {
      case ChargingSessionStatus.CONFIRMED:
        noteTone = 'success';
        noteTitle = 'Plug in within 10 min';
        noteDesc = `Port ${session.port ?? 1} is held for you until ${holdUntilStr}, then it is released for other vehicles.`;
        statusText = `Estimated target: ${session.targetBattery}%`;
        break;
      case ChargingSessionStatus.CHARGING:
        if (currentBattery >= session.targetBattery) {
          noteTone = 'success';
          noteTitle = 'Target battery reached';
          noteDesc = 'Charging complete at 80%. Unplug and stop charging so the space is free for the next student.';
          statusText = `Target ${session.targetBattery}% reached · Ready to unplug`;
        } else {
          noteTone = 'neutral';
          noteTitle = 'Charging in progress';
          noteDesc = 'Keep the vehicle connected until the session is complete.';
          statusText = `Updating in real time · Target ${session.targetBattery}%`;
        }
        break;
      case ChargingSessionStatus.COMPLETED:
        noteTone = 'success';
        noteTitle = 'Charging complete';
        noteDesc = 'Unplug the vehicle so the port is free for the next student.';
        statusText = `Charged from ${session.batteryStart}% to ${finalBattery ?? currentBattery}%`;
        break;
      case ChargingSessionStatus.CANCELLED:
        noteTone = 'neutral';
        noteTitle = 'Request cancelled';
        noteDesc = 'You can request charging again while your vehicle is at the hub.';
        statusText = `Estimated target: ${session.targetBattery}%`;
        break;
      case ChargingSessionStatus.REJECTED:
        noteTone = 'danger';
        noteTitle = 'Request rejected';
        noteDesc = session.rejectReason || 'Choose a nearby hub with a compatible charging port.';
        statusText = `Estimated target: ${session.targetBattery}%`;
        break;
    }

    return {
      id: session.id,
      status: currentStatus,
      hubId: session.hubId,
      hubName: session.hubName,
      chargerId: session.chargerId ?? undefined,
      chargerCode: session.chargerCode,
      port: session.port ?? undefined,
      vehicleLabel: session.vehicleLabel,
      bookingCode: session.bookingCode ?? undefined,
      battery: {
        current: currentStatus === ChargingSessionStatus.COMPLETED ? (finalBattery ?? currentBattery) : currentBattery,
        start: session.batteryStart,
        target: session.targetBattery,
        statusText,
      },
      schedule: {
        assignedAt: session.assignedAt ? formatIsoWithOffset(session.assignedAt, offset) : undefined,
        holdUntil: session.holdUntil ? formatIsoWithOffset(session.holdUntil, offset) : undefined,
        startedAt: session.startedAt ? formatIsoWithOffset(session.startedAt, offset) : undefined,
        endedAt: endedAtIso,
        remainingMinutes,
        leaveBy: session.leaveBy,
      },
      noteCard: {
        tone: noteTone,
        title: noteTitle,
        description: noteDesc,
      },
      totalEnergyKwh: session.totalEnergyKwh ?? undefined,
    };
  }

  async plugInSession(
    sessionId: string,
    now: Date = new Date()
  ): Promise<ChargingSessionDetailDto> {
    const session = await this.chargingRepo.findSessionById(sessionId);
    if (!session) {
      throw new NotFoundError(
        `Charging session ${sessionId} not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    if (session.status !== ChargingSessionStatus.CONFIRMED) {
      throw new BadRequestError(
        `Session cannot be plugged in from its current status: ${session.status}`,
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    if (session.holdUntil && isAfter(now, session.holdUntil)) {
      session.status = ChargingSessionStatus.CANCELLED;
      session.cancelledAt = now;
      if (session.chargerId) {
        const charger = await this.chargingRepo.findChargerById(session.chargerId);
        await this.chargingRepo.updateChargerStatus(session.chargerId, ChargingPointStatus.AVAILABLE);
        if (charger?.parkingSpaceId) {
          await this.chargingRepo.updateParkingSpaceStatus(charger.parkingSpaceId, ParkingSpaceStatus.AVAILABLE);
        }
      }
      await this.chargingRepo.updateSession(session);

      throw new BadRequestError(
        'Port hold period (10 minutes) has expired. Please create a new charging request.',
        ChargingErrorCode.PORT_HOLD_EXPIRED
      );
    }

    session.status = ChargingSessionStatus.CHARGING;
    session.startedAt = now;
    session.currentBattery = session.batteryStart;
    await this.chargingRepo.updateSession(session);

    return this.getSessionDetail(session.id, now);
  }

  async stopCharging(
    sessionId: string,
    now: Date = new Date()
  ): Promise<StopChargingResponseDto> {
    const session = await this.chargingRepo.findSessionById(sessionId);
    if (!session) {
      throw new NotFoundError(
        `Charging session ${sessionId} not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    if (session.status !== ChargingSessionStatus.CHARGING) {
      throw new BadRequestError(
        'Cannot stop session that is not actively charging.',
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    const startedTime = session.startedAt ? session.startedAt.getTime() : now.getTime();
    const elapsedMs = Math.max(0, now.getTime() - startedTime);
    const percentGained = Math.floor(
      elapsedMs / (chargingPolicy.simulatedSecondsPerPercent * 1000)
    );
    const finalBattery = Math.min(session.targetBattery, session.batteryStart + percentGained);
    const chargedDurationMinutes = Math.max(1, Math.round(elapsedMs / 60000));
    const totalEnergyKwh = Number(
      ((finalBattery - session.batteryStart) * 0.05).toFixed(2)
    );

    session.status = ChargingSessionStatus.COMPLETED;
    session.stoppedAt = now;
    session.endedAt = now;
    session.finalBattery = finalBattery;
    session.totalEnergyKwh = totalEnergyKwh;
    await this.chargingRepo.updateSession(session);

    if (session.chargerId) {
      const charger = await this.chargingRepo.findChargerById(session.chargerId);
      await this.chargingRepo.updateChargerStatus(session.chargerId, ChargingPointStatus.AVAILABLE);
      if (charger?.parkingSpaceId) {
        await this.chargingRepo.updateParkingSpaceStatus(charger.parkingSpaceId, ParkingSpaceStatus.AVAILABLE);
      }
    }

    const offset = session.timezoneOffset || '+07:00';

    return {
      sessionId: session.id,
      status: 'COMPLETED',
      finalBattery,
      chargedDurationMinutes,
      totalEnergyKwh,
      endedAt: formatIsoWithOffset(now, offset),
    };
  }

  async cancelSession(
    sessionId: string,
    now: Date = new Date()
  ): Promise<CancelChargingResponseDto> {
    const session = await this.chargingRepo.findSessionById(sessionId);
    if (!session) {
      throw new NotFoundError(
        `Charging session ${sessionId} not found`,
        ChargingErrorCode.CHARGING_SESSION_NOT_FOUND
      );
    }

    if (session.status !== ChargingSessionStatus.CONFIRMED) {
      throw new BadRequestError(
        'Only confirmed holding requests can be cancelled. Use stop charging if already charging.',
        ChargingErrorCode.CHARGING_SESSION_INVALID_STATUS
      );
    }

    session.status = ChargingSessionStatus.CANCELLED;
    session.cancelledAt = now;
    await this.chargingRepo.updateSession(session);

    if (session.chargerId) {
      const charger = await this.chargingRepo.findChargerById(session.chargerId);
      await this.chargingRepo.updateChargerStatus(session.chargerId, ChargingPointStatus.AVAILABLE);
      if (charger?.parkingSpaceId) {
        await this.chargingRepo.updateParkingSpaceStatus(charger.parkingSpaceId, ParkingSpaceStatus.AVAILABLE);
      }
    }

    const offset = session.timezoneOffset || '+07:00';

    return {
      sessionId: session.id,
      status: 'CANCELLED',
      cancelledAt: formatIsoWithOffset(now, offset),
      message: 'Charging request cancelled successfully.',
    };
  }

  async sweepChargingSessions(
    now: Date = new Date()
  ): Promise<SweepChargingResponseDto> {
    const activeSessions = await this.chargingRepo.findActiveSessions();
    let expiredHoldCount = 0;
    let autoCompletedCount = 0;
    const releasedChargerIds: string[] = [];

    for (const session of activeSessions) {
      // 1. Sweep expired 10-minute port holds
      if (session.status === ChargingSessionStatus.CONFIRMED && session.holdUntil) {
        if (isAfter(now, session.holdUntil)) {
          session.status = ChargingSessionStatus.CANCELLED;
          session.cancelledAt = now;
          if (session.chargerId) {
            const charger = await this.chargingRepo.findChargerById(session.chargerId);
            await this.chargingRepo.updateChargerStatus(session.chargerId, ChargingPointStatus.AVAILABLE);
            if (charger?.parkingSpaceId) {
              await this.chargingRepo.updateParkingSpaceStatus(charger.parkingSpaceId, ParkingSpaceStatus.AVAILABLE);
            }
            releasedChargerIds.push(session.chargerId);
          }
          await this.chargingRepo.updateSession(session);
          expiredHoldCount++;
        }
      }

      // 2. Track charging progress up to 80% SOC (Overstay protection: do NOT release until user stops)
      if (session.status === ChargingSessionStatus.CHARGING && session.startedAt) {
        const elapsedMs = Math.max(0, now.getTime() - session.startedAt.getTime());
        const percentGained = Math.floor(
          elapsedMs / (chargingPolicy.simulatedSecondsPerPercent * 1000)
        );
        const currentBattery = Math.min(session.targetBattery, session.batteryStart + percentGained);

        if (session.currentBattery !== currentBattery) {
          session.currentBattery = currentBattery;
          await this.chargingRepo.updateSession(session);
        }
      }
    }

    return {
      expiredHoldCount,
      autoCompletedCount,
      releasedChargerIds,
    };
  }

  async listSessions(
    userId?: string | undefined,
    hubId?: string | undefined,
    status?: ChargingSessionStatus | undefined
  ): Promise<ChargingSession[]> {
    return this.chargingRepo.listSessions({ userId, hubId, status });
  }
}

export const chargingService = new ChargingService();
