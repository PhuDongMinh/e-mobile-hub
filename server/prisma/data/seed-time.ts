// Shared timestamps only; these helpers never create or modify seed records.
export const BASELINE_TIME = new Date('2026-10-28T08:00:00.000Z');
export const timeOffset = (hours: number, minutes = 0): Date =>
  new Date(BASELINE_TIME.getTime() + (hours * 60 + minutes) * 60 * 1000);

// Keep active demo holds and reservations relative to the seed run.
export const SEED_RUN_NOW = new Date();
export const relativeOffset = (hours: number, minutes = 0): Date =>
  new Date(SEED_RUN_NOW.getTime() + (hours * 60 + minutes) * 60 * 1000);
