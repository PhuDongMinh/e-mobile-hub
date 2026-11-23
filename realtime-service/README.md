# Realtime service

```
Backend ──POST /trips──> realtime-service ──> OSRM (lấy tuyến đường)
                                │
                                └── mỗi TICK_MS ghi toạ độ xe ──> Postgres [vehicle_telemetry_logs] ──> Dashboard
```

Mỗi chuyến đặt thành công, Backend gửi `POST /trips`. Service lấy tuyến đường từ OSRM, cho xe chạy dọc tuyến theo `duration` của OSRM, và cứ mỗi `TICK_MS` ghi một dòng vào `vehicle_telemetry_logs` (toạ độ, tốc độ, % pin). Tới đích thì ghi dòng cuối (tốc độ 0) và bỏ chuyến khỏi bộ nhớ.

## API

`POST /trips`

```json
{
  "id": "trip-1",
  "vehicleId": "vehicle-1",
  "vehicleType": "E_BIKE",
  "input":  { "lat": 10.7721, "lng": 106.6592 },
  "output": { "lat": 10.879,  "lng": 106.806 }
}
```

- `id`: id chuyến, ghi vào cột `trip_id`.
- `vehicleId`: phải có trong bảng `vehicles`, vì `vehicle_telemetry_logs.vehicle_id` là khoá ngoại.
- `vehicleType`: `E_BIKE` | `E_MOPED` | `E_MOTORCYCLE`.

| Mã | Khi nào |
|---|---|
| 201 | Đã có tuyến, xe bắt đầu chạy. Trả về `distanceM`, `durationS`, vị trí hiện tại |
| 400 | Body sai |
| 404 | `vehicleId` không có trong DB |
| 409 | Chuyến `id` này đang chạy |
| 502 | OSRM lỗi hoặc không tìm được đường |

`GET /trips`: các chuyến đang chạy cùng tiến độ. `GET /health`.

## Cách tính

- Vị trí: quãng đã đi = `thời gian đã trôi × SPEED_FACTOR / duration × tổng quãng đường`, rồi nội suy trên polyline của OSRM.
- Pin: lấy `current_battery_soc` của xe lúc bắt đầu, trừ `100 / max_range_km` % cho mỗi km.
- OSRM demo chỉ cho khoảng 1 request/giây, nên các lần gọi được xếp hàng cách nhau `OSRM_MIN_GAP_MS`.

## Chạy

```bash
cp .env.example .env   # sửa DATABASE_URL
npm install
npm start
npm test
```

`SPEED_FACTOR=60` cho xe chạy nhanh gấp 60 lần, tiện khi demo.
