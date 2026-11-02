import crypto from 'crypto';
import { ReservationStatus, VehicleCategory, ParkingSpaceStatus } from '@e-mobile-hub/shared/domain/enum';
import { ParkingErrorCode, HubErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { BadRequestError, NotFoundError, ConflictError, ForbiddenError } from '../../core/errors/app.error.js';
import { parkingPolicy, noShowPolicy } from '../../core/configs/config.js';
import { addMinutes, subMinutes, diffInMinutes, subHours, isBefore, isAfter, extractTimezoneOffset, formatIsoWithOffset } from '../../core/utils/time.util.js';
import { IParkingRepository } from './repository/parking.repo.js';
import { parkingMockRepository } from './repository/parking.mock.repo.js';
import {
  CheckParkingAvailabilityQueryDto,
  CheckParkingAvailabilityResponseDto,
  CreateParkingReservationRequestDto,
  ParkingReservationItemDto,
  ParkingReservationDetailDto,
  ExtendParkingRequestDto,
  ChangeParkingTimeRequestDto,
  ExtendOptionItemDto,
  SlotAlternativeDto,
  CancelParkingReservationResponseDto,
  SweepExpiredReservationsResponseDto,
  BayFaultReportRequestDto,
  BayFaultResolutionDto,
  ReallocatedReservationItemDto,
} from './parking.dto.js';
import { ParkingReservation, ParkingSpace } from './parking.model.js';

export class ParkingService {
  constructor(private readonly parkingRepo: IParkingRepository = parkingMockRepository) {}

  private validateTimeWindow(startTimeStr: string, endTimeStr: string): { startTime: Date; endTime: Date } {
    const startTime = new Date(startTimeStr);
    const endTime = new Date(endTimeStr);

    if (isNaN(startTime.getTime()) || isNaN(endTime.getTime())) {
      throw new BadRequestError('Invalid startTime or endTime format. ISO 8601 string required', ParkingErrorCode.PARKING_WINDOW_INVALID);
    }

    if (!isBefore(startTime, endTime)) {
      throw new BadRequestError('End time must be after start time', ParkingErrorCode.PARKING_WINDOW_INVALID);
    }

    const durationMinutes = diffInMinutes(endTime, startTime);
    if (durationMinutes < parkingPolicy.minDurationMinutes) {
      throw new BadRequestError(
        `Booking duration must be at least ${parkingPolicy.minDurationMinutes} minutes`,
        ParkingErrorCode.PARKING_WINDOW_INVALID
      );
    }

    const maxDurationMinutes = parkingPolicy.maxDurationHours * 60;
    if (durationMinutes > maxDurationMinutes) {
      throw new BadRequestError(
        `Booking duration cannot exceed ${parkingPolicy.maxDurationHours} hours`,
        ParkingErrorCode.PARKING_WINDOW_INVALID
      );
    }

    const now = new Date();
    const minAllowedStart = subMinutes(now, parkingPolicy.clockToleranceSeconds / 60);
    if (isBefore(startTime, minAllowedStart)) {
      throw new BadRequestError('Start time cannot be in the past', ParkingErrorCode.PARKING_WINDOW_INVALID);
    }

    return { startTime, endTime };
  }

  private async generateUniqueBookingCode(): Promise<string> {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    let isUnique = false;
    let attempts = 0;

    while (!isUnique && attempts < 10) {
      attempts++;
      let suffix = '';
      const randomBytes = crypto.randomBytes(6);
      for (let i = 0; i < 6; i++) {
        const byte = randomBytes[i] ?? 0;
        suffix += chars.charAt(byte % chars.length);
      }
      code = `PK-${suffix}`;

      const existing = await this.parkingRepo.findReservationByCode(code);
      if (!existing) {
        isUnique = true;
      }
    }

    return code;
  }

  private async assertUserNotBlockedByNoShow(userId: string, now: Date): Promise<void> {
    const user = await this.parkingRepo.findUserById(userId);
    if (user?.blockedUntil && isBefore(now, new Date(user.blockedUntil))) {
      throw new ForbiddenError(
        `User is temporarily blocked from making advance reservations due to repeated no-shows. Blocked until ${new Date(user.blockedUntil).toISOString()}`,
        ParkingErrorCode.USER_RESERVATION_BLOCKED_NOSHOW
      );
    }
  }

  private async checkAdvanceQuota(
    hubId: string,
    startTime: Date,
    endTime: Date,
    excludeBookingCode?: string
  ): Promise<{ isAllowed: boolean; maxAllowed: number; currentBookings: number }> {
    const eligibleSlots = await this.parkingRepo.findEligibleParkingSpacesByHubId(hubId);
    const maxAllowed = Math.max(
      parkingPolicy.minAdvanceQuotaSlots,
      Math.ceil(eligibleSlots.length * parkingPolicy.advanceQuotaRatio)
    );

    const overlapping = await this.parkingRepo.findActiveOverlappingReservationsByHub(
      hubId,
      startTime,
      endTime,
      excludeBookingCode
    );

    return {
      isAllowed: overlapping.length < maxAllowed,
      maxAllowed,
      currentBookings: overlapping.length,
    };
  }

  async checkAvailability(query: CheckParkingAvailabilityQueryDto): Promise<CheckParkingAvailabilityResponseDto> {
    const hub = await this.parkingRepo.findHubById(query.hubId);
    if (!hub) {
      throw new NotFoundError(`Hub with id '${query.hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const { startTime, endTime } = this.validateTimeWindow(query.startTime, query.endTime);

    const quota = await this.checkAdvanceQuota(hub.id, startTime, endTime, query.excludeBookingCode);
    if (!quota.isAllowed) {
      return {
        isAvailable: false,
        message: `Advance booking quota reached for this time window (${quota.currentBookings}/${quota.maxAllowed} slots reserved). Remaining slots are reserved for walk-in parking.`,
        availableSpaces: 0,
        conflictedSlot: {
          id: query.slotId || '',
          slotNumber: 'N/A',
        },
        alternatives: {
          otherSlot: null,
        },
      };
    }

    const eligibleSlots = await this.parkingRepo.findEligibleParkingSpacesByHubId(hub.id);
    if (eligibleSlots.length === 0) {
      throw new BadRequestError('Hub has no available parking spaces for private booking', ParkingErrorCode.PARKING_SLOT_UNAVAILABLE);
    }

    const freeSlots: ParkingSpace[] = [];
    for (const s of eligibleSlots) {
      const conflicts = await this.parkingRepo.findConflictingReservations(
        s.id,
        startTime,
        endTime,
        query.excludeBookingCode
      );
      if (conflicts.length === 0) {
        freeSlots.push(s);
      }
    }

    if (query.slotId) {
      const targetSlot = await this.parkingRepo.findParkingSpaceById(query.slotId);
      if (!targetSlot) {
        throw new NotFoundError(`Parking slot with id '${query.slotId}' not found`, ParkingErrorCode.PARKING_SLOT_NOT_FOUND);
      }

      if (targetSlot.hubId !== hub.id) {
        throw new BadRequestError(
          `Slot '${targetSlot.slotNumber}' does not belong to hub '${hub.name}'`,
          ParkingErrorCode.PARKING_SLOT_NOT_FOUND
        );
      }

      const isEligible = eligibleSlots.some((s) => s.id === targetSlot.id);
      if (!isEligible) {
        throw new BadRequestError(
          `Slot '${targetSlot.slotNumber}' is not available for private booking`,
          ParkingErrorCode.PARKING_SLOT_UNAVAILABLE
        );
      }

      const conflicts = await this.parkingRepo.findConflictingReservations(
        targetSlot.id,
        startTime,
        endTime,
        query.excludeBookingCode
      );

      if (conflicts.length > 0) {
        let otherSlotDto: SlotAlternativeDto | null = null;
        for (const s of eligibleSlots) {
          if (s.id !== targetSlot.id) {
            const sConflicts = await this.parkingRepo.findConflictingReservations(
              s.id,
              startTime,
              endTime,
              query.excludeBookingCode
            );
            if (sConflicts.length === 0) {
              otherSlotDto = {
                id: s.id,
                slotNumber: s.slotNumber,
                allocationType: s.allocationType,
              };
              break;
            }
          }
        }

        return {
          isAvailable: false,
          message: `Parking slot ${targetSlot.slotNumber} is already booked for the requested window`,
          availableSpaces: freeSlots.length,
          conflictedSlot: {
            id: targetSlot.id,
            slotNumber: targetSlot.slotNumber,
          },
          alternatives: {
            otherSlot: otherSlotDto,
          },
        };
      }

      return {
        isAvailable: true,
        message: `${targetSlot.slotNumber} is free for the whole window`,
        availableSpaces: freeSlots.length,
        slot: {
          id: targetSlot.id,
          slotNumber: targetSlot.slotNumber,
          allocationType: targetSlot.allocationType,
        },
      };
    }

    const firstFree = freeSlots[0];
    if (!firstFree) {
      return {
        isAvailable: false,
        message: 'All parking spaces at this hub are booked for the requested window',
        availableSpaces: 0,
        conflictedSlot: { id: '', slotNumber: '' },
        alternatives: { otherSlot: null },
      };
    }

    return {
      isAvailable: true,
      message: `${freeSlots.length} spaces free for the whole window`,
      availableSpaces: freeSlots.length,
      slot: {
        id: firstFree.id,
        slotNumber: firstFree.slotNumber,
        allocationType: firstFree.allocationType,
      },
    };
  }

  async createReservation(
    dto: CreateParkingReservationRequestDto,
    userId: string
  ): Promise<ParkingReservationItemDto> {
    const hub = await this.parkingRepo.findHubById(dto.hubId);
    if (!hub) {
      throw new NotFoundError(`Hub with id '${dto.hubId}' not found`, HubErrorCode.HUB_NOT_FOUND);
    }

    const { startTime, endTime } = this.validateTimeWindow(dto.startTime, dto.endTime);

    const now = new Date();
    await this.assertUserNotBlockedByNoShow(userId, now);

    const quota = await this.checkAdvanceQuota(hub.id, startTime, endTime);
    if (!quota.isAllowed) {
      throw new ConflictError(
        `Advance booking quota reached for this time window (${quota.currentBookings}/${quota.maxAllowed} slots reserved). Remaining slots are reserved for walk-in parking.`,
        ParkingErrorCode.PARKING_ADVANCE_QUOTA_EXCEEDED
      );
    }

    const eligibleSlots = await this.parkingRepo.findEligibleParkingSpacesByHubId(hub.id);
    if (eligibleSlots.length === 0) {
      throw new BadRequestError('Hub has no available parking spaces for private booking', ParkingErrorCode.PARKING_SLOT_UNAVAILABLE);
    }

    let assignedSlot: ParkingSpace | null = null;

    if (dto.slotId) {
      const targetSlot = await this.parkingRepo.findParkingSpaceById(dto.slotId);
      if (!targetSlot) {
        throw new NotFoundError(`Parking slot with id '${dto.slotId}' not found`, ParkingErrorCode.PARKING_SLOT_NOT_FOUND);
      }

      if (targetSlot.hubId !== hub.id) {
        throw new BadRequestError(
          `Slot '${targetSlot.slotNumber}' does not belong to hub '${hub.name}'`,
          ParkingErrorCode.PARKING_SLOT_NOT_FOUND
        );
      }

      const isEligible = eligibleSlots.some((s) => s.id === targetSlot.id);
      if (!isEligible) {
        throw new BadRequestError(
          `Slot '${targetSlot.slotNumber}' is not available for private booking`,
          ParkingErrorCode.PARKING_SLOT_UNAVAILABLE
        );
      }

      const conflicts = await this.parkingRepo.findConflictingReservations(targetSlot.id, startTime, endTime);
      if (conflicts.length > 0) {
        throw new ConflictError(
          `Space ${targetSlot.slotNumber} was just taken for this time window`,
          ParkingErrorCode.PARKING_SCHEDULE_CONFLICT
        );
      }

      assignedSlot = targetSlot;
    } else {
      for (const slot of eligibleSlots) {
        const conflicts = await this.parkingRepo.findConflictingReservations(slot.id, startTime, endTime);
        if (conflicts.length === 0) {
          assignedSlot = slot;
          break;
        }
      }

      if (!assignedSlot) {
        throw new ConflictError(
          'No parking spaces available for the requested time window',
          ParkingErrorCode.PARKING_SCHEDULE_CONFLICT
        );
      }
    }

    const bookingCode = await this.generateUniqueBookingCode();
    const id = crypto.randomUUID();
    const timezoneOffset = extractTimezoneOffset(dto.startTime, '+07:00');

    const newReservation: ParkingReservation = {
      id,
      bookingCode,
      userId,
      hubId: hub.id,
      parkingSpaceId: assignedSlot.id,
      vehicleCategory: dto.vehicleCategory || VehicleCategory.E_MOTORCYCLE,
      status: ReservationStatus.CONFIRMED,
      startTime,
      endTime,
      checkInAt: null,
      checkOutAt: null,
      cancelledAt: null,
      timezoneOffset,
      createdAt: now,
      updatedAt: now,
    };

    await this.parkingRepo.createReservation(newReservation);

    const arriveBy = addMinutes(startTime, parkingPolicy.arriveGraceMinutes);
    const freeCancellationUntil = subHours(startTime, parkingPolicy.freeCancellationHours);

    return {
      id: newReservation.id,
      bookingCode: newReservation.bookingCode,
      hubId: hub.id,
      hubName: hub.name,
      slotId: assignedSlot.id,
      slotNumber: assignedSlot.slotNumber,
      vehicleCategory: newReservation.vehicleCategory,
      startTime: formatIsoWithOffset(newReservation.startTime, timezoneOffset),
      endTime: formatIsoWithOffset(newReservation.endTime, timezoneOffset),
      arriveBy: formatIsoWithOffset(arriveBy, timezoneOffset),
      freeCancellationUntil: formatIsoWithOffset(freeCancellationUntil, timezoneOffset),
      status: newReservation.status,
      checkInAt: null,
      checkOutAt: null,
      createdAt: formatIsoWithOffset(newReservation.createdAt, timezoneOffset),
    };
  }

  async getReservationDetail(bookingCode: string, now: Date = new Date()): Promise<ParkingReservationDetailDto> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(`Reservation with booking code '${bookingCode}' not found`, ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND);
    }

    const hub = await this.parkingRepo.findHubById(reservation.hubId);
    const slot = await this.parkingRepo.findParkingSpaceById(reservation.parkingSpaceId);

    const start = new Date(reservation.startTime);
    const end = new Date(reservation.endTime);
    const arriveBy = addMinutes(start, parkingPolicy.arriveGraceMinutes);
    const earlyCheckInTime = subMinutes(start, parkingPolicy.earlyCheckInMinutes);
    const freeCancellationUntil = subHours(start, parkingPolicy.freeCancellationHours);

    let displayStatus: 'BOOKED' | 'HELD' | 'PARKED' | 'EXPIRED' | 'CANCELLED' | 'COMPLETED';
    if (reservation.cancelledAt || reservation.status === ReservationStatus.CANCELLED) {
      displayStatus = 'CANCELLED';
    } else if (reservation.checkOutAt || reservation.status === ReservationStatus.COMPLETED) {
      displayStatus = 'COMPLETED';
    } else if (reservation.checkInAt || reservation.status === ReservationStatus.CHECKED_IN) {
      displayStatus = 'PARKED';
    } else if (isBefore(now, start)) {
      displayStatus = 'BOOKED';
    } else if (!isAfter(now, arriveBy)) {
      displayStatus = 'HELD';
    } else {
      displayStatus = 'EXPIRED';
    }

    const canCheckIn = displayStatus === 'HELD' && !isBefore(now, start);
    const canCancel = ['BOOKED', 'HELD'].includes(displayStatus);
    const isFreeCancellation = isBefore(now, freeCancellationUntil);
    const canExtend = ['BOOKED', 'HELD', 'PARKED'].includes(displayStatus);
    const offset = reservation.timezoneOffset || '+07:00';

    return {
      id: reservation.id,
      bookingCode: reservation.bookingCode,
      hubId: reservation.hubId,
      hubName: hub?.name || 'Unknown Hub',
      slotId: reservation.parkingSpaceId,
      slotNumber: slot?.slotNumber || 'P-XX',
      slotKind: slot?.allocationType === 'PRIVATE_ONLY' ? 'Standard' : 'Flexible',
      vehicleCategory: reservation.vehicleCategory,
      startTime: formatIsoWithOffset(start, offset),
      endTime: formatIsoWithOffset(end, offset),
      arriveBy: formatIsoWithOffset(arriveBy, offset),
      freeCancellationUntil: formatIsoWithOffset(freeCancellationUntil, offset),
      status: reservation.status,
      displayStatus,
      checkInAt: reservation.checkInAt ? formatIsoWithOffset(new Date(reservation.checkInAt), offset) : null,
      checkOutAt: reservation.checkOutAt ? formatIsoWithOffset(new Date(reservation.checkOutAt), offset) : null,
      canCheckIn,
      canCancel,
      isFreeCancellation,
      canExtend,
      createdAt: formatIsoWithOffset(new Date(reservation.createdAt), offset),
    };
  }

  async checkIn(bookingCode: string, now: Date = new Date()): Promise<ParkingReservationItemDto> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(`Reservation with booking code '${bookingCode}' not found`, ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND);
    }

    if (reservation.cancelledAt || reservation.status === ReservationStatus.CANCELLED) {
      throw new BadRequestError('Cannot check in to a cancelled reservation', ParkingErrorCode.PARKING_CANNOT_CHECKIN);
    }

    if (reservation.checkOutAt || reservation.status === ReservationStatus.COMPLETED) {
      throw new BadRequestError('Reservation already completed', ParkingErrorCode.PARKING_CANNOT_CHECKIN);
    }

    if (reservation.checkInAt) {
      throw new BadRequestError('Vehicle is already checked in for this reservation', ParkingErrorCode.PARKING_CANNOT_CHECKIN);
    }

    const start = new Date(reservation.startTime);
    const graceDeadline = addMinutes(start, parkingPolicy.arriveGraceMinutes);

    if (isBefore(now, start)) {
      throw new BadRequestError(
        'Cannot check in before scheduled start time. Check-in opens at start time.',
        ParkingErrorCode.PARKING_CANNOT_CHECKIN
      );
    }

    if (isAfter(now, graceDeadline)) {
      throw new BadRequestError(
        `Check-in window expired (${parkingPolicy.arriveGraceMinutes} minutes grace period exceeded). Space has been released`,
        ParkingErrorCode.PARKING_CANNOT_CHECKIN
      );
    }

    const updated = await this.parkingRepo.updateReservation(reservation.id, {
      checkInAt: now,
      status: ReservationStatus.CHECKED_IN,
    });

    await this.parkingRepo.updateParkingSpaceStatus(reservation.parkingSpaceId, ParkingSpaceStatus.OCCUPIED);

    const hub = await this.parkingRepo.findHubById(reservation.hubId);
    const slot = await this.parkingRepo.findParkingSpaceById(reservation.parkingSpaceId);

    const arriveBy = addMinutes(start, parkingPolicy.arriveGraceMinutes);
    const freeCancellationUntil = subHours(start, parkingPolicy.freeCancellationHours);
    const offset = reservation.timezoneOffset || '+07:00';

    return {
      id: reservation.id,
      bookingCode: reservation.bookingCode,
      hubId: reservation.hubId,
      hubName: hub?.name || 'Unknown Hub',
      slotId: reservation.parkingSpaceId,
      slotNumber: slot?.slotNumber || 'P-XX',
      vehicleCategory: reservation.vehicleCategory,
      startTime: formatIsoWithOffset(start, offset),
      endTime: formatIsoWithOffset(new Date(reservation.endTime), offset),
      arriveBy: formatIsoWithOffset(arriveBy, offset),
      freeCancellationUntil: formatIsoWithOffset(freeCancellationUntil, offset),
      status: updated?.status || ReservationStatus.CHECKED_IN,
      checkInAt: formatIsoWithOffset(now, offset),
      checkOutAt: null,
      createdAt: formatIsoWithOffset(new Date(reservation.createdAt), offset),
    };
  }

  async extendReservation(
    bookingCode: string,
    dto: ExtendParkingRequestDto,
    _now: Date = new Date()
  ): Promise<{ bookingCode: string; newEndTime: string; message: string }> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(`Reservation with booking code '${bookingCode}' not found`, ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND);
    }

    if (reservation.cancelledAt || reservation.status === ReservationStatus.CANCELLED) {
      throw new BadRequestError('Cannot extend a cancelled reservation', ParkingErrorCode.PARKING_CANNOT_EXTEND);
    }

    if (reservation.checkOutAt || reservation.status === ReservationStatus.COMPLETED) {
      throw new BadRequestError('Cannot extend a completed reservation', ParkingErrorCode.PARKING_CANNOT_EXTEND);
    }

    const minutes = Number(dto.extensionMinutes);
    if (!Number.isFinite(minutes) || minutes <= 0) {
      throw new BadRequestError('Extension minutes must be a positive number', ParkingErrorCode.PARKING_CANNOT_EXTEND);
    }

    const maxExtensionMinutes = parkingPolicy.maxExtensionHours * 60;
    if (minutes > maxExtensionMinutes) {
      throw new BadRequestError(
        `Extension cannot exceed ${parkingPolicy.maxExtensionHours} hours (${maxExtensionMinutes} minutes)`,
        ParkingErrorCode.PARKING_CANNOT_EXTEND
      );
    }

    const currentEnd = new Date(reservation.endTime);
    const newEnd = addMinutes(currentEnd, minutes);

    const conflicts = await this.parkingRepo.findConflictingReservations(
      reservation.parkingSpaceId,
      currentEnd,
      newEnd,
      reservation.bookingCode
    );

    if (conflicts.length > 0) {
      throw new ConflictError(
        'Cannot extend parking: slot is already reserved by another user during the extension window',
        ParkingErrorCode.PARKING_SCHEDULE_CONFLICT
      );
    }

    await this.parkingRepo.updateReservation(reservation.id, {
      endTime: newEnd,
    });

    const offset = reservation.timezoneOffset || '+07:00';
    const formattedNewEnd = formatIsoWithOffset(newEnd, offset);

    return {
      bookingCode: reservation.bookingCode,
      newEndTime: formattedNewEnd,
      message: `Extension confirmed: parking extended until ${formattedNewEnd}`,
    };
  }

  async changeReservationTime(
    bookingCode: string,
    dto: ChangeParkingTimeRequestDto
  ): Promise<ParkingReservationItemDto> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(`Reservation with booking code '${bookingCode}' not found`, ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND);
    }

    if (reservation.checkInAt) {
      throw new BadRequestError(
        'Vehicle is already parked. Please use extend endpoint instead of changing scheduled time',
        ParkingErrorCode.PARKING_WINDOW_INVALID
      );
    }

    if (reservation.cancelledAt || reservation.status === ReservationStatus.CANCELLED) {
      throw new BadRequestError('Cannot change time for a cancelled reservation', ParkingErrorCode.PARKING_WINDOW_INVALID);
    }

    if (reservation.checkOutAt || reservation.status === ReservationStatus.COMPLETED) {
      throw new BadRequestError('Cannot change time for a completed reservation', ParkingErrorCode.PARKING_WINDOW_INVALID);
    }

    const { startTime: newStart, endTime: newEnd } = this.validateTimeWindow(dto.startTime, dto.endTime);

    const quota = await this.checkAdvanceQuota(reservation.hubId, newStart, newEnd, reservation.bookingCode);
    if (!quota.isAllowed) {
      throw new ConflictError(
        `Advance booking quota reached for the requested time window (${quota.currentBookings}/${quota.maxAllowed} slots reserved).`,
        ParkingErrorCode.PARKING_ADVANCE_QUOTA_EXCEEDED
      );
    }

    const conflicts = await this.parkingRepo.findConflictingReservations(
      reservation.parkingSpaceId,
      newStart,
      newEnd,
      reservation.bookingCode
    );

    if (conflicts.length > 0) {
      throw new ConflictError(
        'The slot is already booked for the newly requested time window',
        ParkingErrorCode.PARKING_SCHEDULE_CONFLICT
      );
    }

    const offset = dto.startTime
      ? extractTimezoneOffset(dto.startTime, reservation.timezoneOffset || '+07:00')
      : (reservation.timezoneOffset || '+07:00');

    const updated = await this.parkingRepo.updateReservation(reservation.id, {
      startTime: newStart,
      endTime: newEnd,
      timezoneOffset: offset,
    });

    const hub = await this.parkingRepo.findHubById(reservation.hubId);
    const slot = await this.parkingRepo.findParkingSpaceById(reservation.parkingSpaceId);

    const arriveBy = addMinutes(newStart, parkingPolicy.arriveGraceMinutes);
    const freeCancellationUntil = subHours(newStart, parkingPolicy.freeCancellationHours);

    return {
      id: reservation.id,
      bookingCode: reservation.bookingCode,
      hubId: reservation.hubId,
      hubName: hub?.name || 'Unknown Hub',
      slotId: reservation.parkingSpaceId,
      slotNumber: slot?.slotNumber || 'P-XX',
      vehicleCategory: reservation.vehicleCategory,
      startTime: formatIsoWithOffset(newStart, offset),
      endTime: formatIsoWithOffset(newEnd, offset),
      arriveBy: formatIsoWithOffset(arriveBy, offset),
      freeCancellationUntil: formatIsoWithOffset(freeCancellationUntil, offset),
      status: updated?.status || reservation.status,
      checkInAt: null,
      checkOutAt: null,
      createdAt: formatIsoWithOffset(new Date(reservation.createdAt), offset),
    };
  }

  async cancelReservation(
    bookingCode: string,
    now: Date = new Date()
  ): Promise<CancelParkingReservationResponseDto> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(`Reservation with booking code '${bookingCode}' not found`, ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND);
    }

    if (reservation.cancelledAt || reservation.status === ReservationStatus.CANCELLED) {
      throw new BadRequestError('Reservation is already cancelled', ParkingErrorCode.PARKING_CANNOT_CANCEL);
    }

    if (reservation.checkOutAt || reservation.status === ReservationStatus.COMPLETED) {
      throw new BadRequestError('Cannot cancel a completed reservation', ParkingErrorCode.PARKING_CANNOT_CANCEL);
    }

    if (reservation.checkInAt) {
      throw new BadRequestError('Vehicle is already checked in. Please end parking instead of cancelling', ParkingErrorCode.PARKING_CANNOT_CANCEL);
    }

    const freeCancellationUntil = subHours(new Date(reservation.startTime), parkingPolicy.freeCancellationHours);
    const isFreeCancellation = isBefore(now, freeCancellationUntil);

    await this.parkingRepo.updateReservation(reservation.id, {
      cancelledAt: now,
      status: ReservationStatus.CANCELLED,
    });

    await this.parkingRepo.updateParkingSpaceStatus(reservation.parkingSpaceId, ParkingSpaceStatus.AVAILABLE);

    return {
      bookingCode: reservation.bookingCode,
      isFreeCancellation,
      message: isFreeCancellation
        ? 'Booking cancelled successfully (Free cancellation window).'
        : 'Booking cancelled. Note: Cancellation made within 1 hour of start time (Late cancellation policy applied).',
    };
  }

  async endParking(
    bookingCode: string,
    now: Date = new Date()
  ): Promise<{ bookingCode: string; checkOutAt: string; message: string }> {
    const reservation = await this.parkingRepo.findReservationByCode(bookingCode);
    if (!reservation) {
      throw new NotFoundError(`Reservation with booking code '${bookingCode}' not found`, ParkingErrorCode.PARKING_RESERVATION_NOT_FOUND);
    }

    if (!reservation.checkInAt) {
      throw new BadRequestError('Vehicle has not checked in yet', ParkingErrorCode.PARKING_CANNOT_CHECKIN);
    }

    if (reservation.checkOutAt || reservation.status === ReservationStatus.COMPLETED) {
      throw new BadRequestError('Parking session already ended', ParkingErrorCode.PARKING_CANNOT_CHECKIN);
    }

    await this.parkingRepo.updateReservation(reservation.id, {
      checkOutAt: now,
      status: ReservationStatus.COMPLETED,
    });

    await this.parkingRepo.updateParkingSpaceStatus(reservation.parkingSpaceId, ParkingSpaceStatus.AVAILABLE);

    const offset = reservation.timezoneOffset || '+07:00';

    return {
      bookingCode: reservation.bookingCode,
      checkOutAt: formatIsoWithOffset(now, offset),
      message: 'Parking ended successfully. Please proceed to exit.',
    };
  }

  async sweepExpiredReservations(now: Date = new Date()): Promise<SweepExpiredReservationsResponseDto> {
    const graceCutoff = subMinutes(now, parkingPolicy.arriveGraceMinutes);
    const expiredList = await this.parkingRepo.findExpiredReservations(graceCutoff);

    const expiredBookingCodes: string[] = [];

    for (const res of expiredList) {
      await this.parkingRepo.updateReservation(res.id, {
        status: ReservationStatus.EXPIRED,
      });

      const slot = await this.parkingRepo.findParkingSpaceById(res.parkingSpaceId);
      if (slot && slot.status === ParkingSpaceStatus.RESERVED) {
        await this.parkingRepo.updateParkingSpaceStatus(slot.id, ParkingSpaceStatus.AVAILABLE);
      }

      // Check if user has reached no-show threshold in the last 30 days
      const windowDays = noShowPolicy.penaltyWindowDays;
      const since = subMinutes(now, windowDays * 24 * 60);
      const { count } = await this.parkingRepo.getUserNoShowInfo(res.userId, since);
      if (count >= noShowPolicy.maxNoShowsAllowed) {
        const penaltyEnd = addMinutes(now, noShowPolicy.penaltyDurationDays * 24 * 60);
        await this.parkingRepo.updateUserBlockedUntil(res.userId, penaltyEnd);
      }

      expiredBookingCodes.push(res.bookingCode);
    }

    return {
      sweptCount: expiredBookingCodes.length,
      expiredBookingCodes,
      timestamp: formatIsoWithOffset(now, '+07:00'),
    };
  }

  async handleBayFault(
    slotId: string,
    dto?: BayFaultReportRequestDto,
    now: Date = new Date()
  ): Promise<BayFaultResolutionDto> {
    const slot = await this.parkingRepo.findParkingSpaceById(slotId);
    if (!slot) {
      throw new NotFoundError(`Parking space with id '${slotId}' not found`, ParkingErrorCode.PARKING_SLOT_NOT_FOUND);
    }

    await this.parkingRepo.updateParkingSpaceStatus(slot.id, ParkingSpaceStatus.MAINTENANCE);

    const affected = await this.parkingRepo.findUpcomingConfirmedReservationsBySlotId(slot.id, now);
    const resolutions: ReallocatedReservationItemDto[] = [];

    const eligibleSlots = await this.parkingRepo.findEligibleParkingSpacesByHubId(slot.hubId);
    const candidateSlots = eligibleSlots.filter((s) => {
      if (s.id === slot.id) return false;
      if (s.status === ParkingSpaceStatus.MAINTENANCE) return false;
      if (s.status === ParkingSpaceStatus.OCCUPIED) return false;
      return true;
    });

    for (const res of affected) {
      let assignedAltSlot: ParkingSpace | null = null;
      const resStart = new Date(res.startTime);
      const resEnd = new Date(res.endTime);
      const isCurrentWindow = resStart <= now && resEnd > now;

      // Note: Bypasses the 50% advance quota check for emergency reallocation
      for (const candidate of candidateSlots) {
        if (isCurrentWindow && candidate.status !== ParkingSpaceStatus.AVAILABLE) {
          continue;
        }

        const conflicts = await this.parkingRepo.findConflictingReservations(
          candidate.id,
          resStart,
          resEnd,
          res.bookingCode
        );
        if (conflicts.length === 0) {
          assignedAltSlot = candidate;
          break;
        }
      }

      if (assignedAltSlot) {
        await this.parkingRepo.updateReservation(res.id, {
          parkingSpaceId: assignedAltSlot.id,
        });

        if (isCurrentWindow) {
          await this.parkingRepo.updateParkingSpaceStatus(
            assignedAltSlot.id,
            res.checkInAt ? ParkingSpaceStatus.OCCUPIED : ParkingSpaceStatus.RESERVED
          );
        }
        resolutions.push({
          bookingCode: res.bookingCode,
          oldSlotId: slot.id,
          oldSlotNumber: slot.slotNumber,
          newSlotId: assignedAltSlot.id,
          newSlotNumber: assignedAltSlot.slotNumber,
          reallocated: true,
          message: `Reservation reallocated to space ${assignedAltSlot.slotNumber} due to hardware maintenance on space ${slot.slotNumber}`,
        });
      } else {
        await this.parkingRepo.updateReservation(res.id, {
          status: ReservationStatus.CANCELLED,
          cancelledAt: now,
        });
        resolutions.push({
          bookingCode: res.bookingCode,
          oldSlotId: slot.id,
          oldSlotNumber: slot.slotNumber,
          reallocated: false,
          message: `Cancelled reservation: No alternative spaces available in hub ${slot.hubId}`,
        });
      }
    }

    return {
      slotId: slot.id,
      slotNumber: slot.slotNumber,
      hubId: slot.hubId,
      status: ParkingSpaceStatus.MAINTENANCE,
      reason: dto?.reason,
      affectedReservationsCount: affected.length,
      resolutions,
    };
  }
}

export const parkingService = new ParkingService();
