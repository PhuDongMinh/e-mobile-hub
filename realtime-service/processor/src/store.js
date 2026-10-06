// src/store.js
// Lưu trong RAM: state mới nhất của từng thiết bị, các alert, và vài cửa sổ hub_stats gần nhất.
import { randomUUID } from "node:crypto";

const MAX_HUB_STATS = 100;
const MAX_CLOSED_ALERTS = 200; // alert RESOLVED cũ hơn thì xoá cho nhẹ RAM

const states = new Map(); // resourceId -> state
const alerts = new Map(); // alertId -> alert (Map giữ thứ tự thêm vào)
let hubStats = [];

// Trả về { prev, next }, hoặc null nếu message cũ hơn bản đang lưu (đến trễ / lệch thứ tự)
export function upsertState(m) {
  const prev = states.get(m.resourceId) ?? null;
  if (prev && Date.parse(m.ts) < Date.parse(prev.ts)) return null;

  const next = {
    resourceId: m.resourceId,
    resourceType: m.resourceType,
    hubId: m.hubId ?? null,
    code: m.code ?? null,
    status: m.status ?? null,
    batteryPercent: m.batteryPercent ?? null,
    latitude: m.latitude ?? null,
    longitude: m.longitude ?? null,
    ts: m.ts,
  };
  states.set(m.resourceId, next);
  return { prev, next };
}

const isActive = (a) => a.status !== "RESOLVED";
const findActive = (alertType, resourceId) =>
  [...alerts.values()].find((a) => a.alertType === alertType && a.resourceId === resourceId && isActive(a));

// Mở alert mới. Đã có alert cùng loại cho thiết bị này đang mở -> null
export function openAlert(m) {
  if (findActive(m.alertType, m.resourceId)) return null;

  const alert = {
    id: randomUUID(),
    alertType: m.alertType,
    status: "OPEN",
    resourceId: m.resourceId,
    resourceType: m.resourceType ?? null,
    hubId: m.hubId ?? null,
    code: m.code ?? null,
    occurredAt: m.ts ?? new Date().toISOString(), // HEARTBEAT_LOST không có ts
    batteryPercent: m.batteryPercent ?? null,
    lastSeen: m.lastSeen ?? null,
    acknowledgedAt: null,
    resolvedAt: null,
  };
  alerts.set(alert.id, alert);
  return alert;
}

// Đóng alert đang mở (OPEN / ACKNOWLEDGED). Không có -> null
export function resolveAlert(alertType, resourceId) {
  const alert = findActive(alertType, resourceId);
  if (!alert) return null;
  alert.status = "RESOLVED";
  alert.resolvedAt = new Date().toISOString();
  pruneClosed();
  return alert;
}

// Người vận hành xác nhận đã thấy. Chỉ áp dụng cho alert OPEN
export function ackAlert(id) {
  const alert = alerts.get(id);
  if (!alert || alert.status !== "OPEN") return null;
  alert.status = "ACKNOWLEDGED";
  alert.acknowledgedAt = new Date().toISOString();
  return alert;
}

function pruneClosed() {
  const closed = [...alerts.values()].filter((a) => !isActive(a));
  for (const a of closed.slice(0, Math.max(0, closed.length - MAX_CLOSED_ALERTS))) alerts.delete(a.id);
}

export function addHubStats(m) {
  const stats = {
    hubId: m.hubId,
    windowEnd: m.windowEnd ?? null,
    events: m.events ?? 0,
    activeResources: m.activeResources ?? 0,
    avgBattery: m.avgBattery ?? null,
  };
  hubStats.push(stats);
  if (hubStats.length > MAX_HUB_STATS) hubStats = hubStats.slice(-MAX_HUB_STATS);
  return stats;
}

// Toàn bộ dữ liệu cho client vừa kết nối
export function snapshot() {
  return { states: [...states.values()], alerts: [...alerts.values()], hubStats };
}

// Chỉ dùng trong test
export function reset() {
  states.clear();
  alerts.clear();
  hubStats = [];
}
