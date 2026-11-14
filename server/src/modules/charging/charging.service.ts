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
  const keys = ['startTime', 'endTime', 'days', 'priority', 'minimumVehicleBatteryPercent', 'maximumConcurrentSessions'] as const;
  return Object.fromEntries(keys.filter((key) => input[key] !== undefined).map((key) => [key, input[key]]));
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

  private async getPolicyOrThrow(id: string): Promise<SmartChargingPolicy> {
    const policy = await this.repo.findPolicyById(id);
    if (!policy) throw new NotFoundError(`Charging policy '${id}' not found`, ChargingErrorCode.POLICY_NOT_FOUND);
    return policy;
  }

  async listPolicies(): Promise<ChargingPolicyListItemDto[]> {
    const policies = await this.repo.findAllPolicies();
    return policies.map((p) => {
      const parameters = p.parameters as unknown as ChargingPolicyParameters;
      return {
        id: p.id,
        name: p.name,
        isActive: p.isActive,
        startTime: parameters.startTime,
        endTime: parameters.endTime,
      };
    });
  }

  async getPolicy(id: string): Promise<ChargingPolicyDetailDto> {
    return toDetail(await this.getPolicyOrThrow(id));
  }

  async createPolicy(input: ChargingPolicyInputDto): Promise<ChargingPolicyDetailDto> {
    validateInput(input, true);
    const policy = await this.repo.createPolicy(input.name!.trim(), pickParameters(input) as ChargingPolicyParameters);
    return toDetail(policy);
  }

  async updatePolicy(id: string, input: ChargingPolicyInputDto): Promise<ChargingPolicyDetailDto> {
    validateInput(input, false);
    const updated = await this.repo.updatePolicy(id, input, pickParameters(input));
    if (!updated) throw new NotFoundError(`Charging policy '${id}' not found`, ChargingErrorCode.POLICY_NOT_FOUND);
    return toDetail(updated);
  }

  /** Only one policy is active at a time: activating one turns the others off. */
  async activatePolicy(id: string): Promise<ChargingPolicyStatusDto> {
    const policy = await this.repo.activatePolicy(id);
    if (!policy) throw new NotFoundError(`Charging policy '${id}' not found`, ChargingErrorCode.POLICY_NOT_FOUND);
    return { id, isActive: true };
  }

  /** When nothing is left active, the Default policy is switched back on. */
  async deactivatePolicy(id: string): Promise<ChargingPolicyStatusDto> {
    const policy = await this.repo.deactivatePolicy(id, DEFAULT_POLICY_ID);
    if (!policy) throw new NotFoundError(`Charging policy '${id}' not found`, ChargingErrorCode.POLICY_NOT_FOUND);
    return { id, isActive: policy.isActive };
  }
}

export const chargingService = new ChargingService();
export default chargingService;
