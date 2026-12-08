import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parseConfig } from '../src/config.ts';
import { parseManifest, selectSeedAccounts } from '../src/accounts.ts';

const defaults: unknown = JSON.parse(await readFile(new URL('../config/default.json', import.meta.url), 'utf8'));
const account = { id: 'user-sim-student-0001', email: 'sim.student0001@hcmut.edu.vn' };

test('app config validates before requests and accepts only explicit k6 simulator settings', () => {
  const config = parseConfig(defaults, { SIM_STUDENTS: '2', SIM_MAX_DURATION: '1m', SIM_ACCOUNT_OFFSET: '5' });
  assert.equal(config.students, 2);
  assert.equal(config.maxDuration, '1m');
  assert.equal(config.accountOffset, 5);
  for (const env of [
    { SIM_STUDENTS: '2.5' }, { SIM_STUDENTS: '10001' }, { SIM_STUDENTS: '' },
    { SIM_MAX_DURATION: '25h' }, { SIM_REQUEST_TIMEOUT: '121s' }, { SIM_GRACEFUL_STOP: '-1s' },
    { SIM_READ_RETRIES: '3' }, { SIM_MAX_PAGES: '0' }, { SIM_ACCOUNTS: '' },
    { SIM_MAX_RPS: '5' }, { SIM_BASE_URL: 'http://user:secret@localhost:4000' },
  ]) assert.throws(() => parseConfig(defaults, env));
  assert.equal(parseConfig(defaults, { SIM_GRACEFUL_STOP: '0s' }).gracefulStop, '0s');
  assert.throws(() => parseConfig({ ...config, maxInFlightRequests: 2 }, {}), /legacy Node/);
});

test('manifest rejects duplicate identities and credential fields; exporter only selects eligible seed users', () => {
  const seed = { ...account, role: 'STUDENT', status: 'ACTIVE', blockedUntil: null, passwordHash: 'private' };
  const source = [seed, { id: 'demo-account', role: 'SYSTEM_OPERATOR' }];
  const before = structuredClone(source);
  const manifest = selectSeedAccounts(source);
  assert.deepEqual(source, before);
  assert.deepEqual(manifest, { version: 1, accounts: [account] });
  assert.deepEqual(parseManifest(manifest), [account]);
  assert.throws(() => selectSeedAccounts([{ ...seed, blockedUntil: '2027-01-01' }]), /unblocked/);
  assert.throws(() => parseManifest({ version: 1, accounts: [account, account] }), /Duplicate/);
  assert.throws(() => parseManifest({ version: 1, accounts: [account, { ...account, id: 'user-sim-student-0002' }] }), /Duplicate/);
  assert.throws(() => parseManifest({ version: 1, accounts: [{ ...account, token: 'private' }] }), /only id and email/);
  assert.throws(() => parseManifest({ version: 1, accounts: [], password: 'private' }), /Invalid/);
  assert.throws(() => parseManifest({ version: 1, accounts: [] }), /empty/);
});

test('pool of 10,000: five-digit account 10000 is valid, sorted last, and within config limits', () => {
  const seed = [10000, 1001, 1000, 2].map((n) => ({
    id: 'user-sim-student-' + String(n).padStart(4, '0'), email: 'sim.student' + String(n).padStart(4, '0') + '@hcmut.edu.vn',
    role: 'STUDENT', status: 'ACTIVE', blockedUntil: null,
  }));
  assert.deepEqual(selectSeedAccounts(seed).accounts.map((row) => row.id),
    ['user-sim-student-0002', 'user-sim-student-1000', 'user-sim-student-1001', 'user-sim-student-10000']);
  assert.throws(() => parseManifest({ version: 1, accounts: [{ id: 'user-sim-student-100000', email: 'a@b.cd' }] }));
  assert.equal(parseConfig(defaults, { SIM_STUDENTS: '10000', SIM_ACCOUNT_OFFSET: '0' }).students, 10000);
  assert.throws(() => parseConfig(defaults, { SIM_STUDENTS: '10001' }));
  assert.throws(() => parseConfig(defaults, { SIM_ACCOUNT_OFFSET: '10000' }));
});
