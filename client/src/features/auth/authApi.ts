import { apiClient, ApiSuccessResponse } from '../../services/apiClient.js';
import { Role } from '@e-mobile-hub/shared/domain/enum';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role | string;
  studentId?: string | null;
  phoneNumber?: string | null;
  status?: string;
  managedHubId?: string | null;
}

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface RegisterStudentData {
  email: string;
  password: string;
  fullName: string;
  studentId: string;
  phoneNumber?: string;
}

export interface AuthLoginResponseData {
  token: string;
  user: AuthUser;
}

/**
 * Auth API Service
 * Handles HTTP operations against the /api/v1/auth endpoints.
 */
export const authApi = {
  /**
   * Authenticate user with email and password
   */
  async login(credentials: LoginCredentials): Promise<AuthLoginResponseData> {
    const response = await apiClient<ApiSuccessResponse<AuthLoginResponseData>>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
      skipAuth: true,
    });
    return response.data;
  },

  /**
   * Register a new student account
   */
  async registerStudent(data: RegisterStudentData): Promise<AuthUser> {
    const response = await apiClient<ApiSuccessResponse<AuthUser>>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
      skipAuth: true,
    });
    return response.data;
  },

  /**
   * Fetch current authenticated user's profile using the stored Bearer token
   */
  async getCurrentUser(): Promise<AuthUser> {
    const response = await apiClient<ApiSuccessResponse<AuthUser>>('/api/v1/auth/me', {
      method: 'GET',
    });
    return response.data;
  },

  /**
   * Fast demo login by specifying the role
   */
  async demoLogin(role: Role | string): Promise<AuthLoginResponseData> {
    const response = await apiClient<ApiSuccessResponse<AuthLoginResponseData>>('/api/v1/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ role }),
      skipAuth: true,
    });
    return response.data;
  },
};

export default authApi;
