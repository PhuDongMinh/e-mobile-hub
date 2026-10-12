// src/status.js
// Suy status theo enum của server (shared/src/domain/enum.ts) từ field `data` mà Simulator gửi.
// Trả về null khi event không mang thông tin status (vd charging.progress) -> giữ status cũ.

const VEHICLE_BY_MOTION = {
  CHARGING: "CHARGING",
  RIDING: "IN_USE",
  RELOCATING: "RELOCATING",
  PARKED: "AVAILABLE",
};

export function deriveStatus(resourceType, eventType, data) {
  if (!data) return null;
  switch (eventType) {
    case "vehicle.observed":
      if (data.health === "FAULT") return "MAINTENANCE";
      return VEHICLE_BY_MOTION[data.motion] ?? null;
    case "parking.observed":
      if (data.health === "FAULT") return "MAINTENANCE";
      return data.occupancy === "OCCUPIED" ? "OCCUPIED" : "AVAILABLE";
    case "chargingpoint.heartbeat":
      return data.state ?? null; // OPERATIONAL | FAULTED
    case "connector.observed":
      return data.state ?? null; // AVAILABLE | OCCUPIED | CHARGING | FAULTED
    case "hub.observed":
      return data.online === false ? "INACTIVE" : "ACTIVE";
    default:
      return null;
  }
}

// "connector:HUB_HCMUT/CP-01#1" -> "HUB_HCMUT/CP-01#1": tên dễ đọc cho dashboard
export function labelOf(sourceId) {
  if (!sourceId) return null;
  const i = sourceId.indexOf(":");
  return i < 0 ? sourceId : sourceId.slice(i + 1);
}
