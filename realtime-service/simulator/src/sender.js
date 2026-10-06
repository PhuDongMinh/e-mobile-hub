// Gửi telemetry sang fake-azure (vai trò Event Hub). Không có FAKE_AZURE_URL thì chỉ in ra màn hình.
const FAKE_AZURE_URL = process.env.FAKE_AZURE_URL;
const TOKEN = process.env.FAKE_AZURE_TOKEN;
const PRINT_TABLE = process.env.PRINT_TABLE !== "false"; // mặc định in bảng mỗi tick

// hubs (tuỳ chọn): Map hubId -> { code } để in tên hub thay vì id
export async function send(messages, hubs) {
  if (PRINT_TABLE || !FAKE_AZURE_URL) printTable(messages, hubs);
  if (!FAKE_AZURE_URL) return;

  const res = await fetch(`${FAKE_AZURE_URL}/telemetry`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(TOKEN ? { "X-Internal-Token": TOKEN } : {}) },
    body: JSON.stringify({ messages }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`fake-azure trả về ${res.status}`);
}

function printTable(messages, hubs) {
  console.table(
    messages.map((m) => ({
      type: m.resourceType,
      code: m.code,
      status: m.status,
      battery: m.batteryPercent ?? "",
      speedKmh: m.speedKmh ?? "",
      lat: m.latitude ?? "",
      lng: m.longitude ?? "",
      hub: m.hubId ? (hubs?.get(m.hubId)?.code ?? m.hubId) : "", // xe đang chạy: trống
    })),
  );
}
