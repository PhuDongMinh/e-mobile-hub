import {
  ChargingPolicyPriority,
  SmartChargingPolicyStatus,
} from '@e-mobile-hub/shared/domain/enum';
import { ChargingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { BadRequestError, NotFoundError } from '../../core/errors/app.error.js';
import { formatIsoWithOffset, getVietnamTimeParts } from '../../core/utils/time.util.js';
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

export const DEFAULT_POLICY_ID = 'POL-001';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PRIORITIES: ChargingPriority[] = [
  ChargingPolicyPriority.FIFO,
  ChargingPolicyPriority.BATTERY_FIRST,
  ChargingPolicyPriority.DEPARTURE_FIRST,
];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const IMMUTABLE_DEFAULT_POLICY_PARAMS: ChargingPolicyParameters = {
  startTime: '00:00',
  endTime: '23:59',
  days: [...DAYS],
  priority: ChargingPolicyPriority.FIFO,
  minimumVehicleBatteryPercent: 30,
};

export interface FleetQueueScoreInput {
  batteryPercent: number;
  departureTime?: Date | null | undefined;
  createdAt: Date;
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
}

function pickParameters(input: ChargingPolicyInputDto): Partial<ChargingPolicyParameters> {
  const { name: _name, hubId: _hubId, ...rest } = input;
  return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
}

const DEFAULT_POLICY_BASELINE_ISO = '2026-01-01T00:00:00.000Z';

export function buildImmutableDefaultPolicyDto(
  policy?: SmartChargingPolicy
): ChargingPolicyListItemDto {
  return {
    id: DEFAULT_POLICY_ID,
    hubId: null,
    name: policy?.name || 'Default policy',
    isActive: true,
    status: SmartChargingPolicyStatus.ACTIVE,
    isDefault: true,
    ...IMMUTABLE_DEFAULT_POLICY_PARAMS,
    days: [...IMMUTABLE_DEFAULT_POLICY_PARAMS.days],
    updatedAt: policy?.updatedAt ? policy.updatedAt.toISOString() : DEFAULT_POLICY_BASELINE_ISO,
  };
}

function toDetail(policy: SmartChargingPolicy): ChargingPolicyDetailDto {
  if (policy.id === DEFAULT_POLICY_ID) {
    return buildImmutableDefaultPolicyDto(policy);
  }

  const params = policy.parameters as ChargingPolicyParameters;
  return {
    id: policy.id,
    hubId: policy.hubId ?? null,
    name: policy.name,
    isActive: policy.isActive,
    status: policy.isActive ? SmartChargingPolicyStatus.ACTIVE : SmartChargingPolicyStatus.INACTIVE,
    isDefault: false,
    startTime: params.startTime,
    endTime: params.endTime,
    days: params.days,
    priority: params.priority,
    minimumVehicleBatteryPercent: params.minimumVehicleBatteryPercent,
    updatedAt: policy.updatedAt.toISOString(),
  };
}

function parseHhmmToMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm).trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function getPolicyWindowDurationMinutes(startTime: string, endTime: string): number {
  const startMin = parseHhmmToMinutes(startTime);
  const endMin = parseHhmmToMinutes(endTime);
  if (startMin === null || endMin === null || startMin === endMin) return 1440;
  return startMin < endMin ? endMin - startMin : 1440 - startMin + endMin;
}

export function isPolicyInScheduleWindow(policy: ChargingPolicyDetailDto, now: Date): boolean {
  const vn = getVietnamTimeParts(now);
  if (Array.isArray(policy.days) && policy.days.length > 0 && !policy.days.includes(vn.day)) {
    return false;
  }
  const startMin = parseHhmmToMinutes(policy.startTime);
  const endMin = parseHhmmToMinutes(policy.endTime);
  if (startMin === null || endMin === null || startMin === endMin) return true;
  if (startMin < endMin) {
    return vn.minutesOfDay >= startMin && vn.minutesOfDay <= endMin;
  }
  // Cross-midnight window (e.g. 22:30..05:45)
  return vn.minutesOfDay >= startMin || vn.minutesOfDay <= endMin;
}

/**
 * Pure resolver returning the currently effective SmartChargingPolicy for a hub at timestamp `now`.
 * Precedence:
 *   1. Active custom policies matching hub scope + schedule window:
 *      - Hub-scoped (hubId matches) > Network-wide (hubId == null)
 *      - Narrower schedule window (smaller durationMinutes) > wider window
 *      - Most recently updated (updatedAt DESC)
 *   2. Immutable Default Policy POL-001 (always active 24/7, FIFO, 30%, lowest precedence).
 */
export function resolveActivePolicyFromList(
  policies: SmartChargingPolicy[],
  hubId?: string,
  now: Date = new Date()
): ChargingPolicyDetailDto {
  const matchingCustom = policies
    .filter((p) => p.id !== DEFAULT_POLICY_ID && p.isActive)
    .filter((p) => !p.hubId || (hubId !== undefined && p.hubId === hubId))
    .map((raw) => ({ raw, detail: toDetail(raw) }))
    .filter(({ detail }) => isPolicyInScheduleWindow(detail, now));

  if (matchingCustom.length > 0) {
    matchingCustom.sort((a, b) => {
      const scopeA = a.raw.hubId ? 1 : 0;
      const scopeB = b.raw.hubId ? 1 : 0;
      if (scopeB !== scopeA) return scopeB - scopeA;

      const durA = getPolicyWindowDurationMinutes(a.detail.startTime, a.detail.endTime);
      const durB = getPolicyWindowDurationMinutes(b.detail.startTime, b.detail.endTime);
      if (durA !== durB) return durA - durB;

      return new Date(b.raw.updatedAt).getTime() - new Date(a.raw.updatedAt).getTime();
    });
    return matchingCustom[0]!.detail;
  }

  const dbDefault = policies.find((p) => p.id === DEFAULT_POLICY_ID);
  return buildImmutableDefaultPolicyDto(dbDefault);
}

/**
 * CSS-Specificity-style Multi-Tier Weighted Scoring (50 / 40 / 8 / 2 = 100 scale):
 *  - Tier 1 (+50 pts): Below policy minimumVehicleBatteryPercent threshold
 *  - Tier 2 (0..40 pts): Primary policy criterion (battery_first | departure_first | fifo)
 *  - Tier 3 (0..8 pts): Secondary criterion (departure for battery_first; battery otherwise)
 *  - Tier 4 (0..2 pts): Final tie-breaker (fifo; or departure when fifo is primary)
 */
export function computeFleetQueuePriority(
  input: FleetQueueScoreInput,
  policy: Pick<ChargingPolicyDetailDto, 'priority' | 'minimumVehicleBatteryPercent'>,
  now: Date = new Date()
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

  const roundedBat = Math.round(clampedBattery);
  if (policy.priority === ChargingPolicyPriority.BATTERY_FIRST) {
    tier2 = 40 * sBattery;
    tier3 = 8 * sDeparture;
    tier4 = 2 * sFifo;
    priorityReason = isBelowThreshold
      ? `Low <${policy.minimumVehicleBatteryPercent}% (${roundedBat}%)${depLabel ? ` · Ready ${depLabel}` : ''}`
      : `Battery ${roundedBat}%${depLabel ? ` · Ready ${depLabel}` : ''}`;
  } else if (policy.priority === ChargingPolicyPriority.DEPARTURE_FIRST) {
    tier2 = 40 * sDeparture;
    tier3 = 8 * sBattery;
    tier4 = 2 * sFifo;
    priorityReason = depLabel
      ? `Ready ${depLabel} · ${roundedBat}% SoC`
      : `No deadline · ${roundedBat}% SoC`;
  } else {
    tier2 = 40 * sFifo;
    tier3 = 8 * sBattery;
    tier4 = 2 * sDeparture;
    priorityReason = isBelowThreshold
      ? `Low <${policy.minimumVehicleBatteryPercent}% · FIFO (${roundedBat}%)`
      : `FIFO · ${roundedBat}% SoC`;
  }

  return {
    priorityScore: Number((tier1 + tier2 + tier3 + tier4).toFixed(4)),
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

  private async nextPolicyId(): Promise<string> {
    const policies = await this.repo.findAllPolicies();
    // Reserve POL-001 strictly for the immutable system default policy
    const max = policies
      .map((p) => Number(p.id.replace('POL-', '')))
      .filter(Number.isFinite)
      .reduce((a, b) => Math.max(a, b), 1);
    return `POL-${String(max + 1).padStart(3, '0')}`;
  }

  async listPolicies(): Promise<ChargingPolicyListItemDto[]> {
    const policies = await this.repo.findAllPolicies();
    const mapped: ChargingPolicyListItemDto[] = policies.map((p) => {
      const detail = toDetail(p);
      return {
        ...detail,
        updatedAt: detail.updatedAt ?? p.updatedAt.toISOString(),
      };
    });
    const hasDefault = mapped.some((p) => p.id === DEFAULT_POLICY_ID);
    const withDefault = hasDefault ? mapped : [buildImmutableDefaultPolicyDto(), ...mapped];
    return withDefault.sort((a, b) => {
      if (a.id === DEFAULT_POLICY_ID) return -1;
      if (b.id === DEFAULT_POLICY_ID) return 1;
      return a.id.localeCompare(b.id);
    });
  }

  async getPolicy(id: string): Promise<ChargingPolicyDetailDto> {
    if (id === DEFAULT_POLICY_ID) {
      const policy = await this.repo.findPolicyById(DEFAULT_POLICY_ID);
      return buildImmutableDefaultPolicyDto(policy ?? undefined);
    }
    return toDetail(await this.getPolicyOrThrow(id));
  }

  async createPolicy(input: ChargingPolicyInputDto): Promise<ChargingPolicyDetailDto> {
    validateInput(input, true);
    const now = new Date();
    const id = await this.nextPolicyId();
    const normalizedHubId =
      typeof input.hubId === 'string' && input.hubId.trim() ? input.hubId.trim() : null;
    const policy = await this.repo.createPolicy({
      id,
      hubId: normalizedHubId,
      name: input.name!.trim(),
      parameters: pickParameters(input),
      isActive: false,
      createdAt: now,
      updatedAt: now,
    });
    return toDetail(policy);
  }

  async updatePolicy(id: string, input: ChargingPolicyInputDto): Promise<ChargingPolicyDetailDto> {
    assertMutablePolicy(id);
    const policy = await this.getPolicyOrThrow(id);
    validateInput(input, false);
    const normalizedHubId =
      input.hubId === undefined
        ? undefined
        : typeof input.hubId === 'string' && input.hubId.trim()
          ? input.hubId.trim()
          : null;
    const updated = await this.repo.updatePolicy(id, {
      ...(normalizedHubId !== undefined ? { hubId: normalizedHubId } : {}),
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      parameters: { ...policy.parameters, ...pickParameters(input) },
    });
    return toDetail(updated!);
  }

  async activatePolicy(id: string): Promise<ChargingPolicyStatusDto> {
    if (id === DEFAULT_POLICY_ID) {
      return {
        id: DEFAULT_POLICY_ID,
        isActive: true,
        status: SmartChargingPolicyStatus.ACTIVE,
      };
    }
    await this.getPolicyOrThrow(id);
    const updated = await this.repo.setPolicyActive(id, true);
    const active = updated?.isActive ?? true;
    return {
      id,
      isActive: active,
      status: active ? SmartChargingPolicyStatus.ACTIVE : SmartChargingPolicyStatus.INACTIVE,
    };
  }

  async deactivatePolicy(id: string): Promise<ChargingPolicyStatusDto> {
    assertMutablePolicy(id);
    await this.getPolicyOrThrow(id);
    const updated = await this.repo.setPolicyActive(id, false);
    const active = updated?.isActive ?? false;
    return {
      id,
      isActive: active,
      status: active ? SmartChargingPolicyStatus.ACTIVE : SmartChargingPolicyStatus.INACTIVE,
    };
  }

  async deletePolicy(id: string): Promise<{ id: string; deleted: true }> {
    assertMutablePolicy(id);
    await this.getPolicyOrThrow(id);
    const deleted = await this.repo.deletePolicy(id);
    if (!deleted) {
      throw new NotFoundError(
        `Charging policy '${id}' not found`,
        ChargingErrorCode.POLICY_NOT_FOUND
      );
    }
    return { id, deleted: true };
  }

  async resolveEffectivePolicy(
    hubId?: string,
    now: Date = new Date()
  ): Promise<ChargingPolicyDetailDto> {
    const policies = await this.repo.findAllPolicies();
    return resolveActivePolicyFromList(policies, hubId, now);
  }
}
