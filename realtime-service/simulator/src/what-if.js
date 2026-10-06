import { updateAll } from "./rules.js";

// Chạy thử trên BẢN SAO thiết bị (không đụng state thật).
// params: { hours, minutesPerTick }. Trả về ảnh chụp mỗi giờ + tổng kết cuối.
export function simulate(devices, hubs, params) {
  const copy = structuredClone(devices);
  const ticks = (params.hours * 60) / params.minutesPerTick;
  const ticksPerHour = 60 / params.minutesPerTick;

  const hourly = [];

  for (let t = 1; t <= ticks; t++) {
    updateAll(copy, hubs, params);

    if (t % ticksPerHour === 0) {
      hourly.push({ hour: t / ticksPerHour, ...summarize(copy) });
    }
  }

  return { hourly, summary: summarize(copy) };
}

// Đếm thiết bị theo loại + trạng thái, và pin trung bình / thấp nhất của xe
export function summarize(devices) {
  const byType = {};
  for (const d of devices) {
    byType[d.type] ??= {};
    byType[d.type][d.status] = (byType[d.type][d.status] ?? 0) + 1;
  }

  const batteries = devices.filter((d) => d.type === "vehicle").map((d) => d.battery);
  const avg = batteries.length ? batteries.reduce((a, b) => a + b, 0) / batteries.length : null;

  return {
    byType,
    avgBattery: avg == null ? null : Math.round(avg * 100) / 100,
    minBattery: batteries.length ? Math.min(...batteries) : null,
    lowBatteryVehicles: batteries.filter((b) => b < 20).length,
  };
}
