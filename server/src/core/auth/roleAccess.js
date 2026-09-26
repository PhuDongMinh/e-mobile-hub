import { ROLES, ROLE_LIST } from '@e-mobile-hub/shared/constants';

export function requireRole(allowedRoles = ROLE_LIST) {
  return (req, res, next) => {
    const userRole = req.user?.role;

    if (!userRole || !allowedRoles.includes(userRole)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: insufficient role access',
      });
    }

    return next();
  };
}

export function requireHubAccess(allowedHubIds = []) {
  return (req, res, next) => {
    const user = req.user;
    const userHubId = user?.hubId;

    if (!user || !userHubId) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: missing hub access',
      });
    }

    if (allowedHubIds.length > 0 && !allowedHubIds.includes(userHubId)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: hub access denied',
      });
    }

    return next();
  };
}

export { ROLES };
