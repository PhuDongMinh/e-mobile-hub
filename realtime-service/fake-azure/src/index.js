// src/index.js
// Giả lập Event Hub + Stream Analytics: nhận telemetry từ simulator, chạy các query trong asa.js,
// rồi đẩy output (state / alert / hub_stats) sang processor qua forward.js.
import express from "express";
import { processTelemetry, checkHeartbeats, closeWindow, stats } from "./asa.js";
import { forward, flush, outboxSize } from "./forward.js";

const PORT = Number(process.env.PORT ?? 7070);
const INTERNAL_TOKEN = process.env.INTERNAL_TOKEN; // simulator phải gửi kèm (trống = không kiểm tra)
const WINDOW_SECONDS = Number(process.env.WINDOW_SECONDS ?? 60);
const HEARTBEAT_CHECK_SECONDS = 10;
const FLUSH_MS = 1000;

const app = express();
app.use(express.json({ limit: "5mb" }));

app.get("/health", (req, res) => {
  res.json({ ok: true, ...stats(), outbox: outboxSize() });
});

// Body: { messages: [...] } hoặc 1 mảng message
app.post("/telemetry", (req, res) => {
  if (INTERNAL_TOKEN && req.get("X-Internal-Token") !== INTERNAL_TOKEN) {
    return res.status(401).json({ error: "invalid token" });
  }
  const messages = Array.isArray(req.body) ? req.body : req.body?.messages;
  if (!Array.isArray(messages)) {
    return res.status(400).json({ error: "body phải là { messages: [...] }" });
  }

  const out = processTelemetry(messages);
  forward(out);
  res.status(202).json({ accepted: messages.length, produced: out.length });
});

// Gửi hết outbox, dừng ở batch lỗi đầu tiên (tick sau thử lại). Không chạy chồng nhau.
let flushing = false;
async function flushAll() {
  if (flushing) return;
  flushing = true;
  try {
    while (outboxSize() > 0 && (await flush()));
  } finally {
    flushing = false;
  }
}

setInterval(flushAll, FLUSH_MS);
setInterval(() => forward(checkHeartbeats()), HEARTBEAT_CHECK_SECONDS * 1000);
setInterval(() => forward(closeWindow()), WINDOW_SECONDS * 1000);

app.listen(PORT, () => {
  console.log(`fake-azure chạy tại http://localhost:${PORT} -> processor: ${process.env.PROCESSOR_URL || "(in ra màn hình)"}`);
});
