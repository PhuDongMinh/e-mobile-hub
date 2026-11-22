import { Role } from '@e-mobile-hub/shared/domain/enum';

export const rolePermissions = {
  [Role.STUDENT]: ['student'],
  [Role.SYSTEM_OPERATOR]: ['system_operator'],
  [Role.HUB_OPERATOR]: ['hub_operator'],
  [Role.MAINTENANCE_STAFF]: ['maintenance'],
};

export function hasAccess(userRole, requiredRole) {
  if (!userRole) return false;
  return userRole === requiredRole;
}

export default rolePermissions;
