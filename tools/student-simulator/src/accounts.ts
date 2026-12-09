import { isRecord } from './config.ts';

export interface Account { id: string; email: string }
export interface AccountManifest { version: 1; accounts: Account[] }

function account(value: unknown): Account {
  // 0001–9999 use four digits; account 10000 is the first five-digit ID.
  if (!isRecord(value) || typeof value.id !== 'string' || !/^user-sim-student-\d{4,5}$/.test(value.id) ||
    typeof value.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)) {
    throw new Error('Invalid simulation account ID or email.');
  }
  return { id: value.id, email: value.email };
}

function unique(accounts: Account[]): Account[] {
  if (!accounts.length) throw new Error('Simulation account pool is empty.');
  for (const key of ['id', 'email'] as const) {
    if (new Set(accounts.map((row) => row[key].toLowerCase())).size !== accounts.length) {
      throw new Error('Duplicate account ' + key + '.');
    }
  }
  return accounts;
}

/** Pure validation also used by the preparation-only exporter; no Node I/O in runtime. */
export function parseManifest(value: unknown): Account[] {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.accounts) ||
    Object.keys(value).some((key) => !['version', 'accounts'].includes(key))) {
    throw new Error('Invalid account manifest: expected version 1 and accounts array.');
  }
  return unique(value.accounts.map((row: unknown) => {
    if (!isRecord(row) || Object.keys(row).some((key) => !['id', 'email'].includes(key))) {
      throw new Error('Manifest accounts must contain only id and email.');
    }
    return account(row);
  }));
}

export function selectSeedAccounts(users: unknown): AccountManifest {
  if (!Array.isArray(users)) throw new Error('USERS must be an array of static records.');
  const accounts = users.filter((row: unknown) => isRecord(row) &&
    typeof row.id === 'string' && row.id.startsWith('user-sim-student-')).map((row: unknown) => {
    if (!isRecord(row) || row.role !== 'STUDENT' || row.status !== 'ACTIVE' || row.blockedUntil != null) {
      throw new Error('Seed simulation accounts must be active, unblocked students.');
    }
    return account(row);
  });
  // Numeric order, so user-sim-student-10000 comes last instead of between 1000 and 1001; account offsets stay stable.
  const number = (row: Account) => Number(row.id.slice('user-sim-student-'.length));
  return { version: 1, accounts: unique(accounts).sort((a, b) => number(a) - number(b)) };
}
