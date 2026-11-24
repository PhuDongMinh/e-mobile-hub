import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectSeedAccounts } from '../src/accounts.ts';
import { isRecord } from '../src/config.ts';

async function main(): Promise<void> {
  // Dynamic import keeps the preparation-only seed dependency outside the tool's TS project.
  // users.ts imports Prisma as a type only; runtime enums come from shared.
  const seed: unknown = await import(new URL('../../../server/prisma/data/users.ts', import.meta.url).href);
  if (!isRecord(seed)) throw new Error('Cannot read static USERS seed.');
  const manifest = selectSeedAccounts(seed.USERS);
  const output = fileURLToPath(new URL('../.local/accounts.json', import.meta.url));
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ event: 'accounts.prepared', accounts: manifest.accounts.length, output }));
}

main().catch(() => {
  console.error('Cannot export simulation accounts. Check the static USERS seed and workspace dependencies.');
  process.exitCode = 1;
});
