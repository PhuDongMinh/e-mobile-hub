import { ChargingPointStatus /*, ConnectorType, ConnectorStatus */ } from '@e-mobile-hub/shared/domain/enum';

export interface ChargingPoint {
  id: string;
  hubId: string;
  code: string; // Charging point code at the Hub (e.g., CP-01)
  model?: string | null;
  maxPowerKw: number;
  status: ChargingPointStatus; // default: 'OPERATIONAL'
  createdAt: Date;
  updatedAt: Date;
}

// [DEPRECATED / REMOVED]: ConnectorType & ConnectorStatus were merged/removed in shared/src/domain/enum.ts
// export interface ChargingConnector {
//   id: string;
//   chargingPointId: string;
//   parkingSpaceId?: string | null;
//   connectorNumber: number;
//   connectorType: ConnectorType; // default: 'AC_STANDARD_PLUG'
//   maxOutputPowerKw: number;
//   status: ConnectorStatus; // default: 'AVAILABLE'
//   createdAt: Date;
//   updatedAt: Date;
// }
