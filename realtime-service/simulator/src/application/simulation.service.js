import { createRandom } from "../core/random.js";
import { generateWorld } from "../core/generate.js";
import { updateAll } from "../core/rules/index.js";
import { simulate } from "../core/what-if.js";

const SIMULATION_SEED_OFFSET = 0x9e3779b9;

/**
 * @param {{ worldOptions: object, minutesPerTick: number,
 *           publish: (world: import("../core/model/index.js").World, meta: { ts: string, tickId: number }) => Promise<{ messages: unknown[], sink: string }>,
 *           now?: () => Date }} deps
 */
export function createSimulationService({ worldOptions, minutesPerTick, publish, now = () => new Date() }) {
  const world = generateWorld(worldOptions);
  const random = createRandom((worldOptions.seed ?? 0) + SIMULATION_SEED_OFFSET);
  const startedAt = now();
  let tickId = 0;

  return {
    getWorld: () => world,
    getStartedAt: () => startedAt,

    async tick() {
      tickId++;
      updateAll(world, { random, minutesPerTick });
      const { messages, sink } = await publish(world, { ts: now().toISOString(), tickId });
      return { tickId, messages, sink };
    },

    whatIf({ hours, minutesPerTick: whatIfMinutes = minutesPerTick, seed }) {
      const whatIfRandom = seed == null ? Math.random : createRandom(seed);
      return simulate(world, { hours, minutesPerTick: whatIfMinutes, random: whatIfRandom });
    },
  };
}
