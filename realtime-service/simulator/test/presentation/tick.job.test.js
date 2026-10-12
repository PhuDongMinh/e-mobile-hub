import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { startTickJob } from "../../src/presentation/tick.job.js";

const silentLogger = () => {
  const logs = { log: [], error: [] };
  return { logs, log: (m) => logs.log.push(m), error: (m) => logs.error.push(m) };
};

test("tick lỗi thì log lỗi rồi vẫn chạy tick sau", async () => {
  let calls = 0;
  const simulation = {
    async tick() {
      calls++;
      if (calls === 1) throw new Error("fake-azure down");
      return { tickId: calls, messages: [1, 2, 3], sink: "azure" };
    },
  };
  const logger = silentLogger();
  const stop = startTickJob({ simulation, intervalSeconds: 0.01, logger });
  await sleep(60);
  stop();

  assert.ok(calls >= 2, `chỉ chạy ${calls} tick`);
  assert.match(logger.logs.error[0], /fake-azure down/);
  assert.match(logger.logs.log[0], /tick 2: đã gửi 3 event → azure/);
});

test("không chạy chồng: tick sau chỉ bắt đầu khi tick trước xong", async () => {
  let running = 0;
  let maxRunning = 0;
  const simulation = {
    async tick() {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await sleep(20);
      running--;
      return { tickId: 0, messages: [], sink: "console" };
    },
  };
  const stop = startTickJob({ simulation, intervalSeconds: 0.001, logger: silentLogger() });
  await sleep(100);
  stop();
  assert.equal(maxRunning, 1);
});
