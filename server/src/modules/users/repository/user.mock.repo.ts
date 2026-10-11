import { IUserRepository } from './user.repo.js';
import { User } from '../user.model.js';
import state from '../../../state/memory/state.js';
import crypto from 'crypto';
import { Role } from '@e-mobile-hub/shared/domain/enum';

export class UserMockRepository implements IUserRepository {
  async findAll(): Promise<User[]> {
    return state.users;
  }

  async findById(id: string): Promise<User | null> {
    return state.users.find((u) => u.id === id) || null;
  }

  async findByEmail(email: string): Promise<User | null> {
    return state.users.find((u) => u.email === email) || null;
  }

  async findByRole(role: Role): Promise<User[]> {
    return state.users.filter((u) => u.role === role);
  }

  async create(data: Partial<User>): Promise<User> {
    const newUser: User = {
      id: data.id || crypto.randomUUID(),
      email: data.email!,
      phoneNumber: data.phoneNumber ?? null,
      passwordHash: data.passwordHash!,
      fullName: data.fullName!,
      studentId: data.studentId ?? null,
      role: data.role!,
      managedHubId: data.managedHubId ?? null,
      status: data.status!,
      createdAt: data.createdAt || new Date(),
      updatedAt: data.updatedAt || new Date(),
    };
    state.users.push(newUser);
    return newUser;
  }

  async update(id: string, data: Partial<User>): Promise<User | null> {
    const index = state.users.findIndex((u) => u.id === id);
    if (index === -1) return null;

    const existing = state.users[index];
    if (!existing) return null;

    state.users[index] = {
      ...existing,
      ...data,
      id: existing.id,
      updatedAt: new Date(),
    };
    return state.users[index];
  }

  async delete(id: string): Promise<boolean> {
    const index = state.users.findIndex((u) => u.id === id);
    if (index === -1) return false;

    state.users.splice(index, 1);
    return true;
  }
}

export const userMockRepository = new UserMockRepository();
