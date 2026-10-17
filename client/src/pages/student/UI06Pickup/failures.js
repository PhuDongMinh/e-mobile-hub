import { MIN_BATTERY } from './verifyCode.js';

export const FAILURES = {
  conflict: {
    title: 'Vehicle is being held',
    body: () => 'Another student has an active reservation for this vehicle.',
    detail: () => 'Reserved by another student',
    tone: 'reserved',
    badge: 'Reserved',
    alert: 'Reserved by another student',
    primary: 'Enter another code',
  },
  inUse: {
    title: 'Vehicle already in use',
    body: () => 'This vehicle is currently part of another active trip.',
    detail: () => 'Currently in use',
    primary: 'Enter another code',
  },
  lowBattery: {
    title: 'Battery too low',
    body: (v) => `This vehicle has only ${v.currentBatterySoc}% battery and cannot be picked up.`,
    detail: (v) => `${v.currentBatterySoc}% battery · charging required`,
    alert: `Battery below ${MIN_BATTERY}%`,
    primary: 'Choose another vehicle',
    toHub: true,
  },
  incident: {
    title: 'Vehicle unavailable',
    body: () => 'A fault has been reported for this vehicle.',
    detail: () => 'Equipment incident reported',
    alert: 'Reported for repair',
    primary: 'Choose another vehicle',
    toHub: true,
  },
  expired: {
    title: 'Reservation expired',
    body: () => 'Your vehicle hold ended before the vehicle code was verified.',
    detail: () => 'Reservation no longer valid',
    alert: 'Reservation expired',
    primary: 'View available vehicles',
    toHub: true,
  },
};
