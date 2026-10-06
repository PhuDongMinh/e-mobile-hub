# Azure Stream Analytics: LIVE job

- `live-job.asaql`: query. Input alias `telemetry-in`, output alias `telemetry-out` (Event Hub, JSON, **Line separated**).
- Job config: compatibility level **1.2**; event ordering: out-of-order **0 s**, late arrival **5 s**, action **Adjust**.
- `sample-input.json`: 16 event của 1 run (`10:00:00` → `10:05:05`), dùng cho "Test query" trên portal (không cần job chạy).

## Output contract (Processor đọc)

| kind | field |
|---|---|
| `state` | runId, sourceId, eventId, eventType, sequence, observedAt, resourceType (VEHICLE/HUB/PARKING_SPACE/CHARGING_POINT/CONNECTOR), resourceId (uuid), hubId (uuid, null khi xe đang chạy), data (nguyên `data` của Simulator) |
| `alert` | alertType (LOW_BATTERY/DEVICE_FAULT/DEVICE_OFFLINE), status (RAISED/CLEARED), runId, sourceId, resourceType, resourceId, hubId, occurredAt, batteryPercent, faultCode, lastSeenAt (chỉ DEVICE_OFFLINE RAISED) |
| `hub_stats` | runId, hubId, windowEnd, samples, avgVehicleCount, maxVehicleCount, avgOccupiedParking, maxOccupiedParking |

Alert chỉ phát theo **cạnh**: RAISED khi vừa xảy ra, CLEARED khi vừa hết, không lặp lại theo mỗi message.

## Output mong đợi với `sample-input.json`

- `state`: 14 (16 event trừ 2 `device.fault`).
- `alert`:
  | thời điểm | alert |
  |---|---|
  | 10:00:10 | LOW_BATTERY RAISED, V101 19.5% |
  | 10:00:20 | DEVICE_FAULT RAISED, connector #2, CONNECTOR_ERROR |
  | ~10:00:40 | DEVICE_OFFLINE RAISED, CP-01 (lastSeenAt 10:00:10) |
  | 10:00:55 | DEVICE_FAULT CLEARED |
  | 10:01:00 | DEVICE_OFFLINE CLEARED |
  | 10:01:00 | LOW_BATTERY CLEARED, 21% |
  | ~10:01:30 | DEVICE_OFFLINE RAISED (heartbeat cuối của file; đúng hành vi) |
- `hub_stats`: 1 dòng, windowEnd 10:05:00, samples 3, avgVehicleCount 1.67, maxVehicleCount 2.

## Lưu ý

- DEVICE_OFFLINE chỉ được phát khi stream còn event khác đẩy thời gian đi. Khi Simulator dừng, heartbeat cuối cùng của run sẽ sinh RAISED; Processor bỏ qua alert của run không còn active.
- Ngưỡng pin 20% và timeout 30 s nằm cứng trong query.
- Hub `online=false` chưa sinh alert; Processor đọc trực tiếp từ `state`.
