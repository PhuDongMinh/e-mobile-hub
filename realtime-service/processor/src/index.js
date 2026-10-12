// src/index.js
// Nhận output của ASA (Event Hub telemetry-out, hoặc fake-azure qua HTTP), cập nhật store,
// đẩy realtime qua SSE, phục vụ trang public/.
import express from "express";
import { fileURLToPath } from "node:url";
import { handleMessages, counters } from "./handler.js";
import { startEventHubSource } from "./eventhub.js";
import * as store from "./store.js";
import * as sse from "./sse.js";
import * as backend from "./backend.js";

const PORT = Number(process.env.PORT ?? 7072);
const INTERNAL_TOKEN = process.env.INTERNAL_TOKEN; // fake-azure phải gửi kèm (trống = không kiểm tra)
const EVENTHUB_CONNECTION_STRING = process.env.EVENTHUB_CONNECTION_STRING; // trống = chỉ nhận từ fake-azure

const app = express();
app.use(express.json({ limit: "5mb" }));
app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));

app.get("/health", (req, res) => {
  res.json({ ok: true, runId: store.currentRunId(), eventHub: Boolean(source), counters, sseClients: sse.clientCount() });
});

app.post("/internal/v1/telemetry", (req, res) => {
  if (INTERNAL_TOKEN && req.get("X-Internal-Token") !== INTERNAL_TOKEN) {
    return res.status(401).json({ error: "invalid token" });
  }
  const messages = req.body?.messages;
  if (!Array.isArray(messages)) {
    return res.status(400).json({ error: "body phải là { messages: [...] }" });
  }
  handleMessages(messages);
  res.status(202).json({ accepted: messages.length });
});

app.get("/stream", (req, res) => {
  sse.addClient(req, res, { event: "snapshot", data: store.snapshot() });
});

app.get("/api/snapshot", (req, res) => {
  res.json(store.snapshot());
});

app.post("/api/alerts/:id/ack", (req, res) => {
  const alert = store.ackAlert(req.params.id);
  if (!alert) return res.status(404).json({ error: "không có alert OPEN với id này" });
  sse.publish("alert_updated", alert);
  backend.notifyAlert(alert, "ACKNOWLEDGED");
  res.json(alert);
});

const source = EVENTHUB_CONNECTION_STRING
  ? startEventHubSource({
      connectionString: EVENTHUB_CONNECTION_STRING,
      eventHubName: process.env.EVENTHUB_NAME || null,
      consumerGroup: process.env.EVENTHUB_CONSUMER_GROUP || "$Default",
      startPosition: process.env.EVENTHUB_START_POSITION || "latest",
      onMessages: handleMessages,
    })
  : null;

const server = app.listen(PORT, () => {
  console.log(
    `processor chạy tại http://localhost:${PORT} (mở trang này để xem dashboard); ` +
      `nguồn: ${source ? "Event Hub telemetry-out + " : ""}HTTP /internal/v1/telemetry`,
  );
});

async function shutdown(signal) {
  console.log(`${signal}: đang dừng processor...`);
  server.close();
  await source?.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
