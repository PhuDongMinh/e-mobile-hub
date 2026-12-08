import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import apiClient, { SESSION_STORAGE_KEY } from './apiClient.js';

export const AUTH_SESSION_EVENT = 'emh:auth-session';

export const HOME_BY_ROLE = {
  STUDENT: '/student/search',
  SYSTEM_OPERATOR: '/system/network',
  HUB_OPERATOR: '/hub/my-hub',
  MAINTENANCE_STAFF: '/maintenance/tasks',
};

function persistSession(session) {
  sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_SESSION_EVENT, { detail: { session } }));
  }
}

export async function login(email, password) {
  const { data } = await apiClient(API_V1_ROUTES.AUTH.LOGIN, {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  persistSession(data);
  return data;
}

export async function demoLogin(role = 'STUDENT') {
  const { data } = await apiClient(API_V1_ROUTES.AUTH.DEMO_LOGIN, {
    method: 'POST',
    body: JSON.stringify({ role }),
  });
  persistSession(data);
  return data;
}

export async function register(payload) {
  const { data } = await apiClient(API_V1_ROUTES.AUTH.REGISTER, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data;
}

export async function refreshSession() {
  const current = getSession();
  if (!current?.token) return null;
  const { data: user } = await apiClient(API_V1_ROUTES.AUTH.ME);
  const next = { ...current, user };
  persistSession(next);
  return next;
}

// Password recovery is out of MVP scope on the server, so this only simulates the request.
export async function requestPasswordReset(email) {
  return { email, expiresInMinutes: 15 };
}

export function getSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function logout() {
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AUTH_SESSION_EVENT, { detail: { session: null } }));
    }
  } catch {
    // ignore
  }
}
