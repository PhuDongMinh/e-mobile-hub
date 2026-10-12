import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublisher } from "../../src/infrastructure/publisher.js";

const EVENTS = [{ eventId: "e1" }, { eventId: "e2" }, { eventId: "e3" }];
const META = { ts: "2026-10-11T00:00:00.000Z", tickId: 1 };

function setup({ azureFails = () => null, withAzure = true, withFake = true } = {}) {
  const clock = { now: 0 };
  const calls = { azure: [], fake: [], printed: 0 };
  const logs = { log: [], warn: [] };
  const eventHub = withAzure
    ? {
        async send(events, options) {
          calls.azure.push({ events, options });
          const failure = azureFails();
          if (failure) throw failure;
        },
      }
    : null;
  const fakeAzure = withFake ? async (events) => calls.fake.push(events) : null;
  const publish = createPublisher({
    toEvents: () => EVENTS,
    eventHub,
    fakeAzure,
    partitionKey: "live-run",
    cooldownMs: 60_000,
    now: () => clock.now,
    logger: { log: (m) => logs.log.push(m), warn: (m) => logs.warn.push(m) },
    printer: () => calls.printed++,
  });
  return { publish, calls, clock, logs };
}

const sendError = (sentCount = 0) => Object.assign(new Error("gửi Event Hub lỗi: timeout"), { sentCount });

test("Azure gửi được: dùng partitionKey = runId, không gọi fake-azure", async () => {
  const { publish, calls } = setup();
  const result = await publish({}, META);
  assert.deepEqual(result, { messages: EVENTS, sink: "azure" });
  assert.equal(calls.azure[0].options.partitionKey, "live-run");
  assert.equal(calls.fake.length, 0);
});

test("Azure lỗi: chuyển events sang fake-azure và log cảnh báo", async () => {
  const { publish, calls, logs } = setup({ azureFails: () => sendError() });
  const result = await publish({}, META);
  assert.equal(result.sink, "fake-azure");
  assert.deepEqual(calls.fake[0], EVENTS);
  assert.match(logs.warn[0], /timeout.*fake-azure trong 60s/);
});

test("Azure đã gửi được một phần: chỉ chuyển phần chưa gửi sang fake-azure", async () => {
  const { publish, calls } = setup({ azureFails: () => sendError(2) });
  await publish({}, META);
  assert.deepEqual(calls.fake[0], [{ eventId: "e3" }]);
});

test("trong cooldown thì bỏ qua Azure; hết cooldown thì thử lại và báo kết nối lại", async () => {
  let failing = true;
  const { publish, calls, clock, logs } = setup({ azureFails: () => (failing ? sendError() : null) });

  await publish({}, META);
  failing = false;
  clock.now = 59_999;
  assert.equal((await publish({}, META)).sink, "fake-azure");
  assert.equal(calls.azure.length, 1);

  clock.now = 60_000;
  assert.equal((await publish({}, META)).sink, "azure");
  assert.equal(calls.azure.length, 2);
  assert.match(logs.log[0], /kết nối lại/);
});

test("Azure lỗi mà không có fake-azure: ném lỗi để tick log và bỏ events", async () => {
  const { publish } = setup({ azureFails: () => sendError(), withFake: false });
  await assert.rejects(publish({}, META), /không có FAKE_AZURE_URL: bỏ 3 event/);
});

test("không có nơi gửi nào: chỉ in bảng", async () => {
  const { publish, calls } = setup({ withAzure: false, withFake: false });
  const result = await publish({}, META);
  assert.equal(result.sink, "console");
  assert.equal(calls.printed, 1);
});
