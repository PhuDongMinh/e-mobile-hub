export function createTelemetryClient({ url, token, timeoutMs = 5000 }) {
  return async function sendTelemetry(messages) {
    const res = await fetch(`${url}/telemetry`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { "X-Internal-Token": token } : {}) },
      body: JSON.stringify({ messages }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`fake-azure trả về HTTP ${res.status}`);
  };
}
