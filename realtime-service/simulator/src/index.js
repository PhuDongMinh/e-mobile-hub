import { loadCatalog } from "./devices.js";
import { updateAll } from "./rules.js";
import { send } from "./sender.js";
import { startServer } from "./server.js";

const TICK_SECONDS = Number(process.env.TICK_SECONDS ?? 5);
const PORT = Number(process.env.PORT ?? 7071);

const { hubs, devices } = loadCatalog();
let tickId = 0;

// Biến 1 thiết bị thành 1 message JSON
function toMessage(d, ts) {
  const msg = {
    tickId,
    ts,
    hubId: d.hubId,              // xe đang chạy -> null
    resourceType: d.type,
    resourceId: d.id,            // uuid trong DB
    code: d.code,                // mã dễ đọc (EB-2041, P-A01, CP-01#1)
    status: d.status,
  };
  if (d.type === "vehicle") {
    msg.batteryPercent = d.battery;
    msg.latitude = d.lat;
    msg.longitude = d.lng;
    msg.speedKmh = Math.round(d.speedKmh * 10) / 10;
    msg.isCharging = d.status === "CHARGING";
  }
  return msg;
}

async function tick() {
  tickId++;

  // 1. Cập nhật trạng thái mọi thiết bị theo luật
  updateAll(devices, hubs);

  // 2. Đóng gói. Cả tick dùng chung 1 ts
  const ts = new Date().toISOString();
  const messages = devices.map((d) => toMessage(d, ts));

  // 3. Gửi đi. Lỗi thì báo rồi chạy tiếp, tick sau gửi lại đủ
  try {
    await send(messages, hubs);
    console.log(`tick ${tickId}: đã gửi ${messages.length} message`);
  } catch (err) {
    console.error(`tick ${tickId}: gửi lỗi - ${err.message}`);
  }
}

// Gửi xong mới hẹn tick sau -> không bao giờ 2 tick chạy chồng nhau
async function loop() {
  await tick();
  setTimeout(loop, TICK_SECONDS * 1000);
}

startServer(devices, PORT);
console.log(`Simulator: ${devices.length} thiết bị, mỗi ${TICK_SECONDS}s một tick`);
loop();