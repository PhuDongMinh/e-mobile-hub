import { loadConfig } from './config.ts';
import { createIotServer } from './http.ts';
import { createOsrmClient } from './osrm.client.ts';
import { createHttpPublisher } from './publisher.ts';
import { VehicleSimulator } from './simulator.ts';

const config = loadConfig();
const simulator = new VehicleSimulator({
  fetchRoute: createOsrmClient({ baseUrl: config.osrmUrl, minGapMs: config.osrmMinGapMs }),
  publish: createHttpPublisher({ url: `${config.fakeAzureUrl}/events` }),
  speedFactor: config.speedFactor,
});
simulator.startTicker(config.tickMs);

const server = createIotServer(simulator);
server.listen(config.port, () => {
  console.log(`[iot] simulator on http://localhost:${config.port}, sending to ${config.fakeAzureUrl}/events`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    simulator.stopTicker();
    server.close(() => process.exit(0));
  });
}
