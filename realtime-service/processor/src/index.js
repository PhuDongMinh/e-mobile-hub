// src/index.js
// Nhận output của fake-azure (ASA), cập nhật store, đẩy realtime qua SSE, phục vụ trang public/.
import express from "express";
import { fileURLToPath } from "node:url";
import { handleMessages, counters } from "./handler.js";
import * as store from "./store.js";
import * as sse from "./sse.js";
import * as backend from "./backend.js";

const PORT = Number(process.env.PORT ?? 7072);
const INTERNAL_TOKEN = process.env.INTERNAL_TOKEN; // fake-azure phải gửi kèm (trống = không kiểm tra)

const app = express();
app.use(express.json({ limit: "5mb" }));
app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));

app.get("/health", (req, res) => {
  res.json({ ok: true, counters, sseClients: sse.clientCount() });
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

app.listen(PORT, () => {
  console.log(`processor chạy tại http://localhost:${PORT} (mở trang này để xem dashboard)`);
});
