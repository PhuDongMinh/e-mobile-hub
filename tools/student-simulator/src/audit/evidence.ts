import type { ActiveState } from '../api/session.ts';
import type { SimulatorConfig } from '../config.ts';

export function validRunId(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
}

export function auditMetadata(env: Record<string, string | undefined>, config: SimulatorConfig) {
  const { SIM_RUN_ID: id, SIM_GIT_COMMIT: gitCommit, SIM_ENVIRONMENT: environment } = env;
  if (id !== undefined && !validRunId(id)) throw new Error('Invalid SIM_RUN_ID.');
  if (gitCommit !== undefined && !/^[a-f0-9]{7,64}$/i.test(gitCommit)) throw new Error('Invalid SIM_GIT_COMMIT.');
  if (environment !== undefined && !validRunId(environment)) throw new Error('Invalid SIM_ENVIRONMENT.');
  return {
    id,
    gitCommit: gitCommit ?? null,
    environment: environment ?? null,
    config: {
      baseUrl: config.baseUrl, students: config.students, accountOffset: config.accountOffset,
      maxDuration: config.maxDuration, gracefulStop: config.gracefulStop,
      requestTimeout: config.requestTimeout, readRetries: config.readRetries, maxPages: config.maxPages,
    },
  };
}

export function snapshotEvidence(state: ActiveState) {
  return [
    ...state.vehicleReservations.map(({ id, vehicleId, status }) => ({ type: 'hold', id, status, vehicleId })),
    ...(state.trip ? [{ type: 'trip', ...state.trip }] : []),
    ...state.parkingReservations.map(({ id, hubId, slotId, status }) => ({ type: 'parking', id, hubId, slotId, status })),
    ...state.chargingReservations.map(({ id, hubId, chargerId, status, parkingReservationId, sessionId }) => ({
      type: 'charging', id, hubId, chargerId, status, parkingReservationId, sessionId,
    })),
  ];
}
