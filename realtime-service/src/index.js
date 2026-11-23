// @ts-check
import { loadConfig } from "./config.js";
import { createDb } from "./db.js";
import { createHttpServer } from "./http.js";
import { createOsrmClient } from "./osrm.js";
import { createTripManager } from "./trips.js";

const config = loadConfig();
if (!config.databaseUrl) {
  console.error("DATABASE_URL is required (copy .env.example to .env)");
  process.exit(1);
}

const db = createDb(config.databaseUrl);
const fetchRoute = createOsrmClient({ baseUrl: config.osrmUrl, minGapMs: config.osrmMinGapMs });
const trips = createTripManager({ fetchRoute, db, speedFactor: config.speedFactor });

let ticking = false;
const timer = setInterval(async () => {
  if (ticking) return;
  ticking = true;
  try {
    const { finished } = await trips.tick();
    for (const id of finished) console.log(`trip ${id} arrived`);
  } catch (err) {
    console.error(`tick failed: ${err instanceof Error ? err.message : err}`);
  } finally {
    ticking = false;
  }
}, config.tickMs);

const server = createHttpServer(trips);
server.listen(config.port, () => {
  console.log(`realtime-service on :${config.port} (tick ${config.tickMs}ms, speed x${config.speedFactor})`);
});

const shutdown = () => {
  clearInterval(timer);
  server.close();
  db.close().finally(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
