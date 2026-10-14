import React, { createContext, useState, useEffect, useCallback, PropsWithChildren } from 'react';
import { authApi, AuthUser, LoginCredentials, RegisterStudentData, AuthLoginResponseData } from './authApi';
import { tokenStorage } from '../../services/tokenStorage.js';
import { Role } from '@e-mobile-hub/shared/domain/enum';

export interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (credentials: LoginCredentials) => Promise<AuthLoginResponseData>;
  register: (data: RegisterStudentData) => Promise<AuthUser>;
  loginAsDemo: (role: Role | string) => Promise<AuthLoginResponseData>;
  logout: () => void;
  restoreSession: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: PropsWithChildren): React.ReactElement {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(() => tokenStorage.getToken());
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const restoreSession = useCallback(async () => {
    const existingToken = tokenStorage.getToken();
    if (!existingToken) {
      setUser(null);
      setToken(null);
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
      const currentUser = await authApi.getCurrentUser();
      setUser(currentUser);
      setToken(existingToken);
    } catch (error) {
      console.warn('[AuthProvider] Session expired or invalid token:', error);
      tokenStorage.removeToken();
      setUser(null);
      setToken(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  const login = useCallback(async (credentials: LoginCredentials): Promise<AuthLoginResponseData> => {
    const result = await authApi.login(credentials);
    tokenStorage.setToken(result.token);
    setToken(result.token);
    setUser(result.user);
    return result;
  }, []);

  const loginAsDemo = useCallback(async (role: Role | string): Promise<AuthLoginResponseData> => {
    const result = await authApi.demoLogin(role);
    tokenStorage.setToken(result.token);
    setToken(result.token);
    setUser(result.user);
    return result;
  }, []);

  const register = useCallback(async (data: RegisterStudentData): Promise<AuthUser> => {
    return await authApi.registerStudent(data);
  }, []);

  const logout = useCallback(() => {
    tokenStorage.removeToken();
    setToken(null);
    setUser(null);
  }, []);

  const contextValue: AuthContextValue = {
    user,
    token,
    isLoading,
    isAuthenticated: Boolean(user && token),
    login,
    register,
    loginAsDemo,
    logout,
    restoreSession,
  };

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
}

export default AuthProvider;
