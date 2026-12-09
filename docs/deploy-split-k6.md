# Chạy k6 từ máy riêng, nhắm vào VPS

| Máy | Chạy gì |
|---|---|
| VPS | Caddy, nginx, 3 backend, Postgres, Redis |
| Máy IoT | `fake-azure`, `iot-simulator`, xem [deploy-split-iot.md](deploy-split-iot.md) |
| Máy k6 | `tools/student-simulator`, mỗi VU là một sinh viên |

k6 gọi vào domain công khai, đi qua Caddy rồi nginx như người dùng thật. Máy k6 không cần Tailscale.

**k6 tạo booking và chuyến đi thật trong database của VPS.** Sao lưu bằng `pg_dump` trước khi test.

## 1. Chuẩn bị máy k6

Cần Linux hoặc WSL, k6 2.x và curl. RAM theo số VU: 2.000 VU cần khoảng 4 GB. Nếu dùng WSL, clone repo từ trong WSL.

Từ thư mục gốc của repo:

```bash
cp .env.k6.example .env.k6    # rồi điền domain và mật khẩu tài khoản mô phỏng
npm ci && npm run students:prepare
```

Lệnh thứ hai tạo `tools/student-simulator/.local/accounts.json` và cần Node 24. Máy không có Node thì copy file này từ máy khác.

Nên điền thêm `VPS_SSH` (đăng nhập bằng key, user chạy được `docker`). Có biến này, script tự thu CPU/RAM của container, snapshot database và số chuyến không gửi được sang máy IoT.

## 2. Thứ tự chạy

Chạy từ thư mục gốc, bước trước đạt mới sang bước sau:

| Bước | Lệnh | Mục đích |
|---|---|---|
| 1 | `bash tools/student-simulator/scripts/run-vps.sh check` | Kiểm tra cấu hình, không gửi tải |
| 2 | `... run-vps.sh smoke` | 5 VU đăng nhập, không tạo booking |
| 3 | `... run-vps.sh ride` | 1 VU đi trọn một chuyến, kiểm tra đường VPS ↔ máy IoT |
| 4 | `... run-vps.sh normal` | Tối đa 20 VU trong 10 phút, nạp sẵn cache tuyến đường của máy IoT |
| 5 | `... run-vps.sh scale 50` | Giữ một mốc trong 5 phút, rồi tăng 200, 500, 700, 1000, 1500, 2000 |
| 6 | `... run-vps.sh breakpoint` | Tăng số hành trình mỗi phút tới khi vượt ngưỡng |

- Bước 3 phải kết thúc với `"reason":"RETURN_VERIFIED"`. Nếu ra `ARRIVAL_NOT_REPORTED` thì xe không báo tới nơi: xem lại máy IoT trước khi tăng tải.
- `ladder` chạy liên tục các mốc 5 → 2.000 VU, thay cho việc chạy `scale` từng mốc.
- Trong lúc test, không push vào `dev` (CI sẽ deploy lại) và không khởi động lại máy IoT (mất các chuyến đang chạy).

## 3. Tìm mức phù hợp bằng trang đo

Thay cho việc gõ `scale` từng mốc, từ thư mục gốc chạy lệnh sau rồi mở `http://localhost:5700`:

```bash
npm run students:lab
```

**Chạy tất cả** đo lần lượt các mức VU trong danh sách và chấm từng mức. Mỗi mức có nút **Chạy lại** và **Xem k6**. Kết quả vẫn còn khi tắt mở lại trang.

| Đánh giá | Điều kiện |
|---|---|
| Phù hợp | p95 không quá 1 giây và lỗi không quá 1% |
| Sát ngưỡng | p95 không quá 2 giây và lỗi không quá 5% |
| Quá tải | Vượt một trong hai số trên |
| Bị chặn kết nối | Phần lớn lỗi là không mở được kết nối: do firewall hoặc giới hạn kết nối, không tính là quá tải |
| Cần xem lại | API đạt nhưng sinh viên hỏng hành trình, ví dụ máy IoT không báo xe tới nơi |

- Sinh viên vào từ từ, mặc định 4 lượt đăng nhập mỗi giây, vì kiểm tra mật khẩu tốn nhiều CPU. Kết quả vì thế nói về lúc **đang sử dụng**, không nói về lúc nhiều người đăng nhập cùng lúc.
- Mỗi mức dùng nhóm tài khoản kế tiếp để tránh booking dở của mức trước. Ô "Tài khoản trên VPS" phải khớp số tài khoản đã seed.
- Không chạy `run-vps.sh` ở terminal khác khi trang đang đo.

## 4. Đọc kết quả

Trong lúc chạy, mở dashboard tại `http://localhost:5665`. Nhấn Ctrl+C một lần để dừng sớm mà vẫn có kết quả.

Các file nằm trong `tools/student-simulator/output/vps-<bài test>-<thời gian>.*`:

| File | Nội dung |
|---|---|
| `metrics.json` | RPS, p95, tỷ lệ lỗi, kết quả hành trình. Mục `scale` ghi mốc cuối đạt và mốc đầu tiên vượt ngưỡng |
| `dashboard.html` | Biểu đồ theo thời gian |
| `k6-host.log` | CPU/RAM của máy chạy k6 |
| `vps-stats.csv` | CPU/RAM từng container trên VPS (cần `VPS_SSH`) |
| `vps-summary.txt` | Số request mỗi backend nhận, số chuyến không gửi được sang máy IoT (cần `VPS_SSH`) |
| `before.db.json`, `after.db.json` | Snapshot để kiểm tra trùng chỗ, trùng lịch (cần `VPS_SSH`) |

`npm run students:report -- <run-id>` đối chiếu log với hai snapshot và báo lỗi nghiệp vụ, ví dụ hai người cùng một chỗ đỗ.

Trước khi kết luận VPS quá tải, loại trừ các trường hợp sau:

- **Máy k6 đuối:** CPU của `k6` trong `k6-host.log` chiếm gần hết máy, hoặc k6 dừng với mã 98 (hết RAM).
- **Máy IoT đuối:** số chuyến không gửi được lớn hơn 0, hoặc `queued` tại `http://localhost:7080/health` trên máy IoT tăng mãi.
- **Hết tài khoản:** `vuPoolExhausted: true` trong mục `scale` của `breakpoint`.
- **Mạng:** p95 gồm cả độ trễ từ máy k6 tới VPS. So với p95 của bước `normal` để biết phần nào do tải.
