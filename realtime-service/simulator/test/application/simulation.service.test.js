import { test } from "node:test";
import assert from "node:assert/strict";
import { createSimulationService } from "../../src/application/simulation.service.js";
import { createEventMapper } from "../../src/infrastructure/mappers/event.mapper.js";

const FIXED_NOW = () => new Date("2026-10-11T00:00:00.000Z");

function setup({ fail = () => false } = {}) {
  const sent = [];
  const toEvents = createEventMapper({ runId: "live-test", minutesPerTick: 5 });
  const sim = createSimulationService({
    worldOptions: { seed: 7 },
    minutesPerTick: 5,
    now: FIXED_NOW,
    publish: async (world, meta) => {
      if (fail()) throw new Error("fake-azure down");
      const messages = toEvents(world, { observedAt: meta.ts });
      sent.push(messages);
      return { messages, sink: "test" };
    },
  });
  return { sim, sent };
}

test("tick: tăng tickId, trả về events và nơi gửi của publish", async () => {
  const { sim, sent } = setup();

  const first = await sim.tick();
  const second = await sim.tick();

  assert.equal(first.tickId, 1);
  assert.equal(second.tickId, 2);
  assert.equal(second.sink, "test");
  assert.equal(second.messages, sent[1]);
  assert.equal(sent.length, 2);
  assert.ok(sent[1].every((e) => e.observedAt === "2026-10-11T00:00:00.000Z"));
});

test("cùng seed -> 2 lần chạy gửi ra cùng chuỗi message", async () => {
  const runOnce = async () => {
    const { sim, sent } = setup();
    for (let i = 0; i < 20; i++) await sim.tick();
    return sent;
  };
  assert.deepEqual(await runOnce(), await runOnce());
});

test("publish lỗi thì tick ném lỗi; tick sau vẫn chạy và gửi được", async () => {
  let failing = true;
  const { sim } = setup({ fail: () => failing });
  await assert.rejects(sim.tick(), /fake-azure down/);

  failing = false;
  const { tickId } = await sim.tick();
  assert.equal(tickId, 2);
});

test("whatIf không đụng world thật, cùng seed thì cùng kết quả", () => {
  const { sim } = setup();
  const before = structuredClone(sim.getWorld());
  const a = sim.whatIf({ hours: 2, seed: 3 });
  const b = sim.whatIf({ hours: 2, seed: 3 });
  assert.deepEqual(sim.getWorld(), before);
  assert.deepEqual(a, b);
  assert.equal(a.hourly.length, 2);
});
