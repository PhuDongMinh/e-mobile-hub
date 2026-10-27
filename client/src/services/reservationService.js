import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import apiClient from './apiClient.js';

export const HOLD_MINUTES = 15;

const DESTINATION_KEY = 'emh.destination';
const START_KEY = 'emh.startPoint';
const DROPOFF_KEY = 'emh.dropoffHub';
const HOLD_KEY = 'emh.activeHold';

function read(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key));
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    if (value == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private mode); the flow still works for the current page.
  }
  // Lets the global status bar and Reservations follow holds and trips started on another screen.
  window.dispatchEvent(new Event('emh:store'));
}

export const getDestination = () => read(DESTINATION_KEY);
export const saveDestination = (destination) => write(DESTINATION_KEY, destination);

// Route search on Explore (Ride): start point → pickup hubs, destination → drop-off hubs.
export const getStartPoint = () => read(START_KEY);
export const saveStartPoint = (start) => write(START_KEY, start);
// { id, name } of the drop-off hub the student picked; UI-04 falls back to the hub nearest the destination.
export const getDropoffHub = () => read(DROPOFF_KEY);
export const saveDropoffHub = (hub) => write(DROPOFF_KEY, hub);

export const getActiveHold = () => read(HOLD_KEY);
export const clearActiveHold = () => write(HOLD_KEY, null);

export async function reserveVehicle({ userId, vehicle, pickupHub, destinationHub }) {
  const { data } = await apiClient(API_V1_ROUTES.BOOKINGS.RESERVE_VEHICLE, {
    method: 'POST',
    body: JSON.stringify({
      userId,
      vehicleId: vehicle.id,
      pickupHubId: pickupHub.id,
      destinationHubId: destinationHub.id,
    }),
  });

  const hold = {
    reservation: data,
    vehicle,
    pickupHub,
    destinationHub,
    expiresAt: Date.parse(data?.endTime) || Date.now() + HOLD_MINUTES * 60 * 1000,
  };
  write(HOLD_KEY, hold);
  return hold;
}

const TRIP_KEY = 'emh.activeTrip';

export const getActiveTrip = () => read(TRIP_KEY);

// The server has no pickup/trip endpoint yet, so the started trip is kept on this device.
// destinationHub: the drop-off hub chosen on Explore / UI-04; the return screen checks that hub first.
export function startTrip({ vehicle, pickupHub, destinationHub = null }) {
  const trip = {
    vehicle,
    pickupHub,
    destinationHub: destinationHub ?? getActiveHold()?.destinationHub ?? getDropoffHub() ?? null,
    startBattery: vehicle.currentBatterySoc ?? vehicle.battery ?? 100,
    startedAt: Date.now(),
  };
  write(TRIP_KEY, trip);
  clearActiveHold();
  return trip;
}

export const endTrip = () => write(TRIP_KEY, null);

// Clears everything this tab keeps for the Explore → Trip flow (used on log out).
export function clearFlowState() {
  [DESTINATION_KEY, START_KEY, DROPOFF_KEY, HOLD_KEY, TRIP_KEY].forEach((key) => write(key, null));
}

// The server has no cancel endpoint yet, so cancelling only releases the hold on this device.
export async function cancelReservation() {
  clearActiveHold();
}
