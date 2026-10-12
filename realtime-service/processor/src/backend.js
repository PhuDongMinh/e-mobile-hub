// src/backend.js
// Báo Backend chính khi có thay đổi quan trọng. BACKEND_URL trống = không báo.
// Gửi kiểu "bắn rồi quên": lỗi chỉ log, không làm chậm luồng realtime.
const BACKEND_URL = process.env.BACKEND_URL;
const BACKEND_TOKEN = process.env.BACKEND_TOKEN;

// action: OPENED | ACKNOWLEDGED | RESOLVED
export function notifyAlert(alert, action) {
  post("/internal/v1/realtime/alerts", { action, alert });
}

export function notifyStateChange(state, previousStatus) {
  post("/internal/v1/realtime/state-changes", { previousStatus, state });
}

function post(path, body) {
  if (!BACKEND_URL) return;
  fetch(`${BACKEND_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(BACKEND_TOKEN ? { "X-Internal-Token": BACKEND_TOKEN } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  })
    .then((res) => {
      if (!res.ok) console.error(`backend ${path}: HTTP ${res.status}`);
    })
    .catch((err) => console.error(`backend ${path}: ${err.message}`));
}
