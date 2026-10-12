// src/sse.js
// Server-Sent Events: đẩy state / alert / hub_stats tới trình duyệt đang mở /stream.
const clients = new Set();
const KEEPALIVE_MS = 25_000; // proxy hay cắt kết nối im lặng quá lâu

// Đăng ký 1 response làm kênh SSE. `initial` = event gửi ngay khi vừa kết nối (snapshot)
export function addClient(req, res, initial) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  res.write("retry: 3000\n\n");
  if (initial) write(res, initial.event, initial.data);

  clients.add(res);
  req.on("close", () => clients.delete(res));
}

export function publish(event, data) {
  for (const res of clients) write(res, event, data);
}

export function clientCount() {
  return clients.size;
}

function write(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

setInterval(() => {
  for (const res of clients) res.write(": ping\n\n");
}, KEEPALIVE_MS).unref();
