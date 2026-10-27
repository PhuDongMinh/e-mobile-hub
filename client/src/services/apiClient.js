export class ApiError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

// The student layout shows 34 — System Dialog for these (connection lost / server error / session expired).
export const SYSTEM_ERROR_EVENT = 'emh:system-error';

function reportSystemError(kind) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(SYSTEM_ERROR_EVENT, { detail: { kind } }));
}

export async function apiClient(endpoint, options = {}) {
  let response;
  try {
    response = await fetch(`${import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000'}${endpoint}`, {
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
      ...options,
    });
  } catch (error) {
    if (error.name !== 'AbortError') reportSystemError('connection');
    throw error;
  }

  if (!response.ok) {
    if (response.status === 401) reportSystemError('session');
    else if (response.status >= 500) reportSystemError('server');
    const errorText = await response.text();
    let code;
    try {
      code = JSON.parse(errorText).code;
    } catch {
      code = undefined;
    }
    throw new ApiError(errorText || 'Request failed', { status: response.status, code });
  }

  return response.json();
}

export default apiClient;
