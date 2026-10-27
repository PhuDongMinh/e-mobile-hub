import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import apiClient from './apiClient.js';

const SESSION_KEY = 'emh.session';

export const HOME_BY_ROLE = {
  STUDENT: '/student/search',
  SYSTEM_OPERATOR: '/system/network',
  HUB_OPERATOR: '/hub/dispatch',
  MAINTENANCE_STAFF: '/maintenance/tasks',
};

export async function login(email, password) {
  const { data } = await apiClient(API_V1_ROUTES.AUTH.LOGIN, {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  localStorage.setItem(SESSION_KEY, JSON.stringify(data));
  return data;
}

export async function register(payload) {
  const { data } = await apiClient(API_V1_ROUTES.AUTH.REGISTER, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data;
}

// Password recovery is out of MVP scope on the server, so this only simulates the request.
export async function requestPasswordReset(email) {
  return { email, expiresInMinutes: 15 };
}

export function getSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY));
  } catch {
    return null;
  }
}

export function logout() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}
