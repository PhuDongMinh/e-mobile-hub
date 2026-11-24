import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { createForwarder } from '../src/forwarder.ts';
import { createFakeAzureServer } from '../src/server.ts';

interface Call {
  url: string;
  key: string | null;
  events: unknown[];
}

function backend(statuses: number[] = []) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({
      url,
      key: new Headers(init.headers).get('x-ingest-key'),
      events: (JSON.parse(String(init.body)) as { events: unknown[] }).events,
    });
    return new Response('{}', { status: statuses.shift() ?? 200 });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const noSleep = async () => {};

test('forwards batches unchanged, in order, with the ingest key', async () => {
  const { calls, fetchImpl } = backend();
  const fwd = createForwarder({ targetUrl: 'http://backend/ingest', ingestKey: 'k', fetchImpl, sleep: noSleep });
  fwd.enqueue([{ type: 'a' }]);
  fwd.enqueue([{ type: 'b' }, { type: 'c' }]);
  await fwd.drain();

  assert.deepEqual(calls.map((c) => c.events), [[{ type: 'a' }], [{ type: 'b' }, { type: 'c' }]]);
  assert.ok(calls.every((c) => c.url === 'http://backend/ingest' && c.key === 'k'));
  assert.deepEqual(fwd.stats(), { received: 3, forwarded: 3, dropped: 0, queued: 0 });
});

test('retries a failing backend, then drops the batch after the last attempt', async () => {
  const { calls, fetchImpl } = backend([500, 200, 500, 500, 500]);
  const fwd = createForwarder({ targetUrl: 'http://b', ingestKey: 'k', retries: 2, fetchImpl, sleep: noSleep });
  fwd.enqueue([1]);
  fwd.enqueue([2, 3]);
  await fwd.drain();

  assert.equal(calls.length, 5);
  assert.deepEqual(fwd.stats(), { received: 3, forwarded: 1, dropped: 2, queued: 0 });
});

test('POST /events accepts { events } and rejects other bodies', async () => {
  const { calls, fetchImpl } = backend();
  const fwd = createForwarder({ targetUrl: 'http://b', ingestKey: 'k', fetchImpl, sleep: noSleep });
  const server = createFakeAzureServer(fwd).listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  try {
    const post = (body: string) => fetch(`${base}/events`, { method: 'POST', body });
    const ok = await post(JSON.stringify({ events: [{ type: 'x' }] }));
    assert.equal(ok.status, 202);
    assert.deepEqual(await ok.json(), { accepted: 1 });
    assert.equal((await post('{"nope":1}')).status, 400);
    assert.equal((await post('not json')).status, 400);

    await fwd.drain();
    assert.deepEqual(calls[0]!.events, [{ type: 'x' }]);
    const health = (await (await fetch(`${base}/health`)).json()) as { forwarded: number };
    assert.equal(health.forwarded, 1);
  } finally {
    server.close();
  }
});
