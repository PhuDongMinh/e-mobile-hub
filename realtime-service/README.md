# Realtime service

```
simulator ──> Event Hub [telemetry-in] ──> ASA (semh-asa) ──> Event Hub [telemetry-out] ──> processor ──SSE──> dashboard
    └── dự phòng khi Azure lỗi ──> fake-azure ──HTTP──> processor
```

| Service | Vai trò | Cổng |
|---|---|---|
| `simulator/` | Giả lập cảm biến: sinh 3 hub với xe, ô đỗ, trụ sạc; mỗi 5 giây cập nhật theo luật và gửi khoảng 40 event lên `telemetry-in` | 7071 (`GET /state`) |
| `azure/` | Query Azure Stream Analytics: chuẩn hoá trạng thái, phát alert (pin yếu, thiết bị lỗi, trụ mất kết nối), thống kê hub theo cửa sổ 5 phút, ghi ra `telemetry-out` | – |
| `processor/` | Đọc `telemetry-out`, giữ trạng thái và alert của lần chạy mới nhất, đẩy lên dashboard qua SSE | 7072 (dashboard ở `/`) |
| `fake-azure/` | Thay Azure khi chạy local hoặc khi Azure lỗi | 7070 |

## Dữ liệu trên từng chặng

- **simulator → Azure:** 7 loại event (`hub.observed`, `vehicle.observed`, `parking.observed`, `chargingpoint.heartbeat`, `connector.observed`, `charging.progress`, `device.fault`). Chi tiết: [simulator/EVENT_FORMAT.md](simulator/EVENT_FORMAT.md), mẫu: [azure/sample-input.json](azure/sample-input.json).
- **Azure → processor:** 3 loại message theo `kind`: `state`, `alert` (`LOW_BATTERY` / `DEVICE_FAULT` / `DEVICE_OFFLINE`, trạng thái `RAISED` / `CLEARED`), `hub_stats`. Chi tiết: [azure/README.md](azure/README.md), query: [azure/live-job.asaql](azure/live-job.asaql).

## Chạy với Azure

1. Tạo `simulator/.env` và `processor/.env` từ `.env.example`, dán connection string:
   - simulator: policy `simulator-send` của hub `telemetry-in`
   - processor: policy `processor-listen` của hub `telemetry-out`
2. Trên Portal, **Start** job `semh-asa` (Job output start time: Now).
3. Chạy:
   ```bash
   cd processor && npm install && npm start
   cd simulator && npm install && npm start
   ```
4. Mở http://localhost:7072. `GET /health` có `"eventHub": true` là đã nối được.
5. Xong thì **Stop** job `semh-asa` (ASA tính tiền theo giờ chạy).

Hoặc chạy bằng Docker: `docker compose up` (tự nạp 2 file `.env` nếu có).

## Test

```bash
cd simulator && npm test
cd processor && npm test
cd fake-azure && npm test
```

## Lưu ý

- `.env` chứa key Azure, đã nằm trong `.gitignore`. Không dán key vào `.env.example`.
- `fake-azure` vẫn sinh khuôn output cũ nên processor bỏ qua (đếm vào `invalid`). Đường dự phòng chỉ dùng lại được khi `fake-azure` ra đúng khuôn của ASA.
