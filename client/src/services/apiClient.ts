import { tokenStorage } from './tokenStorage.js';

export interface ApiClientOptions extends RequestInit {
  skipAuth?: boolean;
}

export interface ApiSuccessResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, status: number, code: string = 'UNKNOWN_ERROR', details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

/**
 * Standardized HTTP API Client
 * - Prepends base URL
 * - Automatically injects JWT Bearer token
 * - Parses error payloads into structured ApiError instances
 */
export async function apiClient<T = unknown>(
  endpoint: string,
  options: ApiClientOptions = {}
): Promise<T> {
  const { skipAuth = false, headers = {}, ...customOptions } = options;
  const baseUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';
  const url = `${baseUrl}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const requestHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(headers as Record<string, string>),
  };

  if (!skipAuth) {
    const token = tokenStorage.getToken();
    if (token && !requestHeaders['Authorization']) {
      requestHeaders['Authorization'] = `Bearer ${token}`;
    }
  }

  let response: Response;
  try {
    response = await fetch(url, {
      headers: requestHeaders,
      ...customOptions,
    });
  } catch (networkError: unknown) {
    const message = networkError instanceof Error ? networkError.message : 'Network connection failed';
    throw new ApiError(message, 0, 'NETWORK_ERROR', networkError);
  }

  if (!response.ok) {
    let errorPayload: any = null;
    try {
      errorPayload = await response.json();
    } catch {
      // If response is not JSON
      const rawText = await response.text().catch(() => '');
      errorPayload = { message: rawText || response.statusText };
    }

    const code = errorPayload?.code || (response.status === 401 ? 'UNAUTHORIZED' : 'HTTP_ERROR');
    const message = errorPayload?.message || `Request failed with status ${response.status}`;

    throw new ApiError(message, response.status, code, errorPayload);
  }

  if (response.status === 204) {
    return null as unknown as T;
  }

  return response.json();
}

export default apiClient;
