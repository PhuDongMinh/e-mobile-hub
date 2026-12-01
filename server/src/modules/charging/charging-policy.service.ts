import {
  DEFAULT_POLICY_ID as SHARED_DEFAULT_POLICY_ID,
  DEFAULT_POLICY_PRIORITY_RANK,
  POLICY_DAYS,
  POLICY_TIME_PATTERN,
  getPolicyWindowDurationMinutes,
  isPolicyInScheduleWindow,
  normalizePolicyPriority,
  resolveEffectivePolicyFromList,
  sortPoliciesByPriorityRank,
} from '@e-mobile-hub/shared/charging/policy';
import {
  ChargingPolicyPriority,
  Role,
  SmartChargingPolicyStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { ChargingErrorCode, HubErrorCode, SystemErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import type { AuthUserPayload } from '../../core/auth/auth.middleware.js';
import { isPrismaUniqueConstraint } from '../../core/database/prisma-errors.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../core/errors/app.error.js';
import { eventBus } from '../../core/events/EventBus.js';
import { formatPolicyId, parsePolicyNumber } from '../../core/utils/code-generator.util.js';
import { formatIsoWithOffset } from '../../core/utils/time.util.js';
import { normalizeHubId } from '../hubs/repository/hubs.prisma.repo.js';
import { SmartChargingPolicy } from './charging.model.js';
import type { IChargingPolicyRepository, PolicyRankMutation } from './repository/charging-policy.repo.js';
import {
  ChargingPolicyDetailDto,
  ChargingPolicyInputDto,
  ChargingPolicyListItemDto,
  ChargingPolicyParameters,
  ChargingPolicyStatusDto,
  ChargingPriority,
} from './charging-policy.dto.js';
import { systemClock } from '../../core/time/system-clock.js';

export const DEFAULT_POLICY_ID = SHARED_DEFAULT_POLICY_ID;
export { getPolicyWindowDurationMinutes, isPolicyInScheduleWindow };

const PRIORITIES: ChargingPriority[] = [
  ChargingPolicyPriority.FIFO,
  ChargingPolicyPriority.BATTERY_FIRST,
  ChargingPolicyPriority.DEPARTURE_FIRST,
];

export interface FleetQueueScoreInput {
  batteryPercent: number;
  departureTime?: Date | null | undefined;
  createdAt: Date;
  isForced?: boolean | undefined;
}

export interface FleetQueueScoreResult {
  priorityScore: number;
  priorityReason: string;
  isBelowThreshold: boolean;
}

function invalid(message: string): never {
  throw new BadRequestError(message, ChargingErrorCode.INVALID_POLICY_DATA);
}

function assertMutablePolicy(id: string): void {
  if (id === DEFAULT_POLICY_ID) {
    throw new BadRequestError(
      `Default policy '${DEFAULT_POLICY_ID}' is immutable and cannot be edited, deactivated, or deleted.`,
      ChargingErrorCode.DEFAULT_POLICY_IMMUTABLE
    );
  }
}

function isIntInRange(value: unknown, min: number, max: number): boolean {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

function validateInput(input: ChargingPolicyInputDto, requireAll: boolean): void {
  const fields = [
    'name',
    'startTime',
    'endTime',
    'days',
    'priority',
    'minimumVehicleBatteryPercent',
  ] as const;
  if (requireAll) {
    const missing = fields.filter((f) => input[f] === undefined);
    if (missing.length) invalid(`Missing required fields: ${missing.join(', ')}`);
  }

  if (input.name !== undefined && (typeof input.name !== 'string' || !input.name.trim())) {
    invalid('name must be a non-empty string');
  }
  if (input.startTime !== undefined && !POLICY_TIME_PATTERN.test(String(input.startTime))) {
    invalid('startTime must be HH:mm');
  }
  if (input.endTime !== undefined && !POLICY_TIME_PATTERN.test(String(input.endTime))) {
    invalid('endTime must be HH:mm');
  }
  if (
    input.startTime !== undefined &&
    input.endTime !== undefined &&
    String(input.startTime).trim() === String(input.endTime).trim()
  ) {
    invalid('Start time and end time cannot be identical (use 00:00-23:59 for all-day).');
  }
  if (
    input.days !== undefined &&
    (!Array.isArray(input.days) ||
      !input.days.length ||
      input.days.some((d) => !(POLICY_DAYS as readonly string[]).includes(d)))
  ) {
    invalid(`days must be a non-empty array of ${POLICY_DAYS.join(', ')}`);
  }
  if (input.priority !== undefined) {
    const raw = String(input.priority);
    if (raw !== 'dispatch_first' && !PRIORITIES.includes(raw as ChargingPriority)) {
      invalid(`priority must be one of ${PRIORITIES.join(', ')}`);
    }
  }
  if (
    input.minimumVehicleBatteryPercent !== undefined &&
    !isIntInRange(input.minimumVehicleBatteryPercent, 0, 100)
  ) {
    invalid('minimumVehicleBatteryPercent must be an integer from 0 to 100');
  }
  if (
    input.priorityRank !== undefined &&
    input.priorityRank !== null &&
    !isIntInRange(input.priorityRank, 1, DEFAULT_POLICY_PRIORITY_RANK - 1)
  ) {
    invalid(`priorityRank must be an integer from 1 to ${DEFAULT_POLICY_PRIORITY_RANK - 1}`);
  }
}

function pickParameters(input: ChargingPolicyInputDto): Partial<ChargingPolicyParameters> {
  const result: Partial<ChargingPolicyParameters> = {};
  if (input.startTime !== undefined) result.startTime = input.startTime;
  if (input.endTime !== undefined) result.endTime = input.endTime;
  if (input.days !== undefined) result.days = [...input.days];
  if (input.priority !== undefined) result.priority = normalizePolicyPriority(input.priority);
  if (input.minimumVehicleBatteryPercent !== undefined) {
    result.minimumVehicleBatteryPercent = input.minimumVehicleBatteryPercent;
  }
  return result;
}

function toDetail(policy: SmartChargingPolicy): ChargingPolicyDetailDto {
  const isDefault = policy.id === DEFAULT_POLICY_ID;
  const effectiveActive = isDefault ? true : policy.isActive;
  const effectiveRank = isDefault
    ? DEFAULT_POLICY_PRIORITY_RANK
    : effectiveActive
      ? (policy.priorityRank ?? null)
      : null;
  const params = policy.parameters;
  return {
    id: policy.id,
    hubId: policy.hubId ?? null,
    name: policy.name,
    priorityRank: effectiveRank,
    isActive: effectiveActive,
    status: effectiveActive ? SmartChargingPolicyStatus.ACTIVE : SmartChargingPolicyStatus.INACTIVE,
    isDefault,
    startTime: params.startTime,
    endTime: params.endTime,
    days: Array.isArray(params.days) ? [...params.days] : [...POLICY_DAYS],
    priority: normalizePolicyPriority(params.priority),
    minimumVehicleBatteryPercent: params.minimumVehicleBatteryPercent,
    updatedAt: policy.updatedAt.toISOString(),
  };
}

/**
 * Pure resolver returning the currently effective SmartChargingPolicy for a hub at timestamp `now`
 * using strict manual `priorityRank` index (1 > 2 > 3... > POL-001 fallback at 999).
 */
export function resolveActivePolicyFromList(
  policies: SmartChargingPolicy[],
  hubId?: string,
  now: Date = systemClock.now()
): ChargingPolicyDetailDto {
  const details = policies.map(toDetail);
  const winner = resolveEffectivePolicyFromList(details, hubId, now);
  if (!winner) {
    throw new NotFoundError(
      `Default policy '${DEFAULT_POLICY_ID}' not found in database. Please run database seed.`,
      ChargingErrorCode.POLICY_NOT_FOUND
    );
  }
  return winner;
}

/**
 * Strict Tiered Queue Scoring normalized to [0.0 .. 100.0]:
 *  - Force items: [70.0 .. 100.0] (strictly ahead of all non-forced items)
 *  - Non-forced items: [0.0 .. 70.0)
 * Based internally on 50 (below threshold) / 40 (primary rule) / 8 (secondary) / 2 (tie-breaker).
 */
export function computeFleetQueuePriority(
  input: FleetQueueScoreInput,
  policy: Pick<ChargingPolicyDetailDto, 'priority' | 'minimumVehicleBatteryPercent'>,
  now: Date = systemClock.now()
): FleetQueueScoreResult {
  const clampedBattery = Math.max(0, Math.min(100, input.batteryPercent));
  const isBelowThreshold = clampedBattery < policy.minimumVehicleBatteryPercent;
  const tier1 = isBelowThreshold ? 50 : 0;

  const sBattery = (100 - clampedBattery) / 100;

  let sDeparture = 0;
  let depLabel = '';
  if (input.departureTime && Number.isFinite(input.departureTime.getTime())) {
    const minsUntilDep = Math.max(
      0,
      (input.departureTime.getTime() - now.getTime()) / 60_000
    );
    sDeparture = Math.max(0, (1440 - Math.min(minsUntilDep, 1440)) / 1440);
    depLabel = formatIsoWithOffset(input.departureTime, '+07:00').slice(11, 16);
  }

  const minsWaiting = Math.max(0, (now.getTime() - input.createdAt.getTime()) / 60_000);
  const sFifo = Math.min(1, minsWaiting / 1440);

  let tier2 = 0;
  let tier3 = 0;
  let tier4 = 0;
  let priorityReason = '';

  const normalizedPriority = normalizePolicyPriority(policy.priority);
  const roundedBat = Math.round(clampedBattery);
  if (normalizedPriority === ChargingPolicyPriority.BATTERY_FIRST) {
    tier2 = 40 * sBattery;
    tier3 = 8 * sDeparture;
    tier4 = 2 * sFifo;
    priorityReason = isBelowThreshold
      ? `Low <${policy.minimumVehicleBatteryPercent}% (${roundedBat}%)${depLabel ? ` · Departure ${depLabel}` : ''}`
      : `Battery ${roundedBat}%${depLabel ? ` · Departure ${depLabel}` : ''}`;
  } else if (normalizedPriority === ChargingPolicyPriority.DEPARTURE_FIRST) {
    tier2 = 40 * sDeparture;
    tier3 = 8 * sBattery;
    tier4 = 2 * sFifo;
    priorityReason = depLabel
      ? `Departure ${depLabel} · ${roundedBat}% SoC`
      : `No departure · ${roundedBat}% SoC`;
  } else {
    tier2 = 40 * sFifo;
    tier3 = 8 * sBattery;
    tier4 = 2 * sDeparture;
    priorityReason = isBelowThreshold
      ? `Low <${policy.minimumVehicleBatteryPercent}% · FIFO (${roundedBat}%)`
      : `FIFO · ${roundedBat}% SoC`;
  }

  if (input.isForced) {
    priorityReason = `Forced · ${priorityReason}`;
  }

  const baseScore = tier1 + tier2 + tier3 + tier4; // 0..100
  const normalizedScore = input.isForced
    ? 70.0 + baseScore * 0.3
    : baseScore * 0.6999;

  return {
    priorityScore: Number(normalizedScore.toFixed(4)),
    priorityReason,
    isBelowThreshold,
  };
}

export class ChargingPolicyService {
  constructor(private readonly repo: IChargingPolicyRepository) {}

  private async getPolicyOrThrow(id: string): Promise<SmartChargingPolicy> {
    const policy = await this.repo.findPolicyById(id);
    if (!policy) {
      throw new NotFoundError(
        `Charging policy '${id}' not found`,
        ChargingErrorCode.POLICY_NOT_FOUND
      );
    }
    return policy;
  }

  private async validateHubScope(rawHubId: string | null | undefined): Promise<string | null> {
    if (rawHubId === null || rawHubId === undefined) return null;
    const trimmed = String(rawHubId).trim();
    if (!trimmed) return null;
    const normalized = normalizeHubId(trimmed);
    if (this.repo.findHubById) {
      const exists = await this.repo.findHubById(normalized);
      if (!exists) {
        throw new NotFoundError(
          `Hub '${normalized}' not found`,
          HubErrorCode.HUB_NOT_FOUND
        );
      }
    }
    return normalized;
  }

  private async commitRankMutations(
    mutations: PolicyRankMutation[],
    deleteId?: string
  ): Promise<void> {
    if (this.repo.applyRankMutationsTx) {
      await this.repo.applyRankMutationsTx(mutations, deleteId);
      return;
    }
    for (const m of mutations) {
      await this.repo.updatePolicy(m.id, m.changes);
    }
    if (deleteId) {
      await this.repo.deletePolicy(deleteId);
    }
  }

  private emitPolicyChanged(hubId: string | null | undefined, policyId: string, action: string): void {
    const payload = { hubId: hubId ?? null, policyId, action };
    eventBus?.emit?.('charging.policyChanged', payload);
    eventBus?.emit?.(SOCKET_EVENTS.CHARGING_POLICY_UPDATED, payload);
  }

  private getHubOperatorManagedHubId(actor?: AuthUserPayload): string | null {
    if (!actor || actor.role !== Role.HUB_OPERATOR) return null;
    const managed = actor.managedHubId?.trim();
    if (!managed) {
      throw new ForbiddenError(
        'Hub Operator account is not assigned to a managed hub.',
        HubErrorCode.HUB_ACCESS_FORBIDDEN
      );
    }
    return normalizeHubId(managed);
  }

  private canActorViewPolicy(policy: SmartChargingPolicy, actor?: AuthUserPayload): boolean {
    const managedHubId = this.getHubOperatorManagedHubId(actor);
    if (!managedHubId) return true;
    const policyHubId = policy.hubId ?? null;
    if (policyHubId === managedHubId) return true;
    if (policyHubId === null && (policy.isActive || policy.id === DEFAULT_POLICY_ID)) return true;
    return false;
  }

  private assertActorCanMutatePolicy(policy: SmartChargingPolicy, actor?: AuthUserPayload): void {
    const managedHubId = this.getHubOperatorManagedHubId(actor);
    if (!managedHubId) return;
    if ((policy.hubId ?? null) !== managedHubId) {
      throw new ForbiddenError(
        `Hub Operator can only modify charging policies belonging to assigned hub '${managedHubId}'.`,
        SystemErrorCode.FORBIDDEN
      );
    }
  }

  private async getOrderedActiveCustom(
    excludeId?: string,
    scopeHubId: string | null = null
  ): Promise<SmartChargingPolicy[]> {
    const all = await this.repo.findAllPolicies();
    const targetScope = scopeHubId ?? null;
    return all
      .filter(
        (p) =>
          p.id !== DEFAULT_POLICY_ID &&
          p.isActive &&
          p.id !== excludeId &&
          (p.hubId ?? null) === targetScope
      )
      .sort((a, b) => {
        const ra = a.priorityRank ?? DEFAULT_POLICY_PRIORITY_RANK - 1;
        const rb = b.priorityRank ?? DEFAULT_POLICY_PRIORITY_RANK - 1;
        if (ra !== rb) return ra - rb;
        return parsePolicyNumber(a.id) - parsePolicyNumber(b.id);
      });
  }

  private async nextPolicyNumber(): Promise<number> {
    const policies = await this.repo.findAllPolicies();
    const max = policies
      .map((p) => parsePolicyNumber(p.id))
      .filter((num) => num !== Number.MAX_SAFE_INTEGER)
      .reduce((a, b) => Math.max(a, b), 1);
    return max + 1;
  }

  async listPolicies(actor?: AuthUserPayload): Promise<ChargingPolicyListItemDto[]> {
    const policies = await this.repo.findAllPolicies();
    const visible = policies.filter((p) => this.canActorViewPolicy(p, actor));
    const mapped: ChargingPolicyListItemDto[] = visible.map((p) => {
      const detail = toDetail(p);
      return {
        ...detail,
        updatedAt: detail.updatedAt ?? p.updatedAt.toISOString(),
      };
    });
    return sortPoliciesByPriorityRank(mapped);
  }

  async getPolicy(id: string, actor?: AuthUserPayload): Promise<ChargingPolicyDetailDto> {
    const policy = await this.getPolicyOrThrow(id);
    if (!this.canActorViewPolicy(policy, actor)) {
      throw new ForbiddenError(
        'You do not have permission to view this charging policy.',
        SystemErrorCode.FORBIDDEN
      );
    }
    return toDetail(policy);
  }

  async createPolicy(
    input: ChargingPolicyInputDto,
    actor?: AuthUserPayload
  ): Promise<ChargingPolicyDetailDto> {
    validateInput(input, true);
    const now = systemClock.now();
    const managedHubId = this.getHubOperatorManagedHubId(actor);
    let normalizedHubId: string | null;
    if (managedHubId) {
      if (input.hubId === null) {
        throw new ForbiddenError(
          'Hub Operator cannot create global charging policies.',
          SystemErrorCode.FORBIDDEN
        );
      }
      const requested = await this.validateHubScope(input.hubId ?? managedHubId);
      if (requested !== managedHubId) {
        throw new ForbiddenError(
          `Hub Operator can only create charging policies for assigned hub '${managedHubId}'.`,
          SystemErrorCode.FORBIDDEN
        );
      }
      normalizedHubId = managedHubId;
    } else {
      normalizedHubId = await this.validateHubScope(input.hubId);
    }
    const params = pickParameters(input) as ChargingPolicyParameters;

    let nextNum = await this.nextPolicyNumber();
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const id = formatPolicyId(nextNum + attempt);
      try {
        const policy = await this.repo.createPolicy({
          id,
          hubId: normalizedHubId,
          name: input.name!.trim(),
          parameters: params,
          priorityRank: null, // Created inactive; auto-assigned rank on Activate
          isActive: false,
          createdAt: now,
          updatedAt: now,
        });
        this.emitPolicyChanged(policy.hubId, policy.id, 'created');
        return toDetail(policy);
      } catch (error) {
        if (isPrismaUniqueConstraint(error) && attempt < 7) {
          nextNum = Math.max(nextNum + attempt + 1, await this.nextPolicyNumber());
          continue;
        }
        throw error;
      }
    }

    throw new BadRequestError(
      'Unable to allocate a unique policy ID after concurrent attempts.',
      ChargingErrorCode.INVALID_POLICY_DATA
    );
  }

  async updatePolicy(
    id: string,
    input: ChargingPolicyInputDto,
    actor?: AuthUserPayload
  ): Promise<ChargingPolicyDetailDto> {
    assertMutablePolicy(id);
    const policy = await this.getPolicyOrThrow(id);
    this.assertActorCanMutatePolicy(policy, actor);
    validateInput(input, false);

    const nextStart = input.startTime ?? policy.parameters.startTime;
    const nextEnd = input.endTime ?? policy.parameters.endTime;
    if (String(nextStart).trim() === String(nextEnd).trim()) {
      invalid('Start time and end time cannot be identical (use 00:00-23:59 for all-day).');
    }

    const managedHubId = this.getHubOperatorManagedHubId(actor);
    const normalizedHubId =
      input.hubId === undefined ? undefined : await this.validateHubScope(input.hubId);

    if (managedHubId && normalizedHubId !== undefined && normalizedHubId !== managedHubId) {
      throw new ForbiddenError(
        `Hub Operator cannot change policy scope outside assigned hub '${managedHubId}'.`,
        SystemErrorCode.FORBIDDEN
      );
    }

    const oldScope = policy.hubId ?? null;
    const newScope = normalizedHubId !== undefined ? normalizedHubId : oldScope;
    const scopeChanged = policy.isActive && oldScope !== newScope;

    const nextChanges: Partial<SmartChargingPolicy> = {
      ...(normalizedHubId !== undefined ? { hubId: normalizedHubId } : {}),
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      parameters: {
        ...policy.parameters,
        ...pickParameters(input),
      } as ChargingPolicyParameters,
    };

    if (input.priorityRank !== undefined && !policy.isActive && input.priorityRank !== null) {
      invalid('Inactive policies cannot be ranked until activated.');
    }

    if (scopeChanged) {
      const oldSiblings = await this.getOrderedActiveCustom(id, oldScope);
      const newSiblings = await this.getOrderedActiveCustom(id, newScope);
      const defaultIdx = newScope !== null ? 0 : newSiblings.length;
      const targetIdx =
        input.priorityRank !== undefined && input.priorityRank !== null
          ? Math.max(0, Math.min(newSiblings.length, input.priorityRank - 1))
          : defaultIdx;
      const reorderedNew = [...newSiblings];
      reorderedNew.splice(targetIdx, 0, policy);

      const mutations: PolicyRankMutation[] = [
        ...oldSiblings.map((item, idx) => ({
          id: item.id,
          changes: { priorityRank: idx + 1 },
        })),
        ...reorderedNew.map((item, idx) => ({
          id: item.id,
          changes: item.id === id ? { ...nextChanges, priorityRank: idx + 1 } : { priorityRank: idx + 1 },
        })),
      ];
      await this.commitRankMutations(mutations);
      const refreshed = await this.getPolicyOrThrow(id);
      this.emitPolicyChanged(oldScope, refreshed.id, 'updated');
      this.emitPolicyChanged(refreshed.hubId, refreshed.id, 'updated');
      return toDetail(refreshed);
    }

    if (input.priorityRank !== undefined && policy.isActive && input.priorityRank !== null) {
      const siblings = await this.getOrderedActiveCustom(id, newScope);
      const clampedIndex = Math.max(0, Math.min(siblings.length, input.priorityRank - 1));
      const reordered = [...siblings];
      reordered.splice(clampedIndex, 0, policy);

      const mutations: PolicyRankMutation[] = reordered.map((item, idx) => ({
        id: item.id,
        changes: item.id === id ? { ...nextChanges, priorityRank: idx + 1 } : { priorityRank: idx + 1 },
      }));
      await this.commitRankMutations(mutations);
      const refreshed = await this.getPolicyOrThrow(id);
      this.emitPolicyChanged(refreshed.hubId, refreshed.id, 'updated');
      return toDetail(refreshed);
    }

    const updated = await this.repo.updatePolicy(id, nextChanges);
    const finalPolicy = updated ?? policy;
    this.emitPolicyChanged(finalPolicy.hubId, finalPolicy.id, 'updated');
    return toDetail(finalPolicy);
  }

  async activatePolicy(
    id: string,
    requestedRank?: number,
    actor?: AuthUserPayload
  ): Promise<ChargingPolicyStatusDto> {
    const existing = await this.getPolicyOrThrow(id);
    this.assertActorCanMutatePolicy(existing, actor);
    if (existing.id === DEFAULT_POLICY_ID) {
      return {
        id: DEFAULT_POLICY_ID,
        priorityRank: DEFAULT_POLICY_PRIORITY_RANK,
        isActive: true,
        status: SmartChargingPolicyStatus.ACTIVE,
      };
    }

    if (requestedRank !== undefined && !isIntInRange(requestedRank, 1, DEFAULT_POLICY_PRIORITY_RANK - 1)) {
      invalid(`priorityRank must be an integer from 1 to ${DEFAULT_POLICY_PRIORITY_RANK - 1}`);
    }

    const scopeHubId = existing.hubId ?? null;
    const siblings = await this.getOrderedActiveCustom(id, scopeHubId);
    const defaultNewIdx = scopeHubId !== null ? 0 : siblings.length;
    const targetIdx =
      requestedRank !== undefined
        ? Math.max(0, Math.min(siblings.length, requestedRank - 1))
        : existing.isActive && existing.priorityRank != null
          ? Math.max(0, Math.min(siblings.length, existing.priorityRank - 1))
          : defaultNewIdx;

    const nextActiveList = [...siblings];
    nextActiveList.splice(targetIdx, 0, existing);

    const mutations: PolicyRankMutation[] = nextActiveList.map((item, idx) => ({
      id: item.id,
      changes: item.id === id ? { isActive: true, priorityRank: idx + 1 } : { priorityRank: idx + 1 },
    }));
    await this.commitRankMutations(mutations);
    const assignedRank = targetIdx + 1;
    this.emitPolicyChanged(existing.hubId, existing.id, 'activated');

    return {
      id,
      priorityRank: assignedRank,
      isActive: true,
      status: SmartChargingPolicyStatus.ACTIVE,
    };
  }

  async deactivatePolicy(id: string, actor?: AuthUserPayload): Promise<ChargingPolicyStatusDto> {
    assertMutablePolicy(id);
    const existing = await this.getPolicyOrThrow(id);
    this.assertActorCanMutatePolicy(existing, actor);
    const remainingActive = await this.getOrderedActiveCustom(id, existing.hubId ?? null);

    const mutations: PolicyRankMutation[] = [
      { id, changes: { isActive: false, priorityRank: null } },
      ...remainingActive.map((item, idx) => ({
        id: item.id,
        changes: { priorityRank: idx + 1 },
      })),
    ];
    await this.commitRankMutations(mutations);
    this.emitPolicyChanged(existing.hubId, existing.id, 'deactivated');

    return {
      id,
      priorityRank: null,
      isActive: false,
      status: SmartChargingPolicyStatus.INACTIVE,
    };
  }

  async deletePolicy(id: string, actor?: AuthUserPayload): Promise<{ id: string; deleted: true }> {
    assertMutablePolicy(id);
    const existing = await this.getPolicyOrThrow(id);
    this.assertActorCanMutatePolicy(existing, actor);
    const remainingActive = await this.getOrderedActiveCustom(id, existing.hubId ?? null);
    const mutations: PolicyRankMutation[] = remainingActive.map((item, idx) => ({
      id: item.id,
      changes: { priorityRank: idx + 1 },
    }));

    await this.commitRankMutations(mutations, id);
    this.emitPolicyChanged(existing.hubId, existing.id, 'deleted');
    return { id, deleted: true };
  }

  async resolveEffectivePolicy(
    hubId?: string,
    now: Date = systemClock.now()
  ): Promise<ChargingPolicyDetailDto> {
    const policies = await this.repo.findAllPolicies();
    return resolveActivePolicyFromList(policies, hubId, now);
  }
}
