import { loadConfig } from './config.ts';
import { createIotServer } from './http.ts';
import { cacheRoutes, createOsrmClient } from './osrm.client.ts';
import { createHttpPublisher } from './publisher.ts';
import { createServerClockSync } from './server-clock.ts';
import { VehicleSimulator } from './simulator.ts';

const config = loadConfig();
// Business clock mirrored from the backend; SPEED_FACTOR is only the fallback when it is unreachable.
const serverClock = createServerClockSync({
  serverUrl: config.serverUrl,
  fallbackSpeed: config.speedFactor,
  syncMs: config.clockSyncMs,
});
await serverClock.sync(); // if the backend is still booting, the periodic sync below keeps retrying
serverClock.start();

const simulator = new VehicleSimulator({
  fetchRoute: cacheRoutes(createOsrmClient({ baseUrl: config.osrmUrl, minGapMs: config.osrmMinGapMs })),
  publish: createHttpPublisher({ url: `${config.fakeAzureUrl}/events` }),
  // `now` is already simulated time, so no extra speedFactor is applied.
  now: () => serverClock.clock.nowMs(),
  speedFactor: 1,
});
simulator.startTicker(config.tickMs);

const server = createIotServer(simulator);
server.listen(config.port, () => {
  console.log(`[iot] simulator on http://localhost:${config.port}, sending to ${config.fakeAzureUrl}/events`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    simulator.stopTicker();
    serverClock.stop();
    server.close(() => process.exit(0));
  });
}
