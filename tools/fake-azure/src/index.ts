import { createForwarder } from './forwarder.ts';
import { createFakeAzureServer } from './server.ts';

const port = Number(process.env.PORT) || 7080;
const targetUrl = process.env.BACKEND_INGEST_URL || 'http://localhost:4000/api/v1/tracking/ingest';
const ingestKey = process.env.TELEMETRY_INGEST_KEY || 'dev-ingest-key';

const forwarder = createForwarder({ targetUrl, ingestKey });
const server = createFakeAzureServer(forwarder);

server.listen(port, () => {
  console.log(`[fake-azure] listening on http://localhost:${port}/events, forwarding to ${targetUrl}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    forwarder.drain().finally(() => process.exit(0));
  });
}
