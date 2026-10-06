// src/asa.js


const LOW_BATTERY = Number(process.env.LOW_BATTERY_THRESHOLD ?? 20);
const HEARTBEAT_SECONDS = Number(process.env.HEARTBEAT_SECONDS ?? 60);

// resourceId -> { hubId, code, resourceType, at (ms), lost }  -> để phát hiện mất heartbeat
const lastSeen = new Map();

// Cửa sổ thống kê hiện tại: hubId -> { events, resources: Set, batterySum, batteryCount }
let window = new Map();

// ---------- Query 2, 3, 4: state + cảnh báo theo ngưỡng (stateless) ----------
export function processTelemetry(messages) {
  const out = [];

  for (const m of messages) {
    if (!m.resourceId || !m.ts) continue; // message thiếu field bắt buộc -> bỏ

    lastSeen.set(m.resourceId, {
      hubId: m.hubId,
      code: m.code,
      resourceType: m.resourceType,
      at: Date.parse(m.ts),
      lost: false,
    });

    //trang thai moi nhat
    out.push({
      kind: "state",
      hubId: m.hubId,
      resourceType: m.resourceType,
      resourceId: m.resourceId,
      code: m.code,
      status: m.status,
      batteryPercent: m.batteryPercent ?? null,
      latitude: m.latitude ?? null,
      longitude: m.longitude ?? null,
      ts: m.ts,
    });

    //pin yeu
    if (m.resourceType === "vehicle" && m.batteryPercent != null && m.batteryPercent < LOW_BATTERY) {
      out.push(alert("LOW_BATTERY", m, { batteryPercent: m.batteryPercent }));
    }

    //tru sac hong
    if (m.resourceType === "connector" && m.status === "FAULTED") {
      out.push(alert("CONNECTOR_FAULT", m));
    }
    if (m.resourceType === "charging_point" && m.status === "FAULTED") {
      out.push(alert("CHARGING_POINT_FAULT", m));
    }

    addToWindow(m);
  }
  return out;
}

function alert(alertType, m, extra = {}) {
  return {
    kind: "alert",
    alertType,
    hubId: m.hubId,
    resourceType: m.resourceType,
    resourceId: m.resourceId,
    code: m.code,
    ts: m.ts,
    ...extra,
  };
}

// ---------- Query 5: mất heartbeat (stateful: phải nhớ lần cuối mỗi thiết bị gửi) ----------
// Gọi định kỳ. Mỗi thiết bị chỉ báo 1 lần cho tới khi nó gửi lại.
export function checkHeartbeats(now = Date.now()) {
  const out = [];
  for (const [resourceId, s] of lastSeen) {
    if (!s.lost && now - s.at > HEARTBEAT_SECONDS * 1000) {
      s.lost = true;
      out.push({
        kind: "alert",
        alertType: "HEARTBEAT_LOST",
        hubId: s.hubId,
        resourceType: s.resourceType,
        resourceId,
        code: s.code,
        lastSeen: new Date(s.at).toISOString(),
      });
    }
  }
  return out;
}

// ---------- Query 6: thống kê hub theo cửa sổ (tumbling window) ----------
function addToWindow(m) {
  if (!m.hubId) return; // xe đang chạy không thuộc hub nào
  let w = window.get(m.hubId);
  if (!w) {
    w = { events: 0, resources: new Set(), batterySum: 0, batteryCount: 0 };
    window.set(m.hubId, w);
  }
  w.events++;
  w.resources.add(m.resourceId);
  if (m.resourceType === "vehicle" && m.batteryPercent != null) {
    w.batterySum += m.batteryPercent;
    w.batteryCount++;
  }
}

// Đóng cửa sổ hiện tại -> phát hub_stats cho từng hub, mở cửa sổ mới
export function closeWindow() {
  const windowEnd = new Date().toISOString();
  const out = [];
  for (const [hubId, w] of window) {
    out.push({
      kind: "hub_stats",
      hubId,
      windowEnd,
      events: w.events,
      activeResources: w.resources.size,
      avgBattery: w.batteryCount ? Math.round((w.batterySum / w.batteryCount) * 100) / 100 : null,
    });
  }
  window = new Map();
  return out;
}

export function stats() {
  return { devicesSeen: lastSeen.size };
}