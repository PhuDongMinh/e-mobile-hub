// src/handler.js
// Xử lý output của ASA (xem azure/README.md "Output contract"): state / alert / hub_stats.
import * as store from "./store.js";
import * as sse from "./sse.js";
import * as backend from "./backend.js";

export const counters = { state: 0, alert: 0, hub_stats: 0, invalid: 0, ignored: 0 };

const ALERT_STATUSES = new Set(["RAISED", "CLEARED"]);

function isValid(m) {
  if (!m?.runId) return false;
  if (m.kind === "state") return Boolean(m.resourceType && m.resourceId && m.observedAt);
  if (m.kind === "alert") return Boolean(m.alertType && ALERT_STATUSES.has(m.status) && m.resourceId);
  if (m.kind === "hub_stats") return Boolean(m.hubId);
  return false;
}

// Nhận 1 batch message (từ Event Hub telemetry-out hoặc fake-azure), xử lý TUẦN TỰ để giữ đúng thứ tự
export function handleMessages(messages) {
  for (const m of messages) {
    if (!isValid(m)) {
      counters.invalid++; // message hỏng: bỏ qua, không làm kẹt cả batch
      continue;
    }

    const run = store.trackRun(m);
    if (!run.accepted) {
      counters.ignored++; // message của run cũ đã dừng
      continue;
    }
    if (run.switched) sse.publish("snapshot", store.snapshot());
    for (const alert of run.resolved) {
      sse.publish("alert_updated", alert);
      backend.notifyAlert(alert, "RESOLVED");
    }

    if (m.kind === "state") onState(m);
    else if (m.kind === "alert") onAlert(m);
    else onHubStats(m);
    counters[m.kind]++;
  }
}

function onState(m) {
  const result = store.upsertState(m);
  if (!result) {
    counters.ignored++; // trùng hoặc cũ hơn bản đang lưu
    return;
  }
  publishState(result);
}

function publishState({ prev, next }) {
  sse.publish("state", next);
  // Chỉ báo Backend khi status ĐỔI (pin / vị trí đổi mỗi tick -> không báo)
  if (!prev || prev.status !== next.status) {
    backend.notifyStateChange(next, prev?.status ?? null);
  }
}

function onAlert(m) {
  if (m.status === "RAISED") {
    const alert = store.openAlert(m);
    if (alert) {
      sse.publish("alert", alert);
      backend.notifyAlert(alert, "OPENED");
    }
    // Trụ mất heartbeat -> OFFLINE. Khi heartbeat quay lại, state mới tự đặt lại status
    if (m.alertType === "DEVICE_OFFLINE") {
      const changed = store.setStatus(m.resourceType, m.resourceId, "OFFLINE");
      if (changed) publishState(changed);
    }
    return;
  }

  const alert = store.closeAlert(m);
  if (alert) {
    sse.publish("alert_updated", alert);
    backend.notifyAlert(alert, "RESOLVED");
  }
}

function onHubStats(m) {
  sse.publish("hub_stats", store.addHubStats(m));
}
