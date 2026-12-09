import {
  ChargingPointStatus,
  ChargingSessionStatus,
  ParkingReservationOrigin,
  ParkingSpaceStatus,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { ChargingErrorCode, ParkingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { chargingPolicy } from '../../core/configs/config.js';
import { ConflictError, NotFoundError } from '../../core/errors/app.error.js';
import { ChargingPoint } from '../charging/charging.model.js';
import type { IChargingRepository } from '../charging/repository/charging.repo.js';
import { BayFaultResolutionDto, ReallocatedReservationItemDto } from './parking.dto.js';
import { ParkingSpace } from './parking.model.js';
import type { IParkingRepository } from './repository/parking.repo.js';

export interface BayFaultExecutionInput {
  slotId?: string | undefined;
  chargerId?: string | undefined;
  reason?: string | undefined;
  now: Date;
  parkingRepo: IParkingRepository;
  chargingRepo: IChargingRepository;
  minimumVehicleBatteryPercent?: number | undefined;
  onFleetInterrupted?: ((hubId: string, payload: unknown) => void) | undefined;
}

function isChargerUsable(charger: ChargingPoint | null): charger is ChargingPoint {
  return Boolean(
    charger &&
      charger.status !== ChargingPointStatus.FAULTED &&
      charger.status !== ChargingPointStatus.MAINTENANCE &&
      charger.status !== ChargingPointStatus.OFFLINE
  );
}

/**
 * Shared 1-1 hardware fault handler for both ParkingService.handleBayFault and ChargingService.handleChargerFault.
 * Synchronizes ParkingSpace <-> ChargingPoint fault state, interrupts any active HUB_VEHICLE charging on the bay,
 * and reallocates affected reservations (bypassing advance quota; preferring charging bays for charging reservations).
 */
export async function executeBayFaultReallocation(
  input: BayFaultExecutionInput
): Promise<BayFaultResolutionDto> {
  const {
    slotId,
    chargerId,
    reason,
    now,
    parkingRepo,
    chargingRepo,
    minimumVehicleBatteryPercent,
    onFleetInterrupted,
  } = input;
  const thresholdPercent = minimumVehicleBatteryPercent ?? chargingPolicy.priorityBattery;

  let slot: ParkingSpace | null = null;
  let mountedCharger: ChargingPoint | null = null;

  if (chargerId) {
    mountedCharger = await chargingRepo.findChargerById(chargerId);
    if (!mountedCharger) {
      throw new NotFoundError(
        `Charging point with id '${chargerId}' not found`,
        ChargingErrorCode.CHARGING_POINT_NOT_FOUND
      );
    }
    if (mountedCharger.parkingSpaceId) {
      slot = await parkingRepo.findParkingSpaceById(mountedCharger.parkingSpaceId);
    }
  } else if (slotId) {
    slot = await parkingRepo.findParkingSpaceById(slotId);
    if (!slot) {
      throw new NotFoundError(
        `Parking space with id '${slotId}' not found`,
        ParkingErrorCode.PARKING_SLOT_NOT_FOUND
      );
    }
    mountedCharger = await chargingRepo.findChargerByParkingSpaceId(slot.id);
  } else {
    throw new NotFoundError('Target slot or charger id is required', ParkingErrorCode.PARKING_SLOT_NOT_FOUND);
  }

  if (slot) {
    await parkingRepo.updateParkingSpaceStatus(slot.id, ParkingSpaceStatus.MAINTENANCE);
  }

  let nextChargerFaultStatus: ChargingPointStatus | undefined;
  if (mountedCharger) {
    nextChargerFaultStatus = chargerId
      ? ChargingPointStatus.FAULTED
      : mountedCharger.status === ChargingPointStatus.FAULTED ||
          mountedCharger.status === ChargingPointStatus.OFFLINE
        ? mountedCharger.status
        : ChargingPointStatus.MAINTENANCE;
    await chargingRepo.updateChargerStatus(mountedCharger.id, nextChargerFaultStatus);

    const activeFleetRecords = await chargingRepo.findActiveFleetChargingWithDetails(
      mountedCharger.hubId
    );
    for (const record of activeFleetRecords) {
      const hubRes = record.reservation;
      if (hubRes.chargingPointId !== mountedCharger.id) {
        continue;
      }
      const session = record.session;
      if (!session || session.status !== ChargingSessionStatus.CHARGING || !hubRes.vehicleId) {
        continue;
      }

      const elapsedMs = Math.max(0, now.getTime() - new Date(session.startedAt).getTime());
      const chargedMinutes = Math.max(1, Math.round(elapsedMs / 60_000));
      const powerKw = hubRes.allocatedPowerKw || mountedCharger.maxPowerKw || 7.0;
      const totalEnergyKwh = Number(((chargedMinutes / 60) * powerKw).toFixed(2));
      const startSoc = hubRes.batteryStart ?? 0;
      const targetSoc = hubRes.targetBattery ?? chargingPolicy.targetBattery;
      const gained = Math.floor(elapsedMs / (chargingPolicy.simulatedSecondsPerPercent * 1000));
      const currentSoc = Math.min(targetSoc, startSoc + gained);

      await chargingRepo.stopFleetTx({
        chargingReservationId: hubRes.id,
        chargingSessionId: session.id,
        chargingPointId: mountedCharger.id,
        parkingSpaceId: slot?.id ?? null,
        vehicleId: hubRes.vehicleId,
        endedAt: now,
        finalBattery: currentSoc,
        totalEnergyKwh,
        nextVehicleStatus:
          currentSoc >= thresholdPercent
            ? VehicleStatus.AVAILABLE
            : VehicleStatus.UNAVAILABLE,
        nextVehicleParkingSpaceId: null,
        nextParkingStatus: slot ? ParkingSpaceStatus.MAINTENANCE : ParkingSpaceStatus.AVAILABLE,
        nextChargerStatus: nextChargerFaultStatus,
      });

      onFleetInterrupted?.(mountedCharger.hubId, {
        chargerId: mountedCharger.id,
        chargerCode: mountedCharger.code,
        slotId: slot?.id ?? null,
        slotNumber: slot?.slotNumber ?? null,
        vehicleId: hubRes.vehicleId,
        sessionId: hubRes.bookingCode ?? hubRes.id,
        finalBattery: currentSoc,
        reason: reason || 'Hardware fault reported on charger bay',
      });
    }
  }

  if (!slot) {
    return {
      slotId: mountedCharger?.parkingSpaceId ?? '',
      slotNumber: 'UNMOUNTED',
      chargerId: mountedCharger?.id ?? null,
      chargerCode: mountedCharger?.code ?? null,
      hubId: mountedCharger!.hubId,
      status: nextChargerFaultStatus ?? ChargingPointStatus.FAULTED,
      reason,
      affectedReservationsCount: 0,
      resolutions: [],
    };
  }

  const affected = await parkingRepo.findUpcomingConfirmedReservationsBySlotId(slot.id, now);
  const resolutions: ReallocatedReservationItemDto[] = [];

  const [eligiblePlain, eligibleCharging] = await Promise.all([
    parkingRepo.findEligibleParkingSpacesByHubId(slot.hubId),
    parkingRepo.findChargingEligibleSpacesByHubId(slot.hubId),
  ]);

  const plainCandidates = eligiblePlain.filter(
    (s) =>
      s.id !== slot.id &&
      s.status !== ParkingSpaceStatus.MAINTENANCE &&
      s.status !== ParkingSpaceStatus.OCCUPIED
  );
  const chargingCandidates = eligibleCharging.filter(
    (s) =>
      s.id !== slot.id &&
      s.status !== ParkingSpaceStatus.MAINTENANCE &&
      s.status !== ParkingSpaceStatus.OCCUPIED
  );

  const pending = [...affected];
  const attempts = new Map<string, number>();
  /** Chỗ thay thế có thể vừa bị người khác đặt mất: đưa đặt chỗ này về cuối hàng để chọn chỗ khác. */
  const moved = async (reservationId: string, move: () => Promise<void>): Promise<boolean> => {
    try {
      await move();
      return true;
    } catch (error) {
      const attempt = (attempts.get(reservationId) ?? 0) + 1;
      if (!(error instanceof ConflictError) || attempt >= 3) throw error;
      attempts.set(reservationId, attempt);
      pending.push(affected.find((r) => r.id === reservationId)!);
      return false;
    }
  };

  for (const res of pending) {
    const resStart = new Date(res.startTime);
    const resEnd = new Date(res.endTime);
    const isCurrentWindow = resStart <= now && resEnd > now;
    const resolvedCode = res.bookingCode ?? res.id;

    const linkedChargingList = await chargingRepo.findActiveReservationsByParkingReservationId(res.id);
    const activeCharging = linkedChargingList[0] ?? null;
    const needsCharger = Boolean(res.chargingRequested || activeCharging);

    if (needsCharger) {
      let pairedAlt: { space: ParkingSpace; charger: ChargingPoint } | null = null;
      const chStart = activeCharging ? new Date(activeCharging.startTime) : resStart;
      const chEnd = activeCharging ? new Date(activeCharging.endTime) : resEnd;
      const chCode = activeCharging ? activeCharging.bookingCode ?? activeCharging.id : undefined;

      for (const candSpace of chargingCandidates) {
        if (isCurrentWindow && candSpace.status !== ParkingSpaceStatus.AVAILABLE) continue;
        const candCharger = await chargingRepo.findChargerByParkingSpaceId(candSpace.id);
        if (!isChargerUsable(candCharger)) continue;
        if (
          isCurrentWindow &&
          (candCharger.status === ChargingPointStatus.OCCUPIED ||
            candCharger.status === ChargingPointStatus.CHARGING)
        ) {
          continue;
        }

        const [pkConflicts, chConflicts] = await Promise.all([
          parkingRepo.findConflictingReservations(candSpace.id, resStart, resEnd, resolvedCode),
          chargingRepo.findOverlappingReservationsForCharger(candCharger.id, chStart, chEnd, chCode),
        ]);
        if (pkConflicts.length === 0 && chConflicts.length === 0) {
          pairedAlt = { space: candSpace, charger: candCharger };
          break;
        }
      }

      if (pairedAlt) {
        const target = pairedAlt;
        const ok = await moved(res.id, () => chargingRepo.rescheduleCombinedTx({
          parkingReservationId: res.id,
          parkingUpdates: {
            parkingSpaceId: target.space.id,
            startTime: resStart,
            endTime: resEnd,
          },
          ...(activeCharging
            ? {
                chargingReservationId: activeCharging.id,
                chargingUpdates: {
                  chargingPointId: target.charger.id,
                  allocatedPowerKw: target.charger.maxPowerKw,
                  startTime: chStart,
                  endTime: chEnd,
                },
              }
            : {}),
          ...(isCurrentWindow
            ? {
                newHardwareReserve: {
                  parkingSpaceId: target.space.id,
                  chargingPointId: target.charger.id,
                },
              }
            : {}),
        }));
        if (!ok) continue;

        resolutions.push({
          bookingCode: resolvedCode,
          oldSlotId: slot.id,
          oldSlotNumber: slot.slotNumber,
          newSlotId: pairedAlt.space.id,
          newSlotNumber: pairedAlt.space.slotNumber,
          newChargerId: pairedAlt.charger.id,
          newChargerCode: pairedAlt.charger.code,
          reallocated: true,
          message: `Reallocated parking & charging to charger bay ${pairedAlt.space.slotNumber} (${pairedAlt.charger.code}) due to fault on ${slot.slotNumber}`,
        });
        continue;
      }

      // No alternative charger bay available in hub
      if (res.origin === ParkingReservationOrigin.DIRECT_PARKING) {
        let plainAlt: ParkingSpace | null = null;
        for (const cand of plainCandidates) {
          if (isCurrentWindow && cand.status !== ParkingSpaceStatus.AVAILABLE) continue;
          const conflicts = await parkingRepo.findConflictingReservations(
            cand.id,
            resStart,
            resEnd,
            resolvedCode
          );
          if (conflicts.length === 0) {
            plainAlt = cand;
            break;
          }
        }

        if (plainAlt) {
          const target = plainAlt;
          const ok = await moved(res.id, () => parkingRepo.reallocateFaultedReservationTx({
            parkingReservationId: res.id,
            ...(activeCharging ? { activeChargingId: activeCharging.id } : {}),
            newParkingSpaceId: target.id,
            cancelReservation: false,
            clearChargingRequested: true,
            now,
            markNewSpaceReserved: isCurrentWindow,
          }));
          if (!ok) continue;

          resolutions.push({
            bookingCode: resolvedCode,
            oldSlotId: slot.id,
            oldSlotNumber: slot.slotNumber,
            newSlotId: plainAlt.id,
            newSlotNumber: plainAlt.slotNumber,
            chargingCancelledFallback: true,
            reallocated: true,
            message: `No alternative charging bay available; reallocated parking to regular space ${plainAlt.slotNumber} (exceeding advance quota) and cancelled attached charging`,
          });
          continue;
        }
      }

      // Cancel bundle (or unresolvable direct parking) cleanly inside transaction
      await parkingRepo.reallocateFaultedReservationTx({
        parkingReservationId: res.id,
        ...(activeCharging ? { activeChargingId: activeCharging.id } : {}),
        cancelReservation: true,
        clearChargingRequested: true,
        now,
        markNewSpaceReserved: false,
      });

      resolutions.push({
        bookingCode: resolvedCode,
        oldSlotId: slot.id,
        oldSlotNumber: slot.slotNumber,
        reallocated: false,
        message:
          res.origin === ParkingReservationOrigin.CHARGING_BUNDLE
            ? `Cancelled charging bundle: No alternative charging bay available in hub ${slot.hubId}`
            : `Cancelled reservation: No alternative spaces available in hub ${slot.hubId}`,
      });
      continue;
    }

    // Plain parking reservation: prioritize regular spaces, bypassing advance quota
    let assignedAltSlot: ParkingSpace | null = null;
    for (const candidate of plainCandidates) {
      if (isCurrentWindow && candidate.status !== ParkingSpaceStatus.AVAILABLE) continue;
      const conflicts = await parkingRepo.findConflictingReservations(
        candidate.id,
        resStart,
        resEnd,
        resolvedCode
      );
      if (conflicts.length === 0) {
        assignedAltSlot = candidate;
        break;
      }
    }

    if (assignedAltSlot) {
      const target = assignedAltSlot;
      const ok = await moved(res.id, () => parkingRepo.reallocateFaultedReservationTx({
        parkingReservationId: res.id,
        newParkingSpaceId: target.id,
        cancelReservation: false,
        clearChargingRequested: false,
        now,
        markNewSpaceReserved: isCurrentWindow,
      }));
      if (!ok) continue;
      resolutions.push({
        bookingCode: resolvedCode,
        oldSlotId: slot.id,
        oldSlotNumber: slot.slotNumber,
        newSlotId: assignedAltSlot.id,
        newSlotNumber: assignedAltSlot.slotNumber,
        reallocated: true,
        message: `Reservation reallocated to space ${assignedAltSlot.slotNumber} due to hardware maintenance on space ${slot.slotNumber}`,
      });
    } else {
      await parkingRepo.reallocateFaultedReservationTx({
        parkingReservationId: res.id,
        cancelReservation: true,
        clearChargingRequested: false,
        now,
        markNewSpaceReserved: false,
      });
      resolutions.push({
        bookingCode: resolvedCode,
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
    chargerId: mountedCharger?.id ?? null,
    chargerCode: mountedCharger?.code ?? null,
    hubId: slot.hubId,
    status: ParkingSpaceStatus.MAINTENANCE,
    reason,
    affectedReservationsCount: affected.length,
    resolutions,
  };
}
