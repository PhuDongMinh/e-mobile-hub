import { useContext } from 'react';
import { AuthContext, AuthContextValue } from './AuthContext.js';

/**
 * Custom Hook to access authentication context.
 * Throws a descriptive error if accessed outside of AuthProvider.
 */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export default useAuth;