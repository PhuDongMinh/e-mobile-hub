import { randomUUID } from "node:crypto";
import { loadConfig } from "./config.js";
import { createSimulationService } from "./application/simulation.service.js";
import { createPublisher } from "./infrastructure/publisher.js";
import { createEventMapper } from "./infrastructure/mappers/event.mapper.js";
import { createEventHubClient } from "./infrastructure/eventhub.client.js";
import { createTelemetryClient } from "./infrastructure/telemetry.client.js";
import { toBackendState } from "./infrastructure/mappers/state.mapper.js";
import { startHttpServer } from "./presentation/http.js";
import { startTickJob } from "./presentation/tick.job.js";

const config = loadConfig();
const runId = `live-${randomUUID()}`;

const eventHub = config.eventHub.connectionString
  ? createEventHubClient({ connectionString: config.eventHub.connectionString, eventHubName: config.eventHub.name })
  : null;
const fakeAzure = config.fakeAzure.url ? createTelemetryClient(config.fakeAzure) : null;

const simulation = createSimulationService({
  worldOptions: config.world,
  minutesPerTick: config.minutesPerTick,
  publish: createPublisher({
    toEvents: createEventMapper({ runId, minutesPerTick: config.minutesPerTick }),
    eventHub,
    fakeAzure,
    partitionKey: runId,
    printTable: config.printTable,
    cooldownMs: config.azureCooldownSeconds * 1000,
  }),
});

const server = startHttpServer({
  port: config.port,
  getState: () => toBackendState(simulation.getWorld(), { createdAt: simulation.getStartedAt(), updatedAt: new Date() }),
});
const stopTicks = startTickJob({ simulation, intervalSeconds: config.tickSeconds });

const world = simulation.getWorld();
const sinks = [eventHub && "Azure Event Hub", fakeAzure && (eventHub ? "fake-azure (dự phòng)" : "fake-azure")].filter(Boolean);
console.log(
  `Simulator ${runId}: ${world.hubs.length} hub, ${world.vehicles.length} xe, ${world.parkingSpaces.length} ô đỗ, ` +
    `${world.chargingPoints.length} trụ sạc, ${world.connectors.length} connector; ` +
    `mỗi ${config.tickSeconds}s một tick (${config.minutesPerTick} phút giả lập), seed ${config.world.seed}; ` +
    `gửi tới: ${sinks.length ? sinks.join(" + ") : "chỉ in ra màn hình"}`,
);

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal}: đang dừng simulator...`);
  stopTicks();
  server.close();
  await eventHub?.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
