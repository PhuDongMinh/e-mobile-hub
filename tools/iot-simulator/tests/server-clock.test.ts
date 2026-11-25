import assert from 'node:assert/strict';
import test from 'node:test';
import { createServerClockSync } from '../src/server-clock.ts';

const reply = (body: unknown, ok = true) =>
  (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

test('syncs speed and time from the server clock', async () => {
  const s = createServerClockSync({
    serverUrl: 'http://x/',
    fetchImpl: reply({ data: { speed: 8, nowMs: 2_000_000_000_000 } }),
  });
  assert.equal(await s.sync(), true);
  assert.equal(s.clock.getSpeed(), 8);
  assert.ok(Math.abs(s.clock.nowMs() - 2_000_000_000_000) < 1000);
});

test('keeps the fallback speed when the server is unreachable or replies badly', async () => {
  const down = createServerClockSync({
    serverUrl: 'http://x',
    fallbackSpeed: 4,
    fetchImpl: (async () => {
      throw new Error('down');
    }) as unknown as typeof fetch,
  });
  assert.equal(await down.sync(), false);
  assert.equal(down.clock.getSpeed(), 4);

  const bad = createServerClockSync({ serverUrl: 'http://x', fetchImpl: reply({}, false) });
  assert.equal(await bad.sync(), false);
  assert.equal(bad.clock.getSpeed(), 1);
});
