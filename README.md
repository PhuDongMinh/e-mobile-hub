# E-Mobile Hub

Ứng dụng quản lý xe điện dùng chung, chỗ đỗ và điểm sạc trong khu vực đại học. Hệ thống phục vụ sinh viên, nhân viên vận hành hub, điều phối hệ thống và nhân viên bảo trì.

## Yêu cầu

- Docker Desktop với Docker Compose, Node.js 24+ và npm.
- Grafana k6 2.x trên máy chạy Student Simulator. Kiểm tra bằng `k6 version`. [Hướng dẫn cài k6](https://grafana.com/docs/k6/latest/set-up/install-k6/)
- Cổng `80`, `5432`, `6379`, `7080`, `7081` khả dụng (chạy dev ngoài Docker cần thêm `4000` và `5173`).

## Kiến trúc khi chạy bằng Docker

| Container | Vai trò |
| --- | --- |
| `nginx` | Cổng vào duy nhất `http://localhost`: phục vụ frontend đã build, chia request `/api`, `/socket.io` cho 3 backend (round-robin) |
| `backend-1/2/3` | API Express; chỉ `backend-1` chạy worker nền |
| `migrate` | Chạy `prisma migrate deploy` một lần rồi thoát; backend đợi bước này xong mới khởi động |
| `redis` | Đồng bộ Socket.IO, trạng thái tracking và đồng hồ mô phỏng giữa 3 backend |
| `database` | PostgreSQL |
| `iot-simulator`, `fake-azure` | Giả lập xe chạy trên tuyến và gửi telemetry về `/api/v1/tracking/ingest` |

## Khởi động dự án bằng Docker

Mở Docker Desktop và mở PowerShell tại thư mục chứa `docker-compose.yaml`. Nếu máy đã cài dự án và database đã có dữ liệu demo, bắt đầu từ **Mỗi lần chạy**.

### Lần đầu trên máy mới

Tạo các file cấu hình còn thiếu:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
if (!(Test-Path server/.env.server)) { Copy-Item server/.env.server.example server/.env.server }
```

Trong `.env`, đặt `POSTGRES_USERNAME=postgres`, `POSTGRES_HOST=localhost`, `POSTGRES_PORT=5432` và điền `POSTGRES_DB`, `POSTGRES_PASSWORD`. Trong `server/.env.server`, điền `JWT_SECRET` và `ROOT_ADMIN_PASSWORD`. Nếu dùng `TELEMETRY_INGEST_KEY` riêng, đặt cùng giá trị ở cả hai file.

```powershell
npm ci
docker compose up -d --build
npm run students:prepare
```

Compose tự chạy migration. Lệnh `students:prepare` xuất danh sách ID/email cho k6 vào `tools/student-simulator/.local/accounts.json`. Với **database local mới** cần nạp tài khoản, hub và xe mẫu, chạy lệnh dưới đây một lần. Chạy lại seed trên database đang dùng có thể thay đổi dữ liệu demo. [Hướng dẫn seed](server/prisma/README.md)

```powershell
npm run db:seed --workspace server
```

### Mỗi lần chạy

```powershell
docker compose up -d
docker compose ps -a
Invoke-RestMethod http://localhost/health/readiness
```

Khi sẵn sàng, Nginx và ba backend hiện `Up`, IoT Simulator và Fake Azure hiện `healthy`, API trả `status: ready`. Container `migrate` hiện `Exited (0)` sau khi hoàn tất. IoT và Fake Azure đã chạy trong Compose. Mở [ứng dụng](http://localhost) hoặc [tài liệu API](http://localhost/api/docs).

Các lệnh thường dùng:

| Lệnh | Tác dụng |
| --- | --- |
| `docker compose ps` | Xem trạng thái các container |
| `docker compose logs -f backend-1 backend-2 backend-3` | Xem log backend |
| `docker compose up -d --build` | Build lại sau khi sửa code client/server/iot (frontend trong Docker là bản build sẵn) |
| `docker compose down` | Dừng toàn bộ (giữ dữ liệu); thêm `-v` để xóa cả dữ liệu DB/Redis |

Khi Docker đang chạy, **không** chạy thêm `npm run dev`: lệnh đó tạo thêm một server và một bộ iot-simulator/fake-azure trùng cổng `7080`/`7081`, cùng ghi vào một database.

### Chạy dev ngoài Docker (hot reload)

Chỉ bật database và Redis trong Docker, phần còn lại chạy bằng npm:

```bash
docker compose up -d database redis
npm exec --workspace=server -- prisma migrate deploy
npm run dev
```

Mở [http://localhost:5173](http://localhost:5173); API tại `http://localhost:4000`, tài liệu API tại [http://localhost:4000/api/docs](http://localhost:4000/api/docs). `npm run dev` chạy client, server, fake-azure và iot-simulator.

## Demo mượn xe bằng Student Simulator

**1. Mở bản đồ trước khi chạy.** Đăng nhập bằng tài khoản System Operator của bộ seed (`sys@demo.com` / `StaffPassword123!`) và mở [Network overview](http://localhost/system/network).

**2. Chọn nhóm sinh viên.** Trong PowerShell ở thư mục gốc, đặt các biến sau một lần cho cửa sổ hiện tại. Địa chỉ API này gửi request qua Nginx. Ví dụ chọn 5 tài khoản số 1501–1505 trong bộ seed:

```powershell
$env:SIM_BASE_URL = 'http://localhost/api/v1'
$env:STUDENT_SIMULATOR_PASSWORD = 'StudentPassword123!'
$env:SIM_ACCOUNT_OFFSET = '1500'
npm run students:smoke
```

Đọc trường `state` trong các dòng `student.ready`. Tài khoản `idle` có thể bắt đầu hành trình. Nếu cả nhóm đều `busy`, đổi `SIM_ACCOUNT_OFFSET` sang nhóm khác (ví dụ `1510`) rồi chạy lại smoke. Với bộ seed 2.000 tài khoản và 5 VU, offset hợp lệ từ 0 đến 1995.

**3. Bật k6 dashboard và chạy kịch bản.** Trong cùng cửa sổ:

```powershell
$env:K6_WEB_DASHBOARD = 'true'
$env:K6_WEB_DASHBOARD_OPEN = 'true'
npm run students:simulate
```

Những lần tiếp theo trong cửa sổ này chỉ cần `npm run students:simulate` nếu nhóm tài khoản còn rảnh. Mặc định, mỗi sinh viên thử một hành trình: chọn hub và xe, giữ xe, nhận xe, chờ IoT báo đến nơi, rồi trả xe. Kịch bản có nhánh hủy giữ chỗ. Thời hạn 30 phút là mức tối đa cho phần chạy chính. Nếu cả 5 lượt đều `skipped_busy`, bài chạy có thể kết thúc ngay mà chưa tạo chuyến mới. [Kịch bản ride.ts](tools/student-simulator/scenarios/ride.ts) · [Cấu hình ride.json](tools/student-simulator/config/ride.json)

**4. Theo dõi buổi demo.**

| Mở ở đâu | Xem gì |
| --- | --- |
| PowerShell chạy simulator | `ride.progress` với `stage: "travelling"` cho biết sinh viên đã nhận xe. Sau khi chạy, `outcomes.completed` đếm chuyến hoàn tất và `outcomes.skipped_busy` đếm tài khoản đã bận. |
| [Network overview](http://localhost/system/network) | Khi IoT bắt đầu gửi vị trí, biểu tượng xe di chuyển trên bản đồ. Di chuột lên xe để xem hub đi/đến, tiến độ, tốc độ và pin. Có thể xem số chuyến IoT đang mô phỏng tại [IoT health](http://localhost:7081/health). |
| [k6 dashboard](http://127.0.0.1:5665) | Mở trong lúc test chạy để xem số sinh viên ảo (VUs), request/giây, độ trễ p95 và tỷ lệ lỗi HTTP. p95 là thời gian mà 95% request hoàn thành trong khoảng đó hoặc nhanh hơn. |

Để tăng tốc chuyến đi khi trình diễn, đặt `$env:SERVER_URL = 'http://localhost'` rồi chạy `npm run clock -- 8` **trước** `students:simulate`. Kết thúc demo, chạy `npm run clock -- 1` để khôi phục tốc độ bình thường.

### Các kịch bản k6 khác

Các ví dụ dưới đây truyền địa chỉ Nginx trực tiếp. Nếu vừa demo với `SIM_ACCOUNT_OFFSET=1500`, dùng `$env:SIM_ACCOUNT_OFFSET = '0'` trước khi chạy các preset lớn để có đủ tài khoản.

| Lệnh | Bot làm gì | Xe hiện trên bản đồ SO |
| --- | --- | --- |
| `npm run students:smoke -- -e SIM_BASE_URL=http://localhost/api/v1` | Đăng nhập và đồng bộ trạng thái | Không |
| `npm run students:simulate -- -e SIM_STUDENTS=5 -e SIM_BASE_URL=http://localhost/api/v1` | Mỗi bot đi một chuyến xe chung | Có |
| `npm run students:mixed -- -e SIM_STUDENTS=5 -e SIM_BASE_URL=http://localhost/api/v1` | Trộn mượn xe (~40%), đỗ và sạc | Có (một phần) |
| `npm run students:scale -- -e SIM_CONFIG=../config/scale/users-50.json -e SIM_BASE_URL=http://localhost/api/v1` | Hỗn hợp ở một mốc user cố định | Có (một phần) |
| `npm run students:ladder -- -e SIM_BASE_URL=http://localhost/api/v1` | Tăng lần lượt 5 → 2.000 user, mỗi mốc 5 phút | Có (một phần) |

Mốc có sẵn cho `students:scale`: `users-5`, `10`, `20`, `50`, `200`, `500`, `700`, `1000`, `1500`, `2000` trong [tools/student-simulator/config/scale](tools/student-simulator/config/scale). Nên tăng dần từng mốc thay vì nhảy thẳng lên mốc lớn.

Profile tải (`students:load`):

```bash
npm run students:load -- -e SIM_PROFILE=<tên> -e SIM_CONFIG=../config/load-<tên>.json -e SIM_BASE_URL=http://localhost/api/v1
```

| Profile | Quy mô mặc định | Công việc | Xe hiện trên bản đồ |
| --- | --- | --- | --- |
| `baseline` | 5 VU / 2 phút | Đặt/hủy chỗ đỗ | Không |
| `arrival` | 1 iteration/giây / 2 phút | Đặt/hủy chỗ đỗ | Không |
| `login` | 5 VU / 30 giây | Chỉ đăng nhập, không đặt gì | Không |
| `contention` | 5 VU / 2 phút | Tranh xe ở hub Bách Khoa, đặt rồi hủy | Gần như không |
| `normal` | tối đa 20 VU / 10 phút | Hỗn hợp xe chung, đỗ, sạc | Có |
| `peak` | tối đa 50 VU / 10 phút | Tăng 1/4 → 1/2 → toàn bộ → 0 | Có |
| `spike` | tối đa 50 VU / 4 phút | Tăng vọt rồi hạ | Có |
| `stress` | tối đa 100 VU / 10 phút | Tăng theo bậc tới trần | Có |
| `hotspot` | tối đa 20 VU / 5 phút | Dồn vào hub Bách Khoa | Có |

Xe chỉ hiện trên bản đồ Network Overview khi **đang chạy trên tuyến** (sau khi bot nhận xe và iot-simulator báo bắt đầu), trang tự làm mới mỗi 2 giây; tới nơi thì xe biến mất.

Lưu log và tạo báo cáo:

```bash
npm run students:scale -- -e SIM_CONFIG=../config/scale/users-1500.json -e SIM_BASE_URL=http://localhost/api/v1 -e SIM_RUN_ID=demo-1500 --log-format=raw --console-output output/demo-1500.events.jsonl
npm run students:report -- demo-1500
```

Log trên terminal là các dòng JSON do kịch bản in ra (`run.started`, `student.ready`, `ride.progress`/`journey.progress`, `ride.finished`/`journey.finished`) và bảng tổng kết k6 khi kết thúc. Chi tiết tại [README simulator](tools/student-simulator/README.md), [LOAD_TESTING.md](tools/student-simulator/LOAD_TESTING.md) và [SCALING.md](tools/student-simulator/SCALING.md).

## Tài khoản demo

Sau khi seed, đăng nhập bằng một trong các tài khoản sau:

| Vai trò | Email | Mật khẩu |
| --- | --- | --- |
| Sinh viên | `student@hcmut.edu.vn` | `StudentPassword123!` |
| Điều phối hệ thống | `sys@demo.com` | `StaffPassword123!` |
| Vận hành hub | `hub@demo.com` | `StaffPassword123!` |
| Bảo trì | `maint@demo.com` | `StaffPassword123!` |

Sinh viên có thể tìm hub, đặt xe, đặt chỗ đỗ hoặc sạc và báo sự cố. Các vai trò vận hành và bảo trì sử dụng những màn hình tương ứng để theo dõi, điều phối và xử lý công việc.

## Cấu trúc dự án

- `client/`: giao diện React.
- `server/`: API Express, Prisma và dữ liệu mẫu.
- `shared/`: kiểu dữ liệu và hợp đồng dùng chung.
- `nginx/`: cấu hình nginx (load balancer + phục vụ frontend).
- `tools/`: các công cụ mô phỏng (iot-simulator, fake-azure, student-simulator); `docs/`: tài liệu thiết kế.
