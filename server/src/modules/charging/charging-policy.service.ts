import { ChargingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { chargingPolicy as defaultChargingConfig } from '../../core/configs/config.js';
import { BadRequestError, NotFoundError } from '../../core/errors/app.error.js';
import { getVietnamTimeParts } from '../../core/utils/time.util.js';
import { SmartChargingPolicy } from './charging.model.js';
import type { IChargingPolicyRepository } from './repository/charging-policy.repo.js';
import {
  ChargingPolicyDetailDto,
  ChargingPolicyInputDto,
  ChargingPolicyListItemDto,
  ChargingPolicyParameters,
  ChargingPolicyStatusDto,
  ChargingPriority,
} from './charging-policy.dto.js';
import { systemClock } from '../../core/time/system-clock.js';

export const DEFAULT_POLICY_ID = 'POL-001';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PRIORITIES: ChargingPriority[] = ['fifo', 'battery_first', 'departure_first'];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function invalid(message: string): never {
  throw new BadRequestError(message, ChargingErrorCode.INVALID_POLICY_DATA);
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
    'maximumConcurrentSessions',
  ] as const;
  if (requireAll) {
    const missing = fields.filter((f) => input[f] === undefined);
    if (missing.length) invalid(`Missing required fields: ${missing.join(', ')}`);
  }

  if (input.name !== undefined && (typeof input.name !== 'string' || !input.name.trim())) {
    invalid('name must be a non-empty string');
  }
  if (input.startTime !== undefined && !TIME_PATTERN.test(String(input.startTime))) {
    invalid('startTime must be HH:mm');
  }
  if (input.endTime !== undefined && !TIME_PATTERN.test(String(input.endTime))) {
    invalid('endTime must be HH:mm');
  }
  if (
    input.days !== undefined &&
    (!Array.isArray(input.days) || !input.days.length || input.days.some((d) => !DAYS.includes(d)))
  ) {
    invalid(`days must be a non-empty array of ${DAYS.join(', ')}`);
  }
  if (input.priority !== undefined && !PRIORITIES.includes(input.priority)) {
    invalid(`priority must be one of ${PRIORITIES.join(', ')}`);
  }
  if (
    input.minimumVehicleBatteryPercent !== undefined &&
    !isIntInRange(input.minimumVehicleBatteryPercent, 0, 100)
  ) {
    invalid('minimumVehicleBatteryPercent must be an integer from 0 to 100');
  }
  if (
    input.maximumConcurrentSessions !== undefined &&
    !isIntInRange(input.maximumConcurrentSessions, 1, 1000)
  ) {
    invalid('maximumConcurrentSessions must be a positive integer');
  }
}

function pickParameters(input: ChargingPolicyInputDto): Partial<ChargingPolicyParameters> {
  const { name: _name, ...rest } = input;
  return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
}

function toDetail(policy: SmartChargingPolicy): ChargingPolicyDetailDto {
  const params = policy.parameters as ChargingPolicyParameters;
  return {
    id: policy.id,
    name: policy.name,
    isActive: policy.isActive,
    startTime: params.startTime,
    endTime: params.endTime,
    days: params.days,
    priority: params.priority,
    minimumVehicleBatteryPercent: params.minimumVehicleBatteryPercent,
    maximumConcurrentSessions: params.maximumConcurrentSessions,
  };
}

function parseHhmmToMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm).trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function isPolicyInScheduleWindow(policy: ChargingPolicyDetailDto, now: Date): boolean {
  const vn = getVietnamTimeParts(now);
  if (Array.isArray(policy.days) && policy.days.length > 0 && !policy.days.includes(vn.day)) {
    return false;
  }
  const startMin = parseHhmmToMinutes(policy.startTime);
  const endMin = parseHhmmToMinutes(policy.endTime);
  if (startMin === null || endMin === null) return true;
  if (startMin <= endMin) {
    return vn.minutesOfDay >= startMin && vn.minutesOfDay <= endMin;
  }
  // Cross-midnight window (e.g. 22:00..06:00)
  return vn.minutesOfDay >= startMin || vn.minutesOfDay <= endMin;
}

/**
 * Pure resolver returning the currently effective SmartChargingPolicy for a hub at timestamp `now`.
 * Prioritizes hub-scoped active policy -> network-wide active policy -> POL-001 fallback -> config defaults.
 */
export function resolveActivePolicyFromList(
  policies: SmartChargingPolicy[],
  hubId?: string,
  now: Date = systemClock.now()
): ChargingPolicyDetailDto {
  const active = policies.filter((p) => p.isActive).map(toDetail);
  const scoped = hubId
    ? active.find((p) => policies.find((raw) => raw.id === p.id)?.hubId === hubId && isPolicyInScheduleWindow(p, now))
    : undefined;
  if (scoped) return scoped;

  const networkMatched = active.find(
    (p) => !policies.find((raw) => raw.id === p.id)?.hubId && isPolicyInScheduleWindow(p, now)
  );
  if (networkMatched) return networkMatched;

  const fallbackDefault = policies.find((p) => p.id === DEFAULT_POLICY_ID);
  if (fallbackDefault) return toDetail(fallbackDefault);

  return {
    id: DEFAULT_POLICY_ID,
    name: 'Default fallback policy',
    isActive: true,
    startTime: '00:00',
    endTime: '23:59',
    days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    priority: 'fifo',
    minimumVehicleBatteryPercent: defaultChargingConfig.priorityBattery,
    maximumConcurrentSessions: 10,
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

  private async nextPolicyId(): Promise<string> {
    const policies = await this.repo.findAllPolicies();
    const max = policies
      .map((p) => Number(p.id.replace('POL-', '')))
      .filter(Number.isFinite)
      .reduce((a, b) => Math.max(a, b), 0);
    return `POL-${String(max + 1).padStart(3, '0')}`;
  }

  async listPolicies(): Promise<ChargingPolicyListItemDto[]> {
    const policies = await this.repo.findAllPolicies();
    return policies.map((p) => ({
      id: p.id,
      name: p.name,
      isActive: p.isActive,
      startTime: p.parameters.startTime,
      endTime: p.parameters.endTime,
    }));
  }

  async getPolicy(id: string): Promise<ChargingPolicyDetailDto> {
    return toDetail(await this.getPolicyOrThrow(id));
  }

  async createPolicy(input: ChargingPolicyInputDto): Promise<ChargingPolicyDetailDto> {
    validateInput(input, true);
    const now = systemClock.now();
    const id = await this.nextPolicyId();
    const policy = await this.repo.createPolicy({
      id,
      hubId: null,
      name: input.name!.trim(),
      parameters: pickParameters(input),
      isActive: false,
      createdAt: now,
      updatedAt: now,
    });
    return toDetail(policy);
  }

  async updatePolicy(id: string, input: ChargingPolicyInputDto): Promise<ChargingPolicyDetailDto> {
    const policy = await this.getPolicyOrThrow(id);
    validateInput(input, false);
    const updated = await this.repo.updatePolicy(id, {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      parameters: { ...policy.parameters, ...pickParameters(input) },
    });
    return toDetail(updated!);
  }

  async activatePolicy(id: string): Promise<ChargingPolicyStatusDto> {
    await this.getPolicyOrThrow(id);
    const updated = await this.repo.activatePolicy(id);
    return { id, isActive: updated?.isActive ?? true };
  }

  async deactivatePolicy(id: string): Promise<ChargingPolicyStatusDto> {
    await this.getPolicyOrThrow(id);
    const updated = await this.repo.deactivatePolicy(id, DEFAULT_POLICY_ID);
    return { id, isActive: updated?.isActive ?? false };
  }

  async resolveEffectivePolicy(
    hubId?: string,
    now: Date = systemClock.now()
  ): Promise<ChargingPolicyDetailDto> {
    const policies = await this.repo.findAllPolicies();
    return resolveActivePolicyFromList(policies, hubId, now);
  }
}
