# Dữ liệu Simulator gửi lên Azure

Mỗi tick (5 giây) Simulator gửi khoảng 40 event JSON vào Event Hub `telemetry-in`. Event nào cũng có `eventId`, `runId`, `sourceId`, `eventType`, `sequence`, `observedAt`; nội dung riêng nằm trong `data`. Ví dụ đầy đủ: [`../azure/sample-input.json`](../azure/sample-input.json).

- `hub.observed`: số xe đang đỗ và số ô có xe của hub, gửi mỗi tick.
- `vehicle.observed`: vị trí, tốc độ, % pin, đang sạc không, trạng thái di chuyển, hub đang ở, có lỗi không.
- `parking.observed`: ô có xe hay trống, cảm biến có hỏng không.
- `chargingpoint.heartbeat`: trụ còn sống và đang bình thường hay lỗi; trụ mất mạng thì không gửi.
- `connector.observed`: cổng trống / đã cắm / đang sạc / lỗi, xe nào đang cắm, công suất kW.
- `charging.progress`: chỉ gửi khi đang sạc, gồm % pin của xe, công suất, điện năng kWh đã sạc trong tick.
- `device.fault`: chỉ gửi khi thiết bị vừa hỏng (kèm mã lỗi) hoặc vừa phục hồi.
