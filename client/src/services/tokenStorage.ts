/**
 * Token Storage Service
 * Encapsulates persistent storage operations for authentication JWT token.
 * Uses localStorage with resilient fallbacks and error handling.
 */

const TOKEN_KEY = 'emh_auth_token';

export const tokenStorage = {
  /**
   * Retrieves the current auth token from storage.
   * Returns null if not found or if storage access fails.
   */
  getToken(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch (error) {
      console.warn('[TokenStorage] Failed to read token from localStorage:', error);
      return null;
    }
  },

  /**
   * Persists the given JWT token into storage.
   */
  setToken(token: string): void {
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch (error) {
      console.error('[TokenStorage] Failed to write token to localStorage:', error);
    }
  },

  /**
   * Removes the token from storage (upon logout or session expiration).
   */
  removeToken(): void {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch (error) {
      console.warn('[TokenStorage] Failed to remove token from localStorage:', error);
    }
  },

  /**
   * Fast check if token exists without reading entire payload.
   */
  hasToken(): boolean {
    return Boolean(this.getToken());
  },
};

export default tokenStorage;
