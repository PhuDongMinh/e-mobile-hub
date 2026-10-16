import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import apiClient from './apiClient.js';

export const HOLD_MINUTES = 15;

const DESTINATION_KEY = 'emh.destination';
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
}

export const getDestination = () => read(DESTINATION_KEY);
export const saveDestination = (destination) => write(DESTINATION_KEY, destination);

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
export function startTrip({ vehicle, pickupHub }) {
  const trip = { vehicle, pickupHub, startedAt: Date.now() };
  write(TRIP_KEY, trip);
  clearActiveHold();
  return trip;
}

// The server has no cancel endpoint yet, so cancelling only releases the hold on this device.
export async function cancelReservation() {
  clearActiveHold();
}
