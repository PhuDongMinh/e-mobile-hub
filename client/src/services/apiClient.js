export class ApiError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function apiClient(endpoint, options = {}) {
  const response = await fetch(`${import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000'}${endpoint}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
    ...options,
  });

  if (!response.ok) {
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
