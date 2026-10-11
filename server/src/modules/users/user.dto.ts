import { Role } from '@e-mobile-hub/shared/domain/enum';

export interface CreateStaffRequestDto {
  email: string;
  password: string;
  fullName: string;
  role: Role.HUB_OPERATOR | Role.MAINTENANCE_STAFF;
  managedHubId?: string | null;
  phoneNumber?: string | null;
}
