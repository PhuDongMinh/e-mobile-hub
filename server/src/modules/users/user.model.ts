import { Role, UserStatus } from '@e-mobile-hub/shared/domain/enum';

export interface User {
  id: string;
  email: string; // Encouraged to add VNU student email recognition
  phoneNumber?: string | null;
  passwordHash: string;
  fullName: string;
  studentId?: string | null; // Student ID if the role is STUDENT
  role: Role; // default: 'STUDENT'
  managedHubId?: string | null; // Has value only if role = HUB_OPERATOR; otherwise NULL
  status: UserStatus; // default: 'ACTIVE'
  createdAt: Date;
  updatedAt: Date;
}
