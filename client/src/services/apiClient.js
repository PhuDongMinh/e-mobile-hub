export const SESSION_STORAGE_KEY = 'emh.session';
export const SYSTEM_ERROR_EVENT = 'emh:system-error';

// The session lives in sessionStorage so each tab keeps its own signed-in account
// (e.g. SO in one tab, student in another). localStorage is shared by every tab and
// made a login in one tab overwrite the others.
// Drop any session left in localStorage by older builds so it is not mistaken for live state.
try {
  localStorage.removeItem(SESSION_STORAGE_KEY);
} catch {
  // storage blocked: nothing to clean
}

export class ApiError extends Error {
  constructor(message, { status, code, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredToken() {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.token === 'string' && parsed.token.trim() ? parsed.token.trim() : null;
  } catch {
    return null;
  }
}

function reportSystemError(kind) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(SYSTEM_ERROR_EVENT, { detail: { kind } }));
}

// ADDED: In-flight GET request deduplication to avoid duplicate concurrent traffic to Backend
const inFlightGets = new Map();

async function executeRequest(endpoint, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers ?? {}),
  };

  let response;
  try {
    const baseUrl = import.meta.env?.VITE_API_BASE_URL || 'http://localhost:4000';
    response = await fetch(`${baseUrl}${endpoint}`, {
      ...options,
      headers,
    });
  } catch (error) {
    if (error.name !== 'AbortError') reportSystemError('connection');
    throw error;
  }

  if (!response.ok) {
    const sentAuth = Boolean(headers.Authorization);
    if (response.status === 401 && sentAuth) reportSystemError('session');
    else if (response.status >= 500) reportSystemError('server');

    const errorText = await response.text();
    let parsedError;
    try {
      parsedError = JSON.parse(errorText);
    } catch {
      parsedError = null;
    }

    throw new ApiError(parsedError?.message || errorText || 'Request failed', {
      status: response.status,
      code: parsedError?.code,
      details: parsedError?.details,
    });
  }

  if (response.status === 204) return null;
  return response.json();
}

export async function apiClient(endpoint, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  if (method === 'GET' && !options.signal) {
    const token = getStoredToken() || 'anon';
    const key = `${endpoint}::${token}`;
    const existing = inFlightGets.get(key);
    if (existing) return existing;

    const promise = executeRequest(endpoint, options).finally(() => {
      inFlightGets.delete(key);
    });
    inFlightGets.set(key, promise);
    return promise;
  }

  return executeRequest(endpoint, options);
}

export default apiClient;
