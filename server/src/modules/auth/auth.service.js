import { ROLES } from '@e-mobile-hub/shared/constants';
import state from '../../state/memory/state.js';

export function loginDemoUserService(role) {
  const validRoles = [
    ROLES.STUDENT,
    ROLES.SYSTEM_OPERATOR,
    ROLES.HUB_OPERATOR,
    ROLES.MAINTENANCE,
  ];

  if (!role || !validRoles.includes(role)) {
    return null;
  }

  return state.users.find((user) => user.role === role) ?? null;
}

export default loginDemoUserService;
