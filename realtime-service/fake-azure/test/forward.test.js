// forward.js đọc PROCESSOR_URL / PROCESSOR_TOKEN lúc import, nên mỗi test import
// 1 bản module riêng (thêm ?query) sau khi đặt env. Processor giả là 1 HTTP server local.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

let server;
let baseUrl;
let received; // [{ url, headers, body }]
let replyStatus;

before(async () => {
  server = createServer((req, res) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      received.push({ url: req.url, headers: req.headers, body: JSON.parse(data) });
      res.writeHead(replyStatus).end();
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

beforeEach(() => {
  received = [];
  replyStatus = 200;
});

let n = 0;
async function load({ url, token }) {
  process.env.PROCESSOR_URL = url ?? "";
  process.env.PROCESSOR_TOKEN = token ?? "";
  return import(`../src/forward.js?i=${n++}`);
}
const msgs = (count, from = 0) => Array.from({ length: count }, (_, i) => ({ kind: "state", resourceId: `r${from + i}` }));

describe("forward + flush", () => {
  test("gửi batch tới /internal/v1/telemetry kèm X-Internal-Token", async () => {
    const f = await load({ url: baseUrl, token: "secret" });
    await f.forward(msgs(3));
    await f.flush();

    assert.equal(received.length, 1);
    assert.equal(received[0].url, "/internal/v1/telemetry");
    assert.equal(received[0].headers["x-internal-token"], "secret");
    assert.equal(received[0].headers["content-type"], "application/json");
    assert.deepEqual(received[0].body, { messages: msgs(3) });
    assert.equal(f.outboxSize(), 0);
  });

  test("không có token thì không gửi header", async () => {
    const f = await load({ url: baseUrl });
    await f.forward(msgs(1));
    await f.flush();
    assert.equal(received[0].headers["x-internal-token"], undefined);
  });

  test("mỗi lần flush gửi tối đa 100 message, theo đúng thứ tự", async () => {
    const f = await load({ url: baseUrl });
    await f.forward(msgs(250));

    await f.flush();
    assert.equal(received[0].body.messages.length, 100);
    assert.equal(f.outboxSize(), 150);

    await f.flush();
    await f.flush();
    assert.deepEqual(received.map((r) => r.body.messages.length), [100, 100, 50]);
    assert.deepEqual(received.flatMap((r) => r.body.messages), msgs(250));
  });

  test("outbox rỗng thì không gọi processor", async () => {
    const f = await load({ url: baseUrl });
    await f.flush();
    assert.equal(received.length, 0);
  });

  test("outbox vượt 10000 thì bỏ message cũ nhất", async (t) => {
    t.mock.method(console, "warn", () => {});
    const f = await load({ url: baseUrl });
    await f.forward(msgs(9990));
    await f.forward(msgs(20, 9990));
    assert.equal(f.outboxSize(), 10000);

    await f.flush();
    assert.equal(received[0].body.messages[0].resourceId, "r10"); // r0..r9 bị bỏ
  });

  test("processor lỗi thì flush không throw", async (t) => {
    t.mock.method(console, "error", () => {});
    replyStatus = 500;
    const f = await load({ url: baseUrl });
    await f.forward(msgs(2));
    await assert.doesNotReject(f.flush());
  });

  test("processor không chạy thì flush không throw", async (t) => {
    t.mock.method(console, "error", () => {});
    const f = await load({ url: "http://127.0.0.1:1" });
    await f.forward(msgs(2));
    await assert.doesNotReject(f.flush());
  });

  test("processor lỗi thì giữ lại batch, lần sau gửi lại đúng thứ tự", async (t) => {
    t.mock.method(console, "error", () => {});
    replyStatus = 500;
    const f = await load({ url: baseUrl });
    await f.forward(msgs(2));
    assert.equal(await f.flush(), false);
    assert.equal(f.outboxSize(), 2);

    await f.forward(msgs(1, 2)); // message mới đến trong lúc lỗi
    replyStatus = 200;
    assert.equal(await f.flush(), true);
    assert.deepEqual(received.at(-1).body.messages, msgs(3));
    assert.equal(f.outboxSize(), 0);
  });

  test("không có PROCESSOR_URL thì in ra màn hình và xả outbox", async (t) => {
    t.mock.method(console, "log", () => {});
    const table = t.mock.method(console, "table", () => {});
    const f = await load({});
    await f.forward(msgs(5));
    await f.flush();
    assert.equal(table.mock.callCount(), 1);
    assert.equal(f.outboxSize(), 0);
    assert.equal(received.length, 0);
  });
});
