import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../features/auth/useAuth.js';

const ROLE_DEFAULT_REDIRECT: Record<string, string> = {
  STUDENT: '/student/search',
  SYSTEM_OPERATOR: '/system/network',
  HUB_OPERATOR: '/hub/hub/hub-1',
  MAINTENANCE_STAFF: '/maintenance/tasks',
};

export interface ProtectedRouteProps {
  allowedRoles?: string[];
  children?: React.ReactNode;
}

export function ProtectedRoute({
  allowedRoles,
  children,
}: ProtectedRouteProps): React.ReactElement {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-(--color-map-background,#E7EAE4) p-4">
        <div className="w-10 h-10 border-4 border-(--color-primary-deep,#057A0E) border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-(--color-ink-muted,#5B635C) text-sm font-['Inter']">
          Verifying authentication session...
        </p>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (allowedRoles && allowedRoles.length > 0) {
    const userRoleUpper = user.role.toUpperCase();
    const hasRole = allowedRoles.some((role) => role.toUpperCase() === userRoleUpper);

    if (!hasRole) {
      const fallbackPath = ROLE_DEFAULT_REDIRECT[userRoleUpper] || '/login';
      return <Navigate to={fallbackPath} replace />;
    }
  }

  return children ? <>{children}</> : <Outlet />;
}

export default ProtectedRoute;
