// Gửi telemetry sang fake-azure (vai trò Event Hub). Không có FAKE_AZURE_URL thì chỉ in ra màn hình.
const FAKE_AZURE_URL = process.env.FAKE_AZURE_URL;
const TOKEN = process.env.FAKE_AZURE_TOKEN;

export async function send(messages) {
  if (!FAKE_AZURE_URL) {
    console.table(messages.map((m) => ({ type: m.resourceType, code: m.code, status: m.status, battery: m.batteryPercent ?? "" })));
    return;
  }

  const res = await fetch(`${FAKE_AZURE_URL}/telemetry`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(TOKEN ? { "X-Internal-Token": TOKEN } : {}) },
    body: JSON.stringify({ messages }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`fake-azure trả về ${res.status}`);
}
