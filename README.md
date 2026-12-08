# E-Mobile Hub

Ứng dụng quản lý xe điện dùng chung, chỗ đỗ và điểm sạc trong khu vực đại học. Hệ thống phục vụ sinh viên, nhân viên vận hành hub, điều phối hệ thống và nhân viên bảo trì.

## Yêu cầu

- Node.js và npm; Docker với Docker Compose để chạy PostgreSQL.
- Cổng `5432`, `4000` và `5173` khả dụng.

## Cài đặt và chạy

Thực hiện tại thư mục gốc của dự án:

1. Sao chép `.env.example` thành `.env` và `server/.env.server.example` thành `server/.env.server`. Điền mật khẩu cơ sở dữ liệu, tên database, `JWT_SECRET` và mật khẩu quản trị. Khi dùng Docker Compose có sẵn, đặt `POSTGRES_USERNAME=postgres`, `POSTGRES_HOST=localhost` và `POSTGRES_PORT=5432` trong `.env`.
2. Cài đặt và khởi tạo dữ liệu:

   ```bash
   npm install
   docker compose up -d
   npm exec --workspace=server -- prisma migrate deploy
   npm run db:seed --workspace server
   ```

   Chờ PostgreSQL sẵn sàng trước khi chạy migration. Seed tạo dữ liệu demo; chạy lại seed có thể cập nhật trạng thái các bản ghi mẫu. Chi tiết tại [hướng dẫn seed](server/prisma/README.md).

3. Khởi động ứng dụng:

   ```bash
   npm run dev
   ```

   Mở [http://localhost:5173](http://localhost:5173). API chạy tại `http://localhost:4000`, tài liệu API tại [http://localhost:4000/api/docs](http://localhost:4000/api/docs). Lệnh trên cũng chạy các dịch vụ giả lập IoT.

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
- `tools/`: các công cụ mô phỏng; `docs/`: tài liệu thiết kế.
