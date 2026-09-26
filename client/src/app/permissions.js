import { ROLES } from '@e-mobile-hub/shared/constants';

export const rolePermissions = {
  [ROLES.STUDENT]: ['student'],
  [ROLES.SYSTEM_OPERATOR]: ['system_operator'],
  [ROLES.HUB_OPERATOR]: ['hub_operator'],
  [ROLES.MAINTENANCE]: ['maintenance'],
};

export function hasAccess(userRole, requiredRole) {
  if (!userRole) return false;
  return userRole === requiredRole;
}

export default rolePermissions;
