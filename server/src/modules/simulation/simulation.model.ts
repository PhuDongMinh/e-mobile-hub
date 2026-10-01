import { SimulationScenarioStatus } from '@e-mobile-hub/shared/domain/enum';

export interface SimulationScenario {
  id: string;
  code: string; // Scenario code: SIM-2026-001
  name: string;
  createdBy: string; // Operator who runs What-if simulation (UC-14)
  baselineTimestamp: Date; // Real data timestamp used as starting point
  status: SimulationScenarioStatus; // default: 'DRAFT'
  parameters: any; // Demand multipliers, injected incidents, vehicle ratios...
  results?: any | null; // Forecasted congestion, dispatch recommendations
  createdAt: Date;
  updatedAt: Date;
}
