// src/handler.js
import * as store from "./store.js";
import * as sse from "./sse.js";
import * as backend from "./backend.js";

const LOW_BATTERY = Number(process.env.LOW_BATTERY_THRESHOLD ?? 20);

export const counters = { state: 0, alert: 0, hub_stats: 0, invalid: 0 };

// Nhận 1 batch message (output của fake-azure / ASA), xử lý TUẦN TỰ để giữ đúng thứ tự
export function handleMessages(messages) {
  for (const m of messages) {
    if (m?.kind === "state" && m.resourceId && m.ts) onState(m);
    else if (m?.kind === "alert" && m.alertType && m.resourceId) onAlert(m);
    else if (m?.kind === "hub_stats" && m.hubId) onHubStats(m);
    else {
      counters.invalid++; // message hỏng: bỏ qua, không làm kẹt cả batch
      continue;
    }
    counters[m.kind]++;
  }
}

function onState(m) {
  const result = store.upsertState(m);
  if (!result) return; // message cũ hơn bản đang lưu
  const { prev, next } = result;

  sse.publish("state", next);

  // Thiết bị trở lại bình thường -> tự đóng alert tương ứng
  const toResolve = ["HEARTBEAT_LOST"]; // có message = thiết bị đã gửi lại
  if (next.resourceType === "vehicle" && next.batteryPercent != null && next.batteryPercent >= LOW_BATTERY) {
    toResolve.push("LOW_BATTERY");
  }
  if (next.resourceType === "connector" && next.status !== "FAULTED") toResolve.push("CONNECTOR_FAULT");
  if (next.resourceType === "charging_point" && next.status !== "FAULTED") toResolve.push("CHARGING_POINT_FAULT");

  for (const type of toResolve) {
    const alert = store.resolveAlert(type, next.resourceId);
    if (alert) {
      sse.publish("alert_updated", alert);
      backend.notifyAlert(alert, "RESOLVED");
    }
  }

  // Chỉ báo Backend khi status ĐỔI (pin đổi mỗi tick -> không báo)
  if (!prev || prev.status !== next.status) {
    backend.notifyStateChange(next, prev?.status ?? null);
  }
}

function onAlert(m) {
  const alert = store.openAlert(m);
  if (!alert) return; // đã có alert cùng loại đang mở -> bỏ (ASA phát LOW_BATTERY mỗi tick)
  sse.publish("alert", alert);
  backend.notifyAlert(alert, "OPENED");
}

function onHubStats(m) {
  const stats = store.addHubStats(m);
  sse.publish("hub_stats", stats);
}