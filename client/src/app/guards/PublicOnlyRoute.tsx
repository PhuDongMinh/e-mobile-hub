import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../features/auth/useAuth.js';

const ROLE_DEFAULT_REDIRECT: Record<string, string> = {
  STUDENT: '/student/search',
  SYSTEM_OPERATOR: '/system/network',
  HUB_OPERATOR: '/hub/hub/hub-1',
  MAINTENANCE_STAFF: '/maintenance/tasks',
};

export interface PublicOnlyRouteProps {
  children?: React.ReactNode;
}

export function PublicOnlyRoute({ children }: PublicOnlyRouteProps): React.ReactElement {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-(--color-map-background,#E7EAE4) p-4">
        <div className="w-10 h-10 border-4 border-(--color-primary-deep,#057A0E) border-t-transparent rounded-full animate-spin mb-3" />
      </div>
    );
  }

  if (isAuthenticated && user) {
    const userRoleUpper = user.role.toUpperCase();
    const fromPath = (location.state as { from?: { pathname: string } } | null)?.from?.pathname;
    const destination = fromPath || ROLE_DEFAULT_REDIRECT[userRoleUpper] || '/student/search';
    return <Navigate to={destination} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}

export default PublicOnlyRoute;
