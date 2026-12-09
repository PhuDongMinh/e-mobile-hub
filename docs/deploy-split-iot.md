# Tách máy IoT khỏi VPS

| Máy | Chạy gì | File |
|---|---|---|
| VPS | Caddy, nginx, 3 backend, Postgres, Redis | `docker-compose.prod.yaml` (CI deploy) |
| Máy IoT (laptop) | `fake-azure`, `iot-simulator` | `docker-compose.iot.yaml` |
| Máy test | k6 (`tools/student-simulator`) | xem `tools/student-simulator/SCALING.md` |

Luồng IoT chạy theo hai chiều:

- **VPS → máy IoT:** khi sinh viên lấy xe, backend gọi `POST {IOT_SIMULATOR_URL}/trips`.
- **Máy IoT → VPS:**
  - `iot-simulator` gọi `GET /api/v1/system/clock` để chạy theo giờ của server.
  - `fake-azure` gửi `POST /api/v1/tracking/ingest`, kèm header `x-ingest-key`.

Máy IoT nằm sau NAT nên VPS không gọi thẳng vào được. Hai máy nối với nhau qua Tailscale.

## 1. Tailscale

1. Cài Tailscale trên cả hai máy và đăng nhập cùng một tài khoản.
   - VPS: `curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up`
2. Trên máy IoT, chạy `tailscale ip -4` để lấy IP dạng `100.x.y.z`.
3. Trong trang quản trị Tailscale, chọn **Disable key expiry** cho VPS. Nếu không, sau 180 ngày VPS tự rời mạng.
4. Trên máy IoT (Windows), mở PowerShell bằng quyền Admin và mở cổng 7081, chỉ cho dải IP của Tailscale:

   ```powershell
   New-NetFirewallRule -DisplayName "IoT simulator (Tailscale)" -Direction Inbound -Protocol TCP -LocalPort 7081 -RemoteAddress 100.64.0.0/10 -Action Allow
   ```

## 2. Máy IoT

Từ thư mục gốc của repo:

```powershell
Copy-Item .env.iot.example .env.iot   # rồi điền domain và TELEMETRY_INGEST_KEY
docker compose -f docker-compose.iot.yaml --env-file .env.iot up -d --build
docker compose -f docker-compose.iot.yaml --env-file .env.iot ps
```

Cả hai service phải ở trạng thái `healthy`. Log của `iot-simulator` phải có dòng `server clock connected`.

Khi chạy test, máy IoT phải luôn bật: tắt chế độ ngủ và giữ kết nối Internet, vì simulator còn gọi OSRM.

## 3. VPS

Thêm vào `/opt/e-mobile-hub/.env`:

```
IOT_SIMULATOR_URL=http://100.x.y.z:7081
TELEMETRY_INGEST_KEY=<giống .env.iot>
```

Biến `TELEMETRY_INGEST_KEY` trong `.env` được truyền thẳng vào backend. Nó ghi đè giá trị cùng tên trong `server/.env.server`, nếu file đó có.

Trước khi deploy, kiểm tra từ trong container backend:

```bash
cd /opt/e-mobile-hub
docker compose -f docker-compose.prod.yaml exec backend-1 node -e "fetch('http://100.x.y.z:7081/health').then(r=>r.text()).then(console.log)"
```

Kết quả phải là `{"ok":true,...}`. Sau đó mới deploy (merge vào `dev` hoặc chạy workflow bằng tay). Lệnh deploy có `--remove-orphans`, nên sẽ xoá container `fake-azure` và `iot-simulator` cũ trên VPS.

## 4. Kiểm tra sau deploy

1. **Trên máy IoT**, xem fake-azure đã chuyển được event chưa:
   - Mở `http://localhost:7080/health`.
   - `forwarded` phải tăng dần khi có xe chạy. `dropped` tăng nghĩa là backend từ chối: thường do sai `TELEMETRY_INGEST_KEY` hoặc sai domain.
2. **Thử một chuyến đi** bằng `npm run students:smoke`, hoặc lấy xe trên app. Trong log của `iot-simulator` phải có `trip ... picked up`, và xe phải chạy trên bản đồ Network Overview.

## Lưu ý khi đo tải

- `iot-simulator` gọi OSRM lần lượt từng request, cách nhau ít nhất `OSRM_MIN_GAP_MS` (mặc định 1 giây), và mặc định dùng server OSRM demo công cộng. Với nhiều chuyến đi cùng lúc, OSRM có thể thành nút cổ chai không thuộc hệ thống đang đo.
- Nếu laptop tắt hoặc mất mạng, mọi chuyến đi bị kẹt: k6 báo `blocked_return` / `ARRIVAL_NOT_REPORTED`.
