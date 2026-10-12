// src/store.js
// Lưu trong RAM: run đang chạy, state mới nhất của từng thiết bị, các alert, và vài cửa sổ hub_stats gần nhất.
import { randomUUID } from "node:crypto";
import { deriveStatus, labelOf } from "./status.js";

const MAX_HUB_STATS = 100;
const MAX_CLOSED_ALERTS = 200; // alert RESOLVED cũ hơn thì xoá cho nhẹ RAM
const MAX_SEEN_EVENT_IDS = 5000;

let run = null; // { runId, lastAt (ms) }
const states = new Map(); // "RESOURCE_TYPE:resourceId" -> state
const seenEventIds = new Set(); // Set giữ thứ tự thêm vào -> xoá cái cũ nhất khi đầy
const alerts = new Map(); // alertId -> alert (Map giữ thứ tự thêm vào)
let hubStats = [];

const keyOf = (resourceType, resourceId) => `${resourceType}:${resourceId}`;
const timeOf = (m) => Date.parse(m.observedAt ?? m.occurredAt ?? m.windowEnd ?? "") || 0;

// Mỗi lần Simulator khởi động là 1 runId mới. Chỉ giữ dữ liệu của run mới nhất:
// - message của run khác nhưng cũ hơn (event trễ, alert DEVICE_OFFLINE sinh ra sau khi run cũ dừng) -> bỏ
// - message của run khác và mới hơn -> chuyển sang run đó, xoá state cũ, đóng mọi alert đang mở
// Trả về { accepted, switched, resolved: [alert đã đóng do đổi run] }
export function trackRun(m) {
  const at = timeOf(m);
  if (!run) {
    run = { runId: m.runId, lastAt: at };
    return { accepted: true, switched: true, resolved: [] };
  }
  if (m.runId === run.runId) {
    if (at > run.lastAt) run.lastAt = at;
    return { accepted: true, switched: false, resolved: [] };
  }
  if (at <= run.lastAt) return { accepted: false, switched: false, resolved: [] };

  run = { runId: m.runId, lastAt: at };
  states.clear();
  seenEventIds.clear();
  hubStats = [];
  const resolved = [];
  for (const alert of alerts.values()) {
    if (isActive(alert)) resolved.push(resolve(alert, new Date(at).toISOString()));
  }
  pruneClosed();
  return { accepted: true, switched: true, resolved };
}

export function currentRunId() {
  return run?.runId ?? null;
}

// Event Hubs / ASA giao "ít nhất 1 lần" -> nhớ eventId gần đây để bỏ bản trùng
function isDuplicate(eventId) {
  if (!eventId) return false;
  if (seenEventIds.has(eventId)) return true;
  seenEventIds.add(eventId);
  if (seenEventIds.size > MAX_SEEN_EVENT_IDS) seenEventIds.delete(seenEventIds.values().next().value);
  return false;
}

// Trả về { prev, next }, hoặc null nếu message trùng / cũ hơn bản đang lưu.
// So theo observedAt chứ không theo sequence: connector.observed và charging.progress cùng observedAt,
// ASA không giữ thứ tự giữa các event cùng timestamp.
export function upsertState(m) {
  if (isDuplicate(m.eventId)) return null;

  const key = keyOf(m.resourceType, m.resourceId);
  const prev = states.get(key) ?? null;
  if (prev && Date.parse(m.observedAt) < Date.parse(prev.observedAt)) return null;
  const isProgress = m.eventType === "charging.progress";
  const status = deriveStatus(m.resourceType, m.eventType, m.data) ?? prev?.status ?? null;

  const next = {
    resourceType: m.resourceType,
    resourceId: m.resourceId,
    hubId: m.hubId ?? null,
    label: (isProgress ? prev?.label : null) ?? labelOf(m.sourceId),
    status,
    batteryPercent: m.data?.batteryPercent ?? prev?.batteryPercent ?? null,
    position: m.data?.position ?? prev?.position ?? null,
    data: isProgress ? (prev?.data ?? null) : (m.data ?? null),
    charging: chargingOf(m, prev, status),
    runId: m.runId,
    observedAt: m.observedAt,
  };
  if (m.resourceType !== "VEHICLE") next.batteryPercent = null;
  states.set(key, next);
  return { prev, next };
}

// Phiên sạc đang chạy trên connector: lấy từ charging.progress, hết CHARGING thì xoá
function chargingOf(m, prev, status) {
  if (m.resourceType !== "CONNECTOR") return null;
  if (m.eventType === "charging.progress") {
    const { vehicleId, batteryPercent, powerKw, energyKwh } = m.data ?? {};
    return { vehicleId, batteryPercent, powerKw, energyKwh, observedAt: m.observedAt };
  }
  return status === "CHARGING" ? (prev?.charging ?? null) : null;
}

// Đặt status cho thiết bị (vd trụ sạc OFFLINE khi mất heartbeat). Chưa có state -> null
export function setStatus(resourceType, resourceId, status) {
  const prev = states.get(keyOf(resourceType, resourceId));
  if (!prev || prev.status === status) return null;
  const next = { ...prev, status };
  states.set(keyOf(resourceType, resourceId), next);
  return { prev, next };
}

const isActive = (a) => a.status !== "RESOLVED";
const findActive = (alertType, resourceType, resourceId) =>
  [...alerts.values()].find(
    (a) => a.alertType === alertType && a.resourceType === resourceType && a.resourceId === resourceId && isActive(a),
  );

// alert RAISED -> mở alert mới. Đã có alert cùng loại cho thiết bị này đang mở -> null
export function openAlert(m) {
  if (findActive(m.alertType, m.resourceType, m.resourceId)) return null;

  const alert = {
    id: randomUUID(),
    alertType: m.alertType,
    status: "OPEN",
    runId: m.runId,
    resourceType: m.resourceType ?? null,
    resourceId: m.resourceId,
    hubId: m.hubId ?? null,
    label: labelOf(m.sourceId),
    occurredAt: m.occurredAt ?? m.observedAt ?? new Date().toISOString(),
    faultCode: m.faultCode ?? null,
    batteryPercent: m.batteryPercent ?? null,
    lastSeenAt: m.lastSeenAt ?? null,
    acknowledgedAt: null,
    resolvedAt: null,
  };
  alerts.set(alert.id, alert);
  return alert;
}

// alert CLEARED -> đóng alert đang mở (OPEN / ACKNOWLEDGED). Không có -> null
export function closeAlert(m) {
  const alert = findActive(m.alertType, m.resourceType, m.resourceId);
  if (!alert) return null;
  resolve(alert, m.occurredAt ?? m.observedAt ?? new Date().toISOString());
  pruneClosed();
  return alert;
}

function resolve(alert, at) {
  alert.status = "RESOLVED";
  alert.resolvedAt = at;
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
    runId: m.runId,
    hubId: m.hubId,
    windowEnd: m.windowEnd ?? null,
    samples: m.samples ?? 0,
    avgVehicleCount: m.avgVehicleCount ?? null,
    maxVehicleCount: m.maxVehicleCount ?? null,
    avgOccupiedParking: m.avgOccupiedParking ?? null,
    maxOccupiedParking: m.maxOccupiedParking ?? null,
  };
  hubStats.push(stats);
  if (hubStats.length > MAX_HUB_STATS) hubStats = hubStats.slice(-MAX_HUB_STATS);
  return stats;
}

// Toàn bộ dữ liệu cho client vừa kết nối
export function snapshot() {
  return { runId: currentRunId(), states: [...states.values()], alerts: [...alerts.values()], hubStats };
}

// Chỉ dùng trong test
export function reset() {
  run = null;
  states.clear();
  seenEventIds.clear();
  alerts.clear();
  hubStats = [];
}
