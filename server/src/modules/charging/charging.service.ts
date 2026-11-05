import { ChargingErrorCode } from '@e-mobile-hub/shared/domain/error-codes';
import { BadRequestError, NotFoundError } from '../../core/errors/app.error.js';
import { SmartChargingPolicy } from '../bookings/reservations/reservation.model.js';
import { ChargingRepository, chargingRepository as defaultRepo } from './charging.repository.js';
import {
  ChargingPolicyDetailDto,
  ChargingPolicyInputDto,
  ChargingPolicyListItemDto,
  ChargingPolicyParameters,
  ChargingPolicyStatusDto,
  ChargingPriority,
} from './charging.dto.js';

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

/** Checks only the fields present in the body; `requireAll` is used on create. */
function validateInput(input: ChargingPolicyInputDto, requireAll: boolean): void {
  const fields = ['name', 'startTime', 'endTime', 'days', 'priority', 'minimumVehicleBatteryPercent', 'maximumConcurrentSessions'] as const;
  if (requireAll) {
    const missing = fields.filter((f) => input[f] === undefined);
    if (missing.length) invalid(`Missing required fields: ${missing.join(', ')}`);
  }

  if (input.name !== undefined && (typeof input.name !== 'string' || !input.name.trim())) invalid('name must be a non-empty string');
  if (input.startTime !== undefined && !TIME_PATTERN.test(String(input.startTime))) invalid('startTime must be HH:mm');
  if (input.endTime !== undefined && !TIME_PATTERN.test(String(input.endTime))) invalid('endTime must be HH:mm');
  if (input.days !== undefined && (!Array.isArray(input.days) || !input.days.length || input.days.some((d) => !DAYS.includes(d)))) {
    invalid(`days must be a non-empty array of ${DAYS.join(', ')}`);
  }
  if (input.priority !== undefined && !PRIORITIES.includes(input.priority)) invalid(`priority must be one of ${PRIORITIES.join(', ')}`);
  if (input.minimumVehicleBatteryPercent !== undefined && !isIntInRange(input.minimumVehicleBatteryPercent, 0, 100)) {
    invalid('minimumVehicleBatteryPercent must be an integer from 0 to 100');
  }
  if (input.maximumConcurrentSessions !== undefined && !isIntInRange(input.maximumConcurrentSessions, 1, 1000)) {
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

export class ChargingService {
  constructor(private readonly repo: ChargingRepository = defaultRepo) {}

  private getPolicyOrThrow(id: string): SmartChargingPolicy {
    const policy = this.repo.findPolicyById(id);
    if (!policy) throw new NotFoundError(`Charging policy '${id}' not found`, ChargingErrorCode.POLICY_NOT_FOUND);
    return policy;
  }

  private nextPolicyId(): string {
    const max = this.repo
      .findAllPolicies()
      .map((p) => Number(p.id.replace('POL-', '')))
      .filter(Number.isFinite)
      .reduce((a, b) => Math.max(a, b), 0);
    return `POL-${String(max + 1).padStart(3, '0')}`;
  }

  async listPolicies(): Promise<ChargingPolicyListItemDto[]> {
    return this.repo.findAllPolicies().map((p) => ({
      id: p.id,
      name: p.name,
      isActive: p.isActive,
      startTime: p.parameters.startTime,
      endTime: p.parameters.endTime,
    }));
  }

  async getPolicy(id: string): Promise<ChargingPolicyDetailDto> {
    return toDetail(this.getPolicyOrThrow(id));
  }

  async createPolicy(input: ChargingPolicyInputDto): Promise<ChargingPolicyDetailDto> {
    validateInput(input, true);
    const now = new Date();
    const policy = this.repo.createPolicy({
      id: this.nextPolicyId(),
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
    const policy = this.getPolicyOrThrow(id);
    validateInput(input, false);
    const updated = this.repo.updatePolicy(id, {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      parameters: { ...policy.parameters, ...pickParameters(input) },
    });
    return toDetail(updated!);
  }

  /** Only one policy is active at a time: activating one turns the others off. */
  async activatePolicy(id: string): Promise<ChargingPolicyStatusDto> {
    this.getPolicyOrThrow(id);
    for (const p of this.repo.findAllPolicies()) {
      if (p.id !== id && p.isActive) this.repo.updatePolicy(p.id, { isActive: false });
    }
    this.repo.updatePolicy(id, { isActive: true });
    return { id, isActive: true };
  }

  /** When nothing is left active, the Default policy is switched back on. */
  async deactivatePolicy(id: string): Promise<ChargingPolicyStatusDto> {
    this.getPolicyOrThrow(id);
    this.repo.updatePolicy(id, { isActive: false });
    if (!this.repo.findAllPolicies().some((p) => p.isActive)) {
      this.repo.updatePolicy(DEFAULT_POLICY_ID, { isActive: true });
    }
    return { id, isActive: this.repo.findPolicyById(id)!.isActive };
  }
}

export const chargingService = new ChargingService();
export default chargingService;
