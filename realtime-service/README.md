# Realtime service

```
simulator (7071) ──POST /telemetry──> fake-azure (7070) ──POST /internal/v1/telemetry──> processor (7072) ──SSE /stream──> dashboard
 giả lập cảm biến                      giả lập Event Hub + ASA                             lưu RAM, mở/đóng alert
```

| Service | Việc | Cổng |
|---|---|---|
| `simulator` | Mỗi tick cập nhật xe / ô đỗ / trụ sạc / connector theo `src/rules.js`, gửi telemetry | 7071 (`GET /devices`) |
| `fake-azure` | Chạy các query trong `src/asa.js`: `state`, `alert` (LOW_BATTERY, CONNECTOR_FAULT, CHARGING_POINT_FAULT, HEARTBEAT_LOST), `hub_stats` theo cửa sổ | 7070 (`GET /health`) |
| `processor` | Giữ state mới nhất, mở / ack / tự đóng alert, đẩy realtime qua SSE, báo Backend nếu có `BACKEND_URL` | 7072 (dashboard ở `/`) |

## Chạy thử

Mở 3 terminal, chạy theo thứ tự:

```bash
cd processor  && npm install && npm start
cd fake-azure && npm install && npm start
cd simulator  && npm install && npm start
```

Rồi mở http://localhost:7072.

Hoặc chạy cả 3 bằng Docker: `docker compose up`.

Muốn thấy kết quả nhanh hơn (tick 1s, cửa sổ thống kê 5s, mất heartbeat sau 15s):

```bash
cd fake-azure && WINDOW_SECONDS=5 HEARTBEAT_SECONDS=15 npm start
cd simulator  && TICK_SECONDS=1 npm start
```

Biến môi trường đọc từ `.env` của từng service (nếu có). Biến đặt trên dòng lệnh sẽ được ưu tiên hơn.

| Service | Biến | Mặc định |
|---|---|---|
| simulator | `FAKE_AZURE_URL` (trống = chỉ in ra màn hình), `FAKE_AZURE_TOKEN`, `TICK_SECONDS`, `SIM_MINUTES_PER_TICK` | –, –, 5, 5 |
| fake-azure | `PROCESSOR_URL` (trống = chỉ in ra màn hình), `PROCESSOR_TOKEN`, `INTERNAL_TOKEN`, `LOW_BATTERY_THRESHOLD`, `HEARTBEAT_SECONDS`, `WINDOW_SECONDS` | –, –, –, 20, 60, 60 |
| processor | `INTERNAL_TOKEN`, `LOW_BATTERY_THRESHOLD`, `BACKEND_URL` (trống = không báo), `BACKEND_TOKEN` | –, 20, –, – |

Token để trống thì không kiểm tra. Nếu có đặt thì phải khớp nhau: `FAKE_AZURE_TOKEN` ↔ `INTERNAL_TOKEN` của fake-azure, và `PROCESSOR_TOKEN` ↔ `INTERNAL_TOKEN` của processor.

## Test

```bash
cd fake-azure && npm test
cd simulator  && npm test
cd processor  && npm test
```

## Gửi tay 1 message để thử alert

```bash
curl -XPOST localhost:7070/telemetry -H 'Content-Type: application/json' -d '{"messages":[{"ts":"'$(date -u +%FT%TZ)'","hubId":"h1","resourceType":"vehicle","resourceId":"v-test","code":"TEST-1","status":"AVAILABLE","batteryPercent":10}]}'
```

Sau khoảng 1 giây, dashboard sẽ hiện alert `LOW_BATTERY`. Gửi lại message đó với `batteryPercent` ≥ 20 thì alert tự chuyển sang `RESOLVED`.

## Processor → Backend

Khi có `BACKEND_URL`, processor gửi (lỗi thì chỉ ghi log):

- `POST /internal/v1/realtime/alerts` với body `{ action: "OPENED" | "ACKNOWLEDGED" | "RESOLVED", alert }`
- `POST /internal/v1/realtime/state-changes` với body `{ previousStatus, state }`, chỉ gửi khi `status` thay đổi

Backend (`server/`) hiện chưa có 2 route này.

## Lưu ý

`azure/` chứa query cho Azure Stream Analytics thật. Output của query đó (`DEVICE_FAULT` / `DEVICE_OFFLINE`, `RAISED` / `CLEARED`…) **khác** với output của `fake-azure`. Processor hiện chỉ đọc được format của `fake-azure`.
